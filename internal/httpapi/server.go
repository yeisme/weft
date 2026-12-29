package httpapi

import (
	"cmp"
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/acp/remote"
	"github.com/yeisme/weft/internal/agent"
	identity "github.com/yeisme/weft/internal/auth"
	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/deploy"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/engine"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/mcpclient"
	"github.com/yeisme/weft/internal/playbook"
	"github.com/yeisme/weft/internal/plugins"
	"github.com/yeisme/weft/internal/prototype"
	"github.com/yeisme/weft/internal/research"
	"github.com/yeisme/weft/internal/skills"
	replica "github.com/yeisme/weft/internal/sync"
	"github.com/yeisme/weft/internal/translate"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/watch"
	"github.com/yeisme/weft/pkg/apitypes"
)

const activeMediaCSP = "sandbox allow-scripts; default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'"

func setMediaSecurity(w http.ResponseWriter, m string) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if m == "text/html" || m == "image/svg+xml" {
		w.Header().Set("Content-Security-Policy", activeMediaCSP)
	}
}

type RuntimeOptions struct{ Mode, Version, ListenAddr, PublicURL string }

type Server struct {
	opener          desktopOpener
	providerMu      sync.Mutex
	shareExportMu   sync.Mutex
	oauth           *identity.OAuth
	replica         *replica.Engine
	runtime         RuntimeOptions
	svc             kernel.Service
	vaultSvc        *ingest.Service
	index           *index.Engine
	capture         *capture.Service
	skills          *skills.Engine
	acpMgr          *acp.Manager
	remoteHub       *remote.Hub
	researchRunner  *research.Runner
	linkRunner      *research.LinkRunner
	translateSvc    *translate.Service
	autoEng         *engine.Engine
	deployEng       *deploy.Engine
	creds           *agent.Credentials
	agentHTTPClient *http.Client
	agentMu         sync.Mutex
	insightsMu      sync.RWMutex
	insightsCache   cachedInsightsEntry
	hub             kernel.EventHub
	mux             *http.ServeMux
	handler         http.Handler
	uiHandler       http.Handler
	auth            *AuthManager
	requireAuth     bool
	allowedOrigins  map[string]struct{}
	maxBodyBytes    int64
	sseHeartbeat    time.Duration
	mediaServer     *MediaServer
	drainFn         func(ctx context.Context) (apitypes.DrainResponse, error)
	vaultGCFn       func(ctx context.Context, retention time.Duration) ([]string, error)
	onSSEStream     func() func()
	onTelemetry     func(context.Context, domain.TelemetryEvent)

	protoSvc         *prototype.Service
	playbookSvc      *playbook.Service
	pluginMgr        *plugins.Manager
	mcpClients       *mcpclient.Manager
	companionPairing *companionPairingManager
	watcher          *watch.Service
	previewSecret    []byte
	startedAt        time.Time
}

func NewServer(svc kernel.Service, opts Options, runtimeOptions ...RuntimeOptions) *Server {
	maxBody, heartbeat := opts.MaxBodyBytes, opts.SSEHeartbeatInterval
	if maxBody <= 0 {
		maxBody = DefaultMaxBodyBytes
	}
	if heartbeat <= 0 {
		heartbeat = DefaultSSEHeartbeat
	}
	authMgr, requireAuth := opts.Auth, opts.RequireToken
	if authMgr != nil {
		requireAuth = true
	} else if strings.TrimSpace(opts.APIToken) != "" {
		authMgr, requireAuth = NewAuthManager(opts.APIToken), true
	}
	s := &Server{
		svc: svc, agentHTTPClient: opts.AgentHTTPClient, mux: http.NewServeMux(),
		uiHandler: opts.UIHandler, auth: authMgr, requireAuth: requireAuth,
		allowedOrigins: buildAllowedOriginSet(opts.AllowedOrigins), maxBodyBytes: maxBody,
		sseHeartbeat: heartbeat, mediaServer: opts.MediaServer, drainFn: opts.Drain,
		vaultGCFn: opts.VaultGC, onSSEStream: opts.OnSSEStream, onTelemetry: opts.OnTelemetry,
	}
	if len(runtimeOptions) > 0 {
		s.runtime = runtimeOptions[0]
	}
	s.initVault(&opts)
	s.initAgentServices(&opts)
	s.initAutomation(&opts)
	s.initWorkspace(&opts)
	s.companionPairing = newCompanionPairingManager()
	s.startedAt = time.Now().UTC()
	if s.vaultSvc != nil {
		s.initReplica()
	}
	s.wireAgentSynergy()
	s.registerRoutes()
	s.handler = s.runtimeSecurity(s.securityMiddleware(s.v3ActionMiddleware(s.mux)))
	return s
}

