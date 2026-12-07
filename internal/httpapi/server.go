package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/evidence"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/internal/remotes"
	"github.com/yeisme/weft/pkg/apitypes"
)

// Server exposes the hardened /api/v1 REST + SSE HTTP API and optional UI handler.
type Server struct {
	onTelemetry         func(context.Context, domain.TelemetryEvent)
	agentHTTPClient     *http.Client
	demoMu              sync.Mutex
	agentMu             sync.Mutex
	seedMu              sync.Mutex
	remoteMu            sync.RWMutex
	remotes             *remotes.Service
	svc                 kernel.Service
	events              kernel.EventHub
	mux                 *http.ServeMux
	handler             http.Handler
	allowedOrigins      map[string]struct{}
	auth                *AuthManager
	requireAuth         bool
	maxBodyBytes        int64
	sseHeartbeat        time.Duration
	uiHandler           http.Handler
	dependencyChecker   func(ctx context.Context) []DependencyStatus
	deleteRepo          func(ctx context.Context, repoID string) error
	deleteSolution      func(ctx context.Context, key domain.SolutionKey, expectedRev string) error
	drain               func(ctx context.Context) (apitypes.DrainResponse, error)
	registerTrustedRepo func(ctx context.Context, absRoot string, in kernel.RegisterRepoInput) (domain.RepoSummary, error)
	vaultGC             func(ctx context.Context, retention time.Duration) ([]string, error)
	onSSEStream         func() func()
	mediaServer         *MediaServer
	digestResolver      evidence.DigestResolver
	idempotency         *idempotencyStore
}

// NewServer constructs a configured HTTP API server backed by kernel.Service.
func NewServer(svc kernel.Service, opts Options) *Server {
	maxBody := opts.MaxBodyBytes
	if maxBody <= 0 {
		maxBody = DefaultMaxBodyBytes
	}
	heartbeat := opts.SSEHeartbeatInterval
	if heartbeat <= 0 {
		heartbeat = DefaultSSEHeartbeat
	}

	authMgr := opts.Auth
	requireAuth := opts.RequireToken
	if authMgr != nil {
		requireAuth = true
	} else if strings.TrimSpace(opts.APIToken) != "" {
		authMgr = NewAuthManager(opts.APIToken)
		requireAuth = true
	} else if requireAuth {
		tok, _ := GenerateRandomToken()
		authMgr = NewAuthManager(tok)
	}

	depChecker := opts.DependencyChecker
	if depChecker == nil {
		depChecker = DefaultDependencyCheck
	}

	var hub kernel.EventHub
	if opts.EventHub != nil {
		hub = opts.EventHub
	} else if svc != nil {
		hub = svc.Events()
	}

	if opts.DataDir == "" {
		opts.DataDir, _ = platform.DataDir()
	}
	s := &Server{onTelemetry: opts.OnTelemetry, agentHTTPClient: opts.AgentHTTPClient,
		digestResolver: opts.DigestResolver, remotes: remotes.NewService(opts.DataDir),
		svc:                 svc,
		events:              hub,
		mux:                 http.NewServeMux(),
		allowedOrigins:      buildAllowedOriginSet(opts.AllowedOrigins),
		auth:                authMgr,
		requireAuth:         requireAuth,
		maxBodyBytes:        maxBody,
		sseHeartbeat:        heartbeat,
		uiHandler:           opts.UIHandler,
		dependencyChecker:   depChecker,
		deleteRepo:          opts.DeleteRepo,
		deleteSolution:      opts.DeleteSolution,
		drain:               opts.Drain,
		registerTrustedRepo: opts.RegisterTrustedRepo,
		vaultGC:             opts.VaultGC,
		onSSEStream:         opts.OnSSEStream,
		mediaServer:         opts.MediaServer,
		idempotency:         newIdempotencyStore(),
	}
	s.registerRoutes()
	s.handler = s.securityMiddleware(s.pathGuardMiddleware(s.mux))
	return s
}

// NewHandler constructs a ready-to-serve http.Handler wrapping NewServer.
func NewHandler(svc kernel.Service, opts Options) http.Handler {
	return NewServer(svc, opts)
}

// Auth returns the server's AuthManager (nil if token authentication is disabled).
func (s *Server) Auth() *AuthManager {
	return s.auth
}

// ServeHTTP satisfies http.Handler.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.handler.ServeHTTP(w, r)
}