// Keep the mutation hook bound to this vault and index for the server lifetime.
func (s *Server) initVault(opts *Options) {
	svc := s.svc
	hub := opts.EventHub
	if hub == nil && svc != nil {
		hub = svc.Events()
	}
	vaultSvc := opts.VaultService
	if vaultSvc == nil && svc != nil {
		vaultSvc, _ = svc.Vault().(*ingest.Service)
	}
	idx := opts.Index
	if idx == nil && vaultSvc != nil {
		idx = index.New()
		_ = idx.Hydrate(context.Background(), vaultSvc.Store())
	}
	if vaultSvc != nil && idx != nil {
		vaultSvc.SetOnMutate(func(op, assetID string) {
			if op == "deleted" {
				idx.DeleteAsset(assetID)
			} else {
				idx.SyncAssetFromStore(context.Background(), vaultSvc.Store(), assetID)
			}
		})
	}
	s.hub, s.vaultSvc, s.index = hub, vaultSvc, idx
}

func (s *Server) initAgentServices(opts *Options) {
	vaultSvc, idx, hub := s.vaultSvc, s.index, s.hub
	creds := opts.Credentials
	if creds == nil && strings.TrimSpace(opts.DataDir) != "" {
		creds = agent.NewCredentials(opts.DataDir)
	}
	capSvc, skillEng := opts.Capture, opts.Skills
	if capSvc == nil && vaultSvc != nil {
		capSvc = capture.NewService(vaultSvc)
	}
	if skillEng == nil && vaultSvc != nil {
		skillEng = skills.NewEngine(vaultSvc.Store(), idx, creds, opts.AgentHTTPClient)
	}
	acpMgr, transSvc := opts.ACP, opts.Translate
	if acpMgr == nil && vaultSvc != nil {
		acpMgr = acp.NewManager(vaultSvc.Store(), idx, creds, hub, opts.DataDir, opts.AgentHTTPClient)
	}
	if transSvc == nil && vaultSvc != nil {
		transSvc = translate.NewService(vaultSvc.Store(), creds, acpMgr, hub, opts.AgentHTTPClient)
	}
	mcpClients := opts.MCPClients
	if mcpClients == nil && strings.TrimSpace(opts.DataDir) != "" {
		mcpClients = mcpclient.NewManager(opts.DataDir, opts.AgentHTTPClient)
	}
	pluginMgr := opts.Plugins
	if pluginMgr == nil && strings.TrimSpace(opts.DataDir) != "" {
		pluginMgr = plugins.NewManager(opts.DataDir)
	}
	s.creds, s.capture, s.skills = creds, capSvc, skillEng
	s.acpMgr, s.translateSvc = acpMgr, transSvc
	s.mcpClients, s.pluginMgr = mcpClients, pluginMgr
}