func (s *Server) pathGuardMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Reject raw path traversal patterns on /api/ routes before ServeMux cleans them.
		if strings.HasPrefix(r.URL.Path, "/api/") || strings.HasPrefix(r.RequestURI, "/api/") {
			if hasPathTraversal(r) {
				writeErrorCode(w, domain.ErrPathDenied, "path traversal is not allowed", nil)
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func hasPathTraversal(r *http.Request) bool {
	candidates := []string{r.URL.Path, r.URL.RawPath}
	if r.RequestURI != "" {
		uriPath := r.RequestURI
		if q := strings.IndexByte(uriPath, '?'); q >= 0 {
			uriPath = uriPath[:q]
		}
		candidates = append(candidates, uriPath)
	}
	for _, raw := range candidates {
		if raw == "" {
			continue
		}
		lower := strings.ToLower(raw)
		if strings.Contains(lower, "\\") ||
			strings.Contains(lower, "%5c") ||
			strings.Contains(lower, "%00") ||
			strings.ContainsRune(raw, '\x00') ||
			strings.Contains(lower, "%2e%2e") ||
			strings.Contains(lower, "%2e.") ||
			strings.Contains(lower, ".%2e") {
			return true
		}
		for _, seg := range strings.Split(raw, "/") {
			if seg == ".." {
				return true
			}
		}
		if decoded, err := url.PathUnescape(raw); err == nil {
			if strings.Contains(decoded, "\\") || strings.ContainsRune(decoded, '\x00') {
				return true
			}
			for _, seg := range strings.Split(decoded, "/") {
				if seg == ".." {
					return true
				}
			}
		}
	}
	return false
}

func (s *Server) registerRoutes() {
	// Browser one-time token login exchange.
	s.mux.HandleFunc("GET /auth/login", s.handleAuthLogin)
	s.mux.HandleFunc("GET /api/v1/auth/status", s.handleAuthStatus)
	s.mux.HandleFunc("POST /api/v1/auth/logout", s.handleAuthLogout)
	s.mux.HandleFunc("POST /api/v1/auth/session", s.handleAuthSession)

	// Control plane health, dependencies, and privileged admin routes (UDS or token-only).
	s.mux.HandleFunc("GET /api/v1/mcp/status", s.handleMCPStatus)
	s.mux.HandleFunc("GET /api/v1/health", s.handleHealth)
	s.mux.HandleFunc("GET /api/v1/dependencies", s.handleDependencies)
	s.mux.HandleFunc("POST /api/v1/admin/drain", s.handleDrain)
	s.mux.HandleFunc("POST /api/v1/admin/repos", s.handleAdminRegisterRepo)
	s.mux.HandleFunc("POST /api/v1/admin/vault/gc", s.handleAdminVaultGC)

	// Repositories.
	s.mux.HandleFunc("GET /api/v1/repos/{r}/diff", s.handleRepoDiff)
	s.mux.HandleFunc("GET /api/v1/repos/{r}/history", s.handleRepoHistory)
	s.mux.HandleFunc("POST /api/v1/repos/{r}/commit", s.handleRepoCommit)
	s.mux.HandleFunc("GET /api/v1/repos", s.handleListRepos)
	s.mux.HandleFunc("POST /api/v1/repos", s.handleRegisterRepo)
	s.mux.HandleFunc("DELETE /api/v1/repos/{r}", s.handleDeleteRepo)
	s.mux.HandleFunc("GET /api/v1/repos/{r}/status", s.handleRepoStatus)
	s.mux.HandleFunc("GET /api/v1/repos/{r}/facets", s.handleRepoFacets)

	// Solutions & Authoring commands.
	s.mux.HandleFunc("GET /api/v1/repos/{r}/solutions", s.handleListSolutions)
	s.mux.HandleFunc("POST /api/v1/repos/{r}/solutions", s.handleCreateSolution)
	s.mux.HandleFunc("GET /api/v1/repos/{r}/solutions/{pkg}/{id}", s.handleGetSolution)
	s.mux.HandleFunc("DELETE /api/v1/repos/{r}/solutions/{pkg}/{id}", s.handleDeleteSolution)
	// Handles POST /api/v1/repos/{r}/solutions/{pkg}/{id}:apply without ServeMux wildcard suffix panics.
	s.mux.HandleFunc("POST /api/v1/repos/{r}/solutions/{pkg}/{id}", s.handleSolutionAction)

	// Human-authored files (byte-for-byte lossless with ETag / If-Match).
	s.mux.HandleFunc("GET /api/v1/repos/{r}/solutions/{pkg}/{id}/files/{rel...}", s.handleGetFile)
	s.mux.HandleFunc("PUT /api/v1/repos/{r}/solutions/{pkg}/{id}/files/{rel...}", s.handlePutFile)

	// Preview rendering via promptrepo consumer engine.
	s.mux.HandleFunc("POST /api/v1/repos/{r}/preview", s.handlePreview)

	// Asynchronous / per-repo serialized jobs.
	s.mux.HandleFunc("POST /api/v1/repos/{r}/jobs", s.handleCreateJob)
	s.mux.HandleFunc("GET /api/v1/jobs/{id}", s.handleGetJob)
	s.mux.HandleFunc("DELETE /api/v1/jobs/{id}", s.handleCancelJob)

	// SSE domain event stream.
	s.mux.HandleFunc("GET /api/v1/events", s.handleEvents)

	// Local Asset Vault & Scoped Media Capability routes (M2).
	s.registerVaultRoutes()
	s.registerStudioRoutes()
	s.registerDemoRoutes()
	s.registerAgentRoutes()
	s.mux.HandleFunc("POST /api/v1/mcp", s.handleMCP)

	// Recipes pipeline & append-only Render Evidence routes (M3).
	s.registerRecipeEvidenceRoutes()

	// Catch-all for unknown /api/* routes returns structured JSON error envelope.
	s.mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeErrorCode(w, domain.ErrNotFound, "API endpoint not found", nil)
	})

	// Optional embedded or dev-proxy WebUI mounted at "/".
	if s.uiHandler != nil {
		s.mux.Handle("/", s.uiHandler)
	}
}

func (s *Server) ensureService(w http.ResponseWriter) bool {
	if s.svc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "kernel service is unavailable", nil)
		return false
	}
	return true
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	info, err := s.svc.Health(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	apiVer := info.API
	if apiVer <= 0 {
		apiVer = apitypes.APIVersion
	}
	WriteJSON(w, http.StatusOK, apitypes.HealthResponse{
		Version:    info.Version,
		API:        apiVer,
		Role:       info.Role,
		Mode:       info.Mode,
		ActiveJobs: info.ActiveJobs,
		StartedAt:  info.StartedAt,
	})
}

func isUnixSocketRequest(r *http.Request) bool {
	addr, ok := r.Context().Value(http.LocalAddrContextKey).(net.Addr)
	if !ok || addr == nil {
		return false
	}
	netw := strings.ToLower(strings.TrimSpace(addr.Network()))
	return netw == "unix" || netw == "unixpacket"
}

// isTrustedAdminRequest ensures privileged admin calls (/api/v1/admin/*) are
// ONLY accepted over an authenticated UDS listener or a non-browser call bearing
// a valid X-Weft-Token. Browser cookies, Origin headers, and Sec-Fetch-Site
// headers are strictly rejected.
func (s *Server) isTrustedAdminRequest(r *http.Request) bool {
	if strings.TrimSpace(r.Header.Get("Origin")) != "" {
		return false
	}
	if strings.TrimSpace(r.Header.Get("Sec-Fetch-Site")) != "" {
		return false
	}
	if isUnixSocketRequest(r) {
		if s.requireAuth {
			return s.auth != nil && s.auth.ValidateAPIToken(r.Header.Get(TokenHeaderName))
		}
		return true
	}
	return s.auth != nil && s.auth.ValidateAPIToken(r.Header.Get(TokenHeaderName))
}

func (s *Server) handleDependencies(w http.ResponseWriter, r *http.Request) {
	items := s.dependencyChecker(r.Context())
	sanitized := make([]DependencyStatus, len(items))
	for i, it := range items {
		sanitized[i] = DependencyStatus{
			Name:    SanitizeString(it.Name),
			Found:   it.Found,
			Version: SanitizeString(it.Version),
			Source:  SanitizeString(it.Source),
			Detail:  SanitizeString(it.Detail),
		}
	}
	WriteJSON(w, http.StatusOK, DependenciesResponse{Items: sanitized})
}

func (s *Server) handleDrain(w http.ResponseWriter, r *http.Request) {
	if !s.isTrustedAdminRequest(r) {
		writeErrorCode(w, domain.ErrForbiddenOrigin, "admin drain requires authenticated UDS or token-bearing admin call", nil)
		return
	}
	if s.drain != nil {
		res, err := s.drain(r.Context())
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, res)
		return
	}
	if drainer, ok := s.svc.(AdminDrainer); ok {
		res, err := drainer.Drain(r.Context())
		if err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, res)
		return
	}
	writeErrorCode(w, domain.ErrDaemonRequired, "admin drain is not enabled", nil)
}

func (s *Server) handleAdminRegisterRepo(w http.ResponseWriter, r *http.Request) {
	if !s.isTrustedAdminRequest(r) {
		writeErrorCode(w, domain.ErrForbiddenOrigin, "admin repo registration requires authenticated UDS or token-bearing admin call", nil)
		return
	}
	if !s.ensureService(w) {
		return
	}

	var req struct {
		Path         string `json:"path"`
		ID           string `json:"id,omitempty"`
		DisplayLabel string `json:"display_label,omitempty"`
		Description  string `json:"description,omitempty"`
		RemoteHost   string `json:"remote_host,omitempty"`
		RemoteRef    string `json:"remote_ref,omitempty"`
		Scaffold     bool   `json:"scaffold,omitempty"`
		InitGit      bool   `json:"init_git,omitempty"`
	}
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
		return
	}

	rawPath := strings.TrimSpace(req.Path)
	if rawPath == "" || strings.ContainsRune(rawPath, '\x00') || !filepath.IsAbs(rawPath) {
		writeErrorCode(w, domain.ErrPathDenied, "an absolute local repository path is required", nil)
		return
	}
	evalRoot, err := filepath.EvalSymlinks(filepath.Clean(rawPath))
	if err != nil {
		writeErrorCode(w, domain.ErrPathDenied, "repository directory is not accessible", nil)
		return
	}
	if evalRoot == filepath.Dir(evalRoot) {
		writeErrorCode(w, domain.ErrPathDenied, "filesystem root cannot be registered as a repository", nil)
		return
	}

	in := kernel.RegisterRepoInput{
		ID:           req.ID,
		DisplayLabel: req.DisplayLabel,
		Description:  req.Description,
		RemoteHost:   req.RemoteHost,
		RemoteRef:    req.RemoteRef,
		Scaffold:     req.Scaffold,
		InitGit:      req.InitGit,
	}

	var repoSummary domain.RepoSummary
	switch {
	case s.registerTrustedRepo != nil:
		repoSummary, err = s.registerTrustedRepo(r.Context(), evalRoot, in)
	default:
		registrar, ok := s.svc.(TrustedRepoRegistrar)
		if !ok {
			writeErrorCode(w, domain.ErrDaemonRequired, "trusted local repo registration is not enabled", nil)
			return
		}
		repoSummary, err = registrar.RegisterTrustedLocalRepo(r.Context(), evalRoot, in)
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toRepoDTO(repoSummary))
}