func (s *Server) initAutomation(opts *Options) {
	vaultSvc, idx, hub, acpMgr := s.vaultSvc, s.index, s.hub, s.acpMgr
	autoEng := opts.Engine
	if autoEng == nil && vaultSvc != nil {
		autoEng = engine.New(engine.Config{
			Store: vaultSvc.Store(), Index: idx, Hub: hub, Skills: s.skills,
			ACP: acpMgr, Translate: s.translateSvc, MCPCaller: s.mcpClients, DataDir: opts.DataDir,
		})
	}
	deployEng := opts.Deploy
	if deployEng == nil && vaultSvc != nil {
		deployEng = deploy.NewEngine(deploy.Config{
			Store: vaultSvc.Store(), Vault: vaultSvc, Creds: s.creds, Hub: hub,
			DataDir: opts.DataDir, HTTPClient: opts.AgentHTTPClient,
		})
	}
	remoteHub := opts.RemoteACP
	if remoteHub == nil && acpMgr != nil {
		remoteHub = acpMgr.RemoteHub()
	}
	if remoteHub == nil && vaultSvc != nil {
		remoteHub = remote.NewHub(vaultSvc.Store(), s.creds, remote.NewClient(opts.AgentHTTPClient), remote.NewRegistry(""), hub)
	}
	researchRunner := opts.Research
	if researchRunner == nil && vaultSvc != nil {
		researchRunner = research.NewRunner(research.RunnerConfig{
			Store: vaultSvc.Store(), Vault: vaultSvc, Index: idx, ACP: acpMgr, Hub: hub,
		})
	}
	linkRunner := opts.LinkResearch
	if linkRunner == nil && vaultSvc != nil {
		linkRunner = research.NewLinkRunner(research.LinkRunnerConfig{Vault: vaultSvc, Capture: s.capture, Index: idx, ACP: acpMgr, MCP: s.mcpClients, Hub: hub})
	}
	s.autoEng, s.deployEng, s.remoteHub = autoEng, deployEng, remoteHub
	s.researchRunner, s.linkRunner = researchRunner, linkRunner
}

func (s *Server) initWorkspace(opts *Options) {
	vaultSvc, idx, hub := s.vaultSvc, s.index, s.hub
	previewSecret := make([]byte, 32)
	_, _ = rand.Read(previewSecret)
	if vaultSvc != nil {
		s.protoSvc = prototype.NewService(prototype.Config{
			Store: vaultSvc.Store(), CAS: vaultSvc.CAS(), Index: idx, ACP: s.acpMgr,
			Creds: s.creds, Hub: hub, HTTPClient: opts.AgentHTTPClient,
		})
		s.playbookSvc = playbook.NewService(playbook.Config{
			Store: vaultSvc.Store(), CAS: vaultSvc.CAS(), Index: idx,
			Creds: s.creds, Hub: hub, HTTPClient: opts.AgentHTTPClient,
		})
	}
	watcher := opts.Watcher
	if watcher == nil && strings.TrimSpace(opts.DataDir) != "" && vaultSvc != nil {
		watcher = watch.NewService(opts.DataDir, vaultSvc, idx, hub, watch.Options{})
	}
	s.previewSecret, s.watcher = previewSecret, watcher
}

// The CAS-root credential fallback belongs to the local identity/replica path.
// Earlier service constructors receive only injected or DataDir credentials.
func (s *Server) initReplica() {
	vaultSvc, idx := s.vaultSvc, s.index
	if s.auth == nil {
		s.auth = NewAuthManager("")
	}
	s.auth.SetCompanionAuthenticator(vaultSvc.Store().AuthenticateCompanionToken)
	if s.creds == nil {
		s.creds = agent.NewCredentials(vaultSvc.CAS().Root())
	}
	s.oauth = identity.NewOAuth(s.agentHTTPClient, s.creds)
	s.replica = replica.New(vaultSvc.Store(), vaultSvc.CAS(), s.creds, s.hub, s.agentHTTPClient)
	if s.runtime.Mode != "" {
		s.replica.Mode = s.runtime.Mode
	}
	if s.runtime.Version != "" {
		s.replica.Version = s.runtime.Version
	}
	s.replica.ListenAddr, s.replica.PublicURL = s.runtime.ListenAddr, s.runtime.PublicURL
	s.replica.LANHandler = http.HandlerFunc(s.serveLAN)
	s.replica.Changed = func(ctx context.Context, kind, id string) {
		if idx == nil {
			return
		}
		switch kind {
		case "asset":
			idx.SyncAssetFromStore(ctx, vaultSvc.Store(), id)
		case "project":
			idx.SyncProjects(ctx, vaultSvc.Store())
		}
	}
}