func (s *Server) handleAdminVaultGC(w http.ResponseWriter, r *http.Request) {
	if !s.isTrustedAdminRequest(r) {
		writeErrorCode(w, domain.ErrForbiddenOrigin, "admin vault gc requires authenticated UDS or token-bearing admin call", nil)
		return
	}
	if s.vaultGC == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault garbage collection is not enabled", nil)
		return
	}

	retention := 30 * 24 * time.Hour
	rawBody, err := readAllBody(r)
	if err != nil {
		WriteError(w, err)
		return
	}
	if len(bytes.TrimSpace(rawBody)) > 0 {
		var req struct {
			RetentionSeconds int64 `json:"retention_seconds,omitempty"`
		}
		if err := decodeJSONBytes(rawBody, &req); err != nil {
			WriteError(w, err)
			return
		}
		if req.RetentionSeconds < 0 {
			writeErrorCode(w, domain.ErrInvalidArgument, "retention_seconds must be non-negative", nil)
			return
		}
		if req.RetentionSeconds > 0 {
			retention = time.Duration(req.RetentionSeconds) * time.Second
		}
	}

	swept, err := s.vaultGC(r.Context(), retention)
	if err != nil {
		WriteError(w, err)
		return
	}
	if swept == nil {
		swept = []string{}
	}
	WriteJSON(w, http.StatusOK, map[string]any{
		"retention":   retention.String(),
		"swept_count": len(swept),
		"swept_blobs": swept,
	})
}

func (s *Server) handleListRepos(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	repos, err := s.svc.ListRepos(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	items := make([]apitypes.RepoDTO, len(repos))
	for i, repo := range repos {
		items[i] = toRepoDTO(repo)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListReposResponse{Items: items})
}

func (s *Server) handleRegisterRepo(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	var req apitypes.RegisterRepoRequest
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
		return
	}
	if req.RelSubdir != "" && isUnsafeRelativePath(req.RelSubdir) {
		writeErrorCode(w, domain.ErrPathDenied, "rel_subdir must be a safe relative path", nil)
		return
	}

	repo, err := s.svc.RegisterRepo(r.Context(), kernel.RegisterRepoInput{
		ID:           req.ID,
		DisplayLabel: req.DisplayLabel,
		Description:  req.Description,
		GrantID:      req.GrantID,
		RootAlias:    req.RootAlias,
		RelSubdir:    req.RelSubdir,
		RemoteHost:   req.RemoteHost,
		RemoteRef:    req.RemoteRef,
		Scaffold:     req.Scaffold,
		InitGit:      req.InitGit,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusCreated, toRepoDTO(repo))
}

func (s *Server) handleDeleteRepo(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	repoID := strings.TrimSpace(r.PathValue("r"))
	if repoID == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "repository id is required", nil)
		return
	}

	var err error
	switch {
	case s.deleteRepo != nil:
		err = s.deleteRepo(r.Context(), repoID)
	default:
		deleter, ok := s.svc.(RepoDeleter)
		if !ok {
			writeErrorCode(w, domain.ErrDaemonRequired, "repository removal is not enabled", nil)
			return
		}
		err = deleter.DeleteRepo(r.Context(), repoID)
	}
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"deleted": repoID})
}

func (s *Server) handleRepoStatus(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	st, err := s.svc.RepoStatus(r.Context(), r.PathValue("r"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toRepoStatusDTO(st))
}

func (s *Server) handleRepoFacets(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	facets, err := s.svc.RepoFacets(r.Context(), r.PathValue("r"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toRepoFacetsDTO(facets))
}

func (s *Server) handleListSolutions(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	q := r.URL.Query()
	limit := 0
	if rawLimit := strings.TrimSpace(q.Get("limit")); rawLimit != "" {
		n, err := strconv.Atoi(rawLimit)
		if err != nil || n < 0 {
			writeErrorCode(w, domain.ErrInvalidArgument, "limit must be a non-negative integer", nil)
			return
		}
		limit = n
	}

	consumer := strings.TrimSpace(q.Get("consumer"))
	modality := strings.TrimSpace(q.Get("modality"))
	cursor := strings.TrimSpace(q.Get("cursor"))

	query := kernel.ListSolutionsQuery{
		Query:    strings.TrimSpace(q.Get("q")),
		Category: strings.TrimSpace(q.Get("category")),
		Tag:      strings.TrimSpace(q.Get("tag")),
		Maturity: strings.TrimSpace(q.Get("maturity")),
		Cursor:   cursor,
		Limit:    limit,
	}

	if consumer != "" || modality != "" {
		// Fetch full filtered slice from kernel so consumer/modality filters do not truncate pages.
		query.Cursor = ""
		query.Limit = 0
	}

	page, err := s.svc.ListSolutions(r.Context(), r.PathValue("r"), query)
	if err != nil {
		WriteError(w, err)
		return
	}

	filtered := page.Items
	total := page.Total
	nextCursor := page.NextCursor

	if consumer != "" || modality != "" {
		matched := make([]domain.Solution, 0, len(filtered))
		for _, sol := range filtered {
			if consumer != "" && !solutionMatchesConsumer(sol, consumer) {
				continue
			}
			if modality != "" && !solutionMatchesModality(sol, modality) {
				continue
			}
			matched = append(matched, sol)
		}
		total = len(matched)
		start := 0
		if cursor != "" {
			offset, err := strconv.Atoi(cursor)
			if err != nil || offset < 0 {
				writeErrorCode(w, domain.ErrInvalidArgument, "invalid cursor", nil)
				return
			}
			start = offset
		}
		if start > len(matched) {
			start = len(matched)
		}
		end := len(matched)
		nextCursor = ""
		if limit > 0 && start+limit < end {
			end = start + limit
			nextCursor = strconv.Itoa(end)
		}
		filtered = matched[start:end]
	}

	items := make([]apitypes.SolutionSummaryDTO, len(filtered))
	for i, sol := range filtered {
		items[i] = toSolutionSummaryDTO(sol)
	}
	WriteJSON(w, http.StatusOK, apitypes.ListSolutionsResponse{
		Items:      items,
		Total:      total,
		NextCursor: nextCursor,
	})
}

func solutionMatchesConsumer(sol domain.Solution, consumer string) bool {
	want := strings.ToLower(consumer)
	for _, t := range sol.Tags {
		if strings.EqualFold(t, "consumer:"+consumer) {
			return true
		}
	}
	for _, role := range sol.Roles {
		for _, tv := range role.Templates {
			for _, c := range tv.Consumers {
				if strings.ToLower(c) == want {
					return true
				}
			}
		}
	}
	return false
}

func solutionMatchesModality(sol domain.Solution, modality string) bool {
	want := strings.ToLower(modality)
	if strings.ToLower(sol.Category) == want {
		return true
	}
	for _, t := range sol.Tags {
		if strings.EqualFold(t, "modality:"+modality) {
			return true
		}
	}
	for _, role := range sol.Roles {
		for _, tv := range role.Templates {
			for _, m := range tv.Media {
				if strings.ToLower(m) == want {
					return true
				}
			}
		}
	}
	return false
}

func (s *Server) handleCreateSolution(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	repoID := r.PathValue("r")

	rawBody, err := readAllBody(r)
	if err != nil {
		WriteError(w, err)
		return
	}

	var req apitypes.CreateSolutionRequest
	if err := decodeJSONBytes(rawBody, &req); err != nil {
		WriteError(w, err)
		return
	}
	if strings.TrimSpace(req.ID) == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "solution id is required", nil)
		return
	}

	idemKey := strings.TrimSpace(r.Header.Get(IdempotencyHeaderName))
	scopedKey := ""
	reqHash := ""
	if idemKey != "" {
		scopedKey = repoID + "\x00" + idemKey
		reqHash = hashRequestBody(rawBody)
		if rec, ok := s.idempotency.lookup(scopedKey); ok {
			if rec.requestHash != reqHash {
				writeErrorCode(w, domain.ErrInvalidArgument, "Idempotency-Key reused with different request payload", nil)
				return
			}
			if rec.etag != "" {
				w.Header().Set("ETag", rec.etag)
			}
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Cache-Control", "no-store")
			w.WriteHeader(rec.status)
			_, _ = w.Write(rec.body)
			return
		}
	}

	sol, job, err := s.svc.CreateSolution(r.Context(), kernel.CreateSolutionInput{
		RepoID:       repoID,
		Package:      req.Package,
		ID:           req.ID,
		Version:      req.Version,
		Category:     req.Category,
		Maturity:     req.Maturity,
		Rights:       req.Rights,
		Locale:       req.Locale,
		Title:        req.Title,
		Summary:      req.Summary,
		Usage:        req.Usage,
		Tags:         req.Tags,
		Capabilities: req.Capabilities,
		Role:         req.Role,
	})
	if err != nil {
		WriteError(w, err)
		return
	}

	resp := apitypes.CreateSolutionResponse{
		Solution: toSolutionDetailDTO(sol),
		Job:      toJobDTOPtr(job),
	}
	etag := formatSolutionETag(sol.Revision)

	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(resp)

	if scopedKey != "" {
		s.idempotency.store(scopedKey, idempotencyRecord{
			requestHash: reqHash,
			status:      http.StatusCreated,
			etag:        etag,
			body:        buf.Bytes(),
		})
	}

	if etag != "" {
		w.Header().Set("ETag", etag)
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusCreated)
	_, _ = w.Write(buf.Bytes())
}