func (s *Server) Auth() *AuthManager                               { return s.auth }
func (s *Server) Index() *index.Engine                             { return s.index }
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) { s.handler.ServeHTTP(w, r) }

func (s *Server) bodyLimitForRequest(r *http.Request) int64 {
	if r.Method == http.MethodPut && strings.HasPrefix(r.URL.Path, "/api/v1/vault/assets/") && strings.HasSuffix(r.URL.Path, "/preview") {
		return 9 << 20
	}
	if strings.HasPrefix(r.URL.Path, "/api/v1/sync/blobs/") || r.URL.Path == "/api/v1/vault/assets:ingest" || r.URL.Path == "/api/v1/packs:import" {
		return MaxUploadBodyBytes
	}
	return s.maxBodyBytes
}

func (s *Server) ensureService(w http.ResponseWriter) bool {
	if s.svc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "service unavailable", nil)
		return false
	}
	return true
}

func (s *Server) metadataStore() (*store.Store, error) {
	if s.vaultSvc == nil || s.vaultSvc.Store() == nil {
		return nil, domain.NewError(domain.ErrDaemonRequired, "vault store unavailable")
	}
	return s.vaultSvc.Store(), nil
}

func (s *Server) storeOrErr(w http.ResponseWriter) (*store.Store, bool) {
	st, err := s.metadataStore()
	if err != nil {
		WriteError(w, err)
		return nil, false
	}
	return st, true
}

func decodeOrErr(w http.ResponseWriter, r *http.Request, dst any) bool {
	if err := decodeJSONBody(r, dst); err != nil {
		WriteError(w, err)
		return false
	}
	return true
}

func writeRawJSON(w http.ResponseWriter, raw []byte) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(raw)
}

func (s *Server) syncIndexAssets(ctx context.Context, st *store.Store, ids []string) {
	if s.index == nil {
		return
	}
	for _, id := range ids {
		s.index.SyncAssetFromStore(ctx, st, id)
	}
}

func (s *Server) publishEvent(ctx context.Context, evType domain.EventType, payload any) {
	if s.hub != nil {
		_, _ = s.hub.Publish(ctx, evType, payload)
	}
}