func (s *Server) handleGetSolution(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	key := domain.SolutionKey{
		Repo:    r.PathValue("r"),
		Package: r.PathValue("pkg"),
		ID:      r.PathValue("id"),
	}
	sol, err := s.svc.GetSolution(r.Context(), key)
	if err != nil {
		WriteError(w, err)
		return
	}
	if etag := formatSolutionETag(sol.Revision); etag != "" {
		w.Header().Set("ETag", etag)
	}
	WriteJSON(w, http.StatusOK, toSolutionDetailDTO(sol))
}

func (s *Server) handleDeleteSolution(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	ifMatch := strings.TrimSpace(r.Header.Get("If-Match"))
	if ifMatch == "" {
		writeErrorCode(w, domain.ErrPreconditionRequired, "If-Match header is required to delete a solution", nil)
		return
	}
	key := domain.SolutionKey{
		Repo:    r.PathValue("r"),
		Package: r.PathValue("pkg"),
		ID:      r.PathValue("id"),
	}

	if s.deleteSolution != nil {
		if err := s.deleteSolution(r.Context(), key, ifMatch); err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{"deleted": key.ID, "package": key.Package, "repo": key.Repo})
		return
	}

	if deleter, ok := s.svc.(SolutionDeleter); ok {
		if err := deleter.DeleteSolution(r.Context(), key, ifMatch); err != nil {
			WriteError(w, err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{"deleted": key.ID, "package": key.Package, "repo": key.Repo})
		return
	}

	// Verify optimistic-locking precondition even if deletion backend is disabled.
	sol, err := s.svc.GetSolution(r.Context(), key)
	if err != nil {
		WriteError(w, err)
		return
	}
	currentETag := formatSolutionETag(sol.Revision)
	if currentETag != "" && !etagMatches(ifMatch, currentETag) {
		writeErrorCode(w, domain.ErrRevisionConflict, "solution revision mismatch", map[string]any{"current": currentETag})
		return
	}
	writeErrorCode(w, domain.ErrDaemonRequired, "solution deletion is not enabled", nil)
}

func (s *Server) handleSolutionAction(w http.ResponseWriter, r *http.Request) {
	rawID := r.PathValue("id")
	if id, action, ok := strings.Cut(rawID, ":"); ok && (action == "translate" || action == "apply-translation") {
		s.handleTranslationAction(w, r, id, action)
		return
	}
	if id, ok := strings.CutSuffix(rawID, ":fork"); ok {
		s.handleSolutionFork(w, r, id)
		return
	}
	if !strings.HasSuffix(rawID, ":apply") {
		writeErrorCode(w, domain.ErrNotFound, "API endpoint not found", nil)
		return
	}
	solutionID := strings.TrimSuffix(rawID, ":apply")
	if strings.TrimSpace(solutionID) == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "solution id is required", nil)
		return
	}
	s.handleApplyCommands(w, r, solutionID)
}

func (s *Server) handleApplyCommands(w http.ResponseWriter, r *http.Request, solutionID string) {
	if !s.ensureService(w) {
		return
	}
	var req apitypes.ApplyCommandsRequest
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
		return
	}
	if len(req.Commands) == 0 {
		writeErrorCode(w, domain.ErrInvalidArgument, "commands must not be empty", nil)
		return
	}

	ifMatch := strings.TrimSpace(r.Header.Get("If-Match"))
	if !req.DryRun && ifMatch == "" {
		writeErrorCode(w, domain.ErrPreconditionRequired, "If-Match header is required unless dry_run is true", nil)
		return
	}

	cmds := make([]domain.AuthoringCommand, len(req.Commands))
	for i, c := range req.Commands {
		if !domain.IsAllowedAuthoringOp(c.Op) {
			writeErrorCode(w, domain.ErrInvalidArgument, fmt.Sprintf("unsupported authoring op %q", c.Op), nil)
			return
		}
		cmds[i] = domain.AuthoringCommand{
			Op:   c.Op,
			Args: c.Args,
		}
	}

	key := domain.SolutionKey{
		Repo:    r.PathValue("r"),
		Package: r.PathValue("pkg"),
		ID:      solutionID,
	}
	res, job, err := s.svc.ApplyCommands(r.Context(), key, ifMatch, cmds, req.DryRun)
	if err != nil {
		WriteError(w, err)
		return
	}

	out := apitypes.ApplyCommandsResponse{
		DryRun:         res.DryRun,
		ArgvPreview:    sanitizeArgvPreview(res.ArgvPreview),
		Applied:        res.Applied,
		RegistryOutput: sanitizeRawJSON(res.RegistryOutput),
		Job:            toJobDTOPtr(job),
	}

	if !res.DryRun && res.Applied {
		if updated, err := s.svc.GetSolution(r.Context(), key); err == nil {
			out.SolutionRev = updated.Revision.Value
			if etag := formatSolutionETag(updated.Revision); etag != "" {
				w.Header().Set("ETag", etag)
			}
		}
	}

	WriteJSON(w, http.StatusOK, out)
}

func sanitizeArgvPreview(preview [][]string) [][]string {
	if preview == nil {
		return [][]string{}
	}
	out := make([][]string, len(preview))
	for i, argv := range preview {
		row := make([]string, len(argv))
		for j, arg := range argv {
			row[j] = SanitizeString(arg)
		}
		out[i] = row
	}
	return out
}

func (s *Server) handleGetFile(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	rel := r.PathValue("rel")
	if rel == "" || isUnsafeRelativePath(rel) {
		writeErrorCode(w, domain.ErrPathDenied, "invalid file relative path", nil)
		return
	}
	key := domain.SolutionKey{
		Repo:    r.PathValue("r"),
		Package: r.PathValue("pkg"),
		ID:      r.PathValue("id"),
	}
	fc, err := s.svc.ReadFile(r.Context(), key, rel)
	if err != nil {
		WriteError(w, err)
		return
	}
	etag := formatFileETag(fc)
	if etag != "" {
		w.Header().Set("ETag", etag)
	}

	if wantsRawText(r) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(fc.Content))
		return
	}
	WriteJSON(w, http.StatusOK, toFileContentDTO(fc))
}

func wantsRawText(r *http.Request) bool {
	if raw := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("raw"))); raw == "1" || raw == "true" {
		return true
	}
	if strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("format")), "raw") ||
		strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("format")), "text") {
		return true
	}
	accept := strings.ToLower(r.Header.Get("Accept"))
	if accept == "" || strings.Contains(accept, "application/json") || strings.Contains(accept, "*/*") {
		return false
	}
	return strings.Contains(accept, "text/plain") || strings.Contains(accept, "text/markdown")
}

func (s *Server) handlePutFile(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	rel := r.PathValue("rel")
	if rel == "" || isUnsafeRelativePath(rel) {
		writeErrorCode(w, domain.ErrPathDenied, "invalid file relative path", nil)
		return
	}
	ifMatch := strings.TrimSpace(r.Header.Get("If-Match"))
	if ifMatch == "" {
		writeErrorCode(w, domain.ErrPreconditionRequired, "If-Match header is required to write a file", nil)
		return
	}

	rawBody, err := readAllBody(r)
	if err != nil {
		WriteError(w, err)
		return
	}

	contentBytes, err := extractPutFileBytes(r.Header.Get("Content-Type"), rawBody)
	if err != nil {
		WriteError(w, err)
		return
	}

	key := domain.SolutionKey{
		Repo:    r.PathValue("r"),
		Package: r.PathValue("pkg"),
		ID:      r.PathValue("id"),
	}
	fc, job, err := s.svc.WriteFile(r.Context(), key, rel, contentBytes, ifMatch)
	if err != nil {
		WriteError(w, err)
		return
	}
	if etag := formatFileETag(fc); etag != "" {
		w.Header().Set("ETag", etag)
	}
	WriteJSON(w, http.StatusOK, apitypes.PutFileResponse{
		File:       toFileContentDTO(fc),
		RefreshJob: toJobDTOPtr(job),
	})
}

func extractPutFileBytes(contentType string, rawBody []byte) ([]byte, error) {
	ct := strings.TrimSpace(contentType)
	if ct == "" {
		return rawBody, nil
	}
	mediaType, _, err := mime.ParseMediaType(ct)
	if err != nil {
		return nil, domain.NewError(domain.ErrUnsupportedMedia, "invalid Content-Type header")
	}
	switch strings.ToLower(mediaType) {
	case "text/plain", "text/markdown", "application/octet-stream":
		return rawBody, nil
	case "application/json":
		var payload struct {
			Content *string `json:"content"`
		}
		if err := decodeJSONBytes(rawBody, &payload); err != nil {
			return nil, err
		}
		if payload.Content == nil {
			return nil, domain.NewError(domain.ErrInvalidArgument, "JSON body must contain a string content field")
		}
		return []byte(*payload.Content), nil
	default:
		return nil, domain.NewError(domain.ErrUnsupportedMedia, "Content-Type must be text/plain, text/markdown, or application/json")
	}
}

func (s *Server) handlePreview(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	var req apitypes.PreviewRequest
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
		return
	}
	res, err := s.svc.Preview(r.Context(), kernel.PreviewInput{
		Key: domain.SolutionKey{
			Repo:    r.PathValue("r"),
			Package: req.Package,
			ID:      req.SolutionID,
		},
		Role:           req.Role,
		Locale:         req.Locale,
		PromptOverride: req.PromptOverride,
		Variables:      req.Variables,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toPreviewResponse(res))
}

func (s *Server) handleCreateJob(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	var req apitypes.CreateJobRequest
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
		return
	}
	if strings.TrimSpace(req.Kind) == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "job kind is required", nil)
		return
	}
	job, err := s.svc.CreateJob(r.Context(), kernel.CreateJobInput{
		RepoID: r.PathValue("r"),
		Kind:   domain.JobKind(req.Kind),
		Params: req.Params,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusAccepted, toJobDTO(job))
}