func (s *Server) recordTelemetry(ctx context.Context, kind, name, status string, elapsed time.Duration) {
	ev := store.NewTelemetry(kind, name, status, elapsed)
	if s.onTelemetry != nil {
		s.onTelemetry(ctx, ev)
		return
	}
	if st, err := s.metadataStore(); err == nil && !st.ReadOnly() {
		_ = st.RecordTelemetry(ctx, ev)
		if s.index != nil {
			s.index.SyncTelemetry(ctx, st)
		}
	}
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	if !s.ensureService(w) {
		return
	}
	h, err := s.svc.Health(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	var indexed int
	var gen uint64
	if s.index != nil {
		indexed, gen, _ = s.index.Stats()
	}
	WriteJSON(w, http.StatusOK, apitypes.HealthResponse{
		OK: true, Version: h.Version, API: apitypes.APIVersion, Role: h.Role, Mode: h.Mode,
		ActiveJobs: max(h.ActiveJobs, s.activeWork()), IndexedAssets: indexed, IndexGen: gen, StartedAt: h.StartedAt,
	})
}

func (s *Server) handleAdminDrain(w http.ResponseWriter, r *http.Request) {
	if s.drainFn == nil {
		WriteJSON(w, http.StatusOK, apitypes.DrainResponse{Draining: true})
		return
	}
	res, err := s.drainFn(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, res)
}

func (s *Server) handleAdminVaultGC(w http.ResponseWriter, r *http.Request) {
	var req struct {
		DryRun           bool  `json:"dry_run"`
		RetentionSeconds int64 `json:"retention_seconds"`
	}
	_ = decodeJSONBody(r, &req)
	ret := store.DefaultBlobGCRetention
	if req.RetentionSeconds > 0 {
		ret = time.Duration(req.RetentionSeconds) * time.Second
	}
	swept := []string{}
	if !req.DryRun {
		var err error
		if s.vaultGCFn != nil {
			swept, err = s.vaultGCFn(r.Context(), ret)
		} else if s.vaultSvc != nil {
			swept, err = s.vaultSvc.SweepUnreferencedBlobs(r.Context(), ret)
		}
		if err != nil {
			WriteError(w, err)
			return
		}
		if swept == nil {
			swept = []string{}
		}
	}
	WriteJSON(w, http.StatusOK, map[string]any{"dry_run": req.DryRun, "retention": ret.String(), "swept_count": len(swept), "swept_blobs": swept})
}

func (s *Server) handleEventsSSE(w http.ResponseWriter, r *http.Request) {
	if s.hub == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "event stream unavailable", nil)
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeErrorCode(w, domain.ErrInternal, "streaming unsupported", nil)
		return
	}
	// A browser sends the header only when it reconnects by itself. A page that opens its stream anew says it here.
	last := cmp.Or(strings.TrimSpace(r.Header.Get("Last-Event-ID")), strings.TrimSpace(r.URL.Query().Get("since")))
	lastID, _ := strconv.ParseUint(last, 10, 64)
	sub, err := s.hub.Subscribe(r.Context(), lastID)
	if err != nil {
		WriteError(w, err)
		return
	}
	defer sub.Cancel()
	if s.onSSEStream != nil {
		if release := s.onSSEStream(); release != nil {
			defer release()
		}
	}
	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	send := func(ev domain.Event) {
		raw, _ := json.Marshal(apitypes.SSEEventDTO{ID: ev.ID, Type: string(ev.Type), Timestamp: ev.Timestamp, Data: ev.Data})
		_, _ = fmt.Fprintf(w, "id: %d\nevent: %s\ndata: %s\n\n", ev.ID, ev.Type, raw)
		flusher.Flush()
	}
	send(domain.Event{ID: sub.After, Type: domain.EventStreamOpen, Timestamp: time.Now().UTC(), Data: json.RawMessage(`{}`)})

	ticker := time.NewTicker(s.sseHeartbeat)
	defer ticker.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-ticker.C:
			_, _ = io.WriteString(w, ": keepalive\n\n")
			flusher.Flush()
		case ev, open := <-sub.Events:
			if !open {
				return
			}
			send(ev)
		}
	}
}

func (s *Server) handleFallback(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/api/") {
		writeErrorCode(w, domain.ErrNotFound, "API endpoint not found", nil)
		return
	}
	if s.uiHandler != nil {
		s.uiHandler.ServeHTTP(w, r)
		return
	}
	writeErrorCode(w, domain.ErrNotFound, "not found", nil)
}

func decodeJSONBody(r *http.Request, dst any) error {
	if r.Body == nil {
		return nil
	}
	raw, err := io.ReadAll(r.Body)
	if err != nil {
		return err
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		return nil
	}
	if err := json.Unmarshal(raw, dst); err != nil {
		return domain.NewError(domain.ErrInvalidArgument, "invalid JSON request body")
	}
	return nil
}

func readAllBody(r *http.Request) ([]byte, error) {
	if r.Body == nil {
		return nil, nil
	}
	return io.ReadAll(r.Body)
}

func parseIfMatchRevision(raw string) (int64, error) {
	s := strings.TrimSpace(raw)
	if s == "" || s == "*" {
		return 0, nil
	}
	n, err := strconv.ParseInt(strings.Trim(strings.TrimPrefix(s, "W/"), `"`), 10, 64)
	if err != nil || n <= 0 {
		return 0, domain.NewError(domain.ErrInvalidArgument, "invalid If-Match revision")
	}
	return n, nil
}

func hasPathTraversal(r *http.Request) bool {
	p := r.URL.Path
	return strings.Contains(p, "..") || strings.Contains(p, "\\") || strings.Contains(r.URL.RawPath, "%2e") || strings.Contains(r.URL.RawPath, "%2E")
}

func parseTagStrings(raw []string) ([]domain.AssetTag, error) {
	out := make([]domain.AssetTag, 0, len(raw))
	for _, s := range raw {
		if s = strings.TrimSpace(s); s == "" {
			continue
		}
		t, err := domain.ParseTag(s)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, nil
}