func (s *Server) handleGetJob(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	job, err := s.svc.GetJob(r.Context(), r.PathValue("id"))
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, toJobDTO(job))
}

func (s *Server) handleCancelJob(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	id := r.PathValue("id")
	if err := s.svc.CancelJob(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, map[string]any{"cancelled": id})
}

func (s *Server) handleEvents(w http.ResponseWriter, r *http.Request) {
	hub := s.events
	if hub == nil && s.svc != nil {
		hub = s.svc.Events()
	}
	if hub == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "event stream is unavailable", nil)
		return
	}

	var lastID uint64
	rawLastID := strings.TrimSpace(r.Header.Get("Last-Event-ID"))
	if rawLastID == "" {
		rawLastID = strings.TrimSpace(r.URL.Query().Get("last_event_id"))
	}
	if rawLastID != "" {
		parsed, err := strconv.ParseUint(rawLastID, 10, 64)
		if err != nil {
			writeErrorCode(w, domain.ErrInvalidArgument, "Last-Event-ID must be an unsigned integer", nil)
			return
		}
		lastID = parsed
	}

	flusher, ok := w.(http.Flusher)
	if !ok {
		writeErrorCode(w, domain.ErrInternal, "streaming unsupported", nil)
		return
	}

	sub, err := hub.Subscribe(r.Context(), lastID)
	if err != nil {
		WriteError(w, err)
		return
	}
	defer func() {
		if sub.Cancel != nil {
			sub.Cancel()
		}
	}()
	if s.onSSEStream != nil {
		if release := s.onSSEStream(); release != nil {
			defer release()
		}
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)

	// Flush stream opening comment immediately so clients receive headers without delay.
	_, _ = io.WriteString(w, ": connected\n\n")
	flusher.Flush()

	ticker := time.NewTicker(s.sseHeartbeat)
	defer ticker.Stop()

	ctx := r.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if _, err := io.WriteString(w, ": ping\n\n"); err != nil {
				return
			}
			flusher.Flush()
		case ev, open := <-sub.Events:
			if !open {
				return
			}
			if err := writeSSEEvent(w, ev); err != nil {
				return
			}
			flusher.Flush()
		}
	}
}

func writeSSEEvent(w io.Writer, ev domain.Event) error {
	var buf bytes.Buffer
	if ev.ID > 0 {
		fmt.Fprintf(&buf, "id: %d\n", ev.ID)
	}
	if ev.Type != "" {
		fmt.Fprintf(&buf, "event: %s\n", ev.Type)
	}

	data := sanitizeRawJSON(ev.Data)
	if len(bytes.TrimSpace(data)) == 0 {
		data = json.RawMessage(`{}`)
	} else {
		var compact bytes.Buffer
		if err := json.Compact(&compact, data); err == nil {
			data = compact.Bytes()
		}
	}
	fmt.Fprintf(&buf, "data: %s\n\n", data)
	_, err := w.Write(buf.Bytes())
	return err
}

func readAllBody(r *http.Request) ([]byte, error) {
	if r.Body == nil {
		return nil, nil
	}
	data, err := io.ReadAll(r.Body)
	if err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			return nil, maxBytesErr
		}
		return nil, domain.NewError(domain.ErrInvalidArgument, "failed to read request body")
	}
	return data, nil
}

func decodeJSONBody(r *http.Request, dst any) error {
	data, err := readAllBody(r)
	if err != nil {
		return err
	}
	return decodeJSONBytes(data, dst)
}

func decodeJSONBytes(data []byte, dst any) error {
	if len(bytes.TrimSpace(data)) == 0 {
		return domain.NewError(domain.ErrInvalidArgument, "request body must be valid JSON")
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	if err := dec.Decode(dst); err != nil {
		return domain.NewError(domain.ErrInvalidArgument, "invalid JSON request body")
	}
	return nil
}

func isUnsafeRelativePath(rel string) bool {
	if strings.TrimSpace(rel) == "" {
		return true
	}
	if strings.HasPrefix(rel, "/") || strings.HasPrefix(rel, "\\") {
		return true
	}
	if strings.Contains(rel, "\\") || strings.ContainsRune(rel, '\x00') {
		return true
	}
	if len(rel) >= 2 && rel[1] == ':' && ((rel[0] >= 'a' && rel[0] <= 'z') || (rel[0] >= 'A' && rel[0] <= 'Z')) {
		return true
	}
	for _, seg := range strings.Split(rel, "/") {
		if seg == ".." {
			return true
		}
	}
	return false
}

func etagMatches(ifMatch, current string) bool {
	ifMatch = strings.TrimSpace(ifMatch)
	current = strings.TrimSpace(current)
	if ifMatch == "*" {
		return true
	}
	if ifMatch == current {
		return true
	}
	return ensureQuotedETag(ifMatch) == ensureQuotedETag(current)
}
