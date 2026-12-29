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
	acpMgr, transSvc, autoEng := opts.ACP, opts.Translate, opts.Engine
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
	if autoEng == nil && vaultSvc != nil {
		autoEng = engine.New(engine.Config{
			Store: vaultSvc.Store(), Index: idx, Hub: hub, Skills: skillEng,
			ACP: acpMgr, Translate: transSvc, MCPCaller: mcpClients, DataDir: opts.DataDir,
		})
	}
	deployEng := opts.Deploy
	if deployEng == nil && vaultSvc != nil {
		deployEng = deploy.NewEngine(deploy.Config{
			Store: vaultSvc.Store(), Vault: vaultSvc, Creds: creds, Hub: hub,
			DataDir: opts.DataDir, HTTPClient: opts.AgentHTTPClient,
		})
	}
	remoteHub := opts.RemoteACP
	if remoteHub == nil && acpMgr != nil {
		remoteHub = acpMgr.RemoteHub()
	}
	if remoteHub == nil && vaultSvc != nil {
		remoteHub = remote.NewHub(vaultSvc.Store(), creds, remote.NewClient(opts.AgentHTTPClient), remote.NewRegistry(""), hub)
	}
	researchRunner := opts.Research
	if researchRunner == nil && vaultSvc != nil {
		researchRunner = research.NewRunner(research.RunnerConfig{
			Store: vaultSvc.Store(), Vault: vaultSvc, Index: idx, ACP: acpMgr, Hub: hub,
		})
	}
	linkRunner := opts.LinkResearch
	if linkRunner == nil && vaultSvc != nil {
		linkRunner = research.NewLinkRunner(research.LinkRunnerConfig{Vault: vaultSvc, Capture: capSvc, Index: idx, ACP: acpMgr, MCP: mcpClients, Hub: hub})
	}
	previewSecret := make([]byte, 32)
	_, _ = rand.Read(previewSecret)
	var protoSvc *prototype.Service
	var playbookSvc *playbook.Service
	if vaultSvc != nil {
		protoSvc = prototype.NewService(prototype.Config{
			Store: vaultSvc.Store(), CAS: vaultSvc.CAS(), Index: idx, ACP: acpMgr,
			Creds: creds, Hub: hub, HTTPClient: opts.AgentHTTPClient,
		})
		playbookSvc = playbook.NewService(playbook.Config{
			Store: vaultSvc.Store(), CAS: vaultSvc.CAS(), Index: idx,
			Creds: creds, Hub: hub, HTTPClient: opts.AgentHTTPClient,
		})
	}
	watcher := opts.Watcher
	if watcher == nil && strings.TrimSpace(opts.DataDir) != "" && vaultSvc != nil {
		watcher = watch.NewService(opts.DataDir, vaultSvc, idx, hub, watch.Options{})
	}
	s := &Server{
		svc: svc, vaultSvc: vaultSvc, index: idx, capture: capSvc, skills: skillEng,
		acpMgr: acpMgr, remoteHub: remoteHub, researchRunner: researchRunner, linkRunner: linkRunner,
		translateSvc: transSvc, autoEng: autoEng, deployEng: deployEng,
		creds: creds, agentHTTPClient: opts.AgentHTTPClient, hub: hub, mux: http.NewServeMux(),
		uiHandler: opts.UIHandler, auth: authMgr, requireAuth: requireAuth,
		allowedOrigins: buildAllowedOriginSet(opts.AllowedOrigins), maxBodyBytes: maxBody,
		sseHeartbeat: heartbeat, mediaServer: opts.MediaServer, drainFn: opts.Drain,
		vaultGCFn: opts.VaultGC, onSSEStream: opts.OnSSEStream, onTelemetry: opts.OnTelemetry, protoSvc: protoSvc, playbookSvc: playbookSvc, pluginMgr: pluginMgr, mcpClients: mcpClients, companionPairing: newCompanionPairingManager(), watcher: watcher, previewSecret: previewSecret, startedAt: time.Now().UTC(),
	}
	if len(runtimeOptions) > 0 {
		s.runtime = runtimeOptions[0]
	}
	if vaultSvc != nil {
		if s.auth == nil {
			s.auth = NewAuthManager("")
		}
		s.auth.SetCompanionAuthenticator(vaultSvc.Store().AuthenticateCompanionToken)
		if creds == nil {
			creds = agent.NewCredentials(vaultSvc.CAS().Root())
			s.creds = creds
		}
		s.oauth = identity.NewOAuth(opts.AgentHTTPClient, creds)
		s.replica = replica.New(vaultSvc.Store(), vaultSvc.CAS(), creds, hub, opts.AgentHTTPClient)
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
	s.wireAgentSynergy()
	s.registerRoutes()
	s.handler = s.runtimeSecurity(s.securityMiddleware(s.v3ActionMiddleware(s.mux)))
	return s
}

func (s *Server) Auth() *AuthManager                               { return s.auth }
func (s *Server) Index() *index.Engine                             { return s.index }
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) { s.handler.ServeHTTP(w, r) }

func (s *Server) registerRoutes() {
	m := s.mux
	s.registerResearchRunRoutes(m)
	s.registerAgentActivityRoutes(m)
	m.HandleFunc("GET /auth/login", s.handleAuthLogin)
	m.HandleFunc("GET /api/v1/auth/status", s.handleAuthStatus)
	m.HandleFunc("POST /api/v1/auth/session", s.handleAuthSession)
	m.HandleFunc("POST /api/v1/auth/logout", s.handleAuthLogout)
	m.HandleFunc("GET /api/v1/health", s.handleHealth)
	m.HandleFunc("GET /api/v1/events", s.handleEventsSSE)
	m.HandleFunc("POST /api/v1/admin/drain", s.handleAdminDrain)
	m.HandleFunc("POST /api/v1/admin/vault/gc", s.handleAdminVaultGC)
	m.HandleFunc("GET /api/v1/vault/assets", s.handleListAssets)
	m.HandleFunc("POST /api/v1/vault/assets:ingest", s.handleIngestAsset)
	m.HandleFunc("POST /api/v1/vault/assets:batch", s.handleBatchAssets)
	m.HandleFunc("GET /api/v1/vault/assets/{id}", s.handleGetAsset)
	m.HandleFunc("PATCH /api/v1/vault/assets/{id}", s.handlePatchAsset)
	m.HandleFunc("DELETE /api/v1/vault/assets/{id}", s.handleDeleteAsset)
	m.HandleFunc("POST /api/v1/vault/assets/{id}", s.handleAssetAction)
	m.HandleFunc("GET /api/v1/vault/previews:pending", s.pendingPreviews)
	m.HandleFunc("PUT /api/v1/vault/assets/{id}/preview", s.putPreview)
	m.HandleFunc("GET /api/v1/vault/assets/{id}/content", s.handleAssetContent)
	m.HandleFunc("GET /api/v1/vault/assets/{id}/similar", s.handleSimilarAssets)
	m.HandleFunc("GET /api/v1/vault/assets/{id}/regions", s.handleListAssetRegions)
	m.HandleFunc("POST /api/v1/vault/assets/{id}/regions", s.handleCreateAssetRegion)
	m.HandleFunc("PATCH /api/v1/vault/assets/{id}/regions/{rid}", s.handlePatchAssetRegion)
	m.HandleFunc("DELETE /api/v1/vault/assets/{id}/regions/{rid}", s.handleDeleteAssetRegion)
	m.HandleFunc("POST /api/v1/companion/pair:start", s.handleCompanionPairStart)
	m.HandleFunc("GET /api/v1/companion/pair/{challenge_id}", s.handleCompanionPairPoll)
	m.HandleFunc("POST /api/v1/companion/pair/{challenge_id}", s.handleCompanionPairAction)
	m.HandleFunc("GET /api/v1/companion/clients", s.handleListCompanionClients)
	m.HandleFunc("DELETE /api/v1/companion/clients/{id}", s.handleRevokeCompanionClient)
	m.HandleFunc("GET /api/v1/watch/folders", s.handleListWatchFolders)
	m.HandleFunc("POST /api/v1/watch/folders", s.handleAddWatchFolder)
	m.HandleFunc("PATCH /api/v1/watch/folders/{id}", s.handlePatchWatchFolder)
	m.HandleFunc("DELETE /api/v1/watch/folders/{id}", s.handleDeleteWatchFolder)
	m.HandleFunc("POST /api/v1/watch/folders/{id}", s.handleWatchFolderAction)
	m.HandleFunc("POST /api/v1/vault/media-cap", s.handleMediaCap)
	m.HandleFunc("GET /api/v1/vault/facets", s.handleVaultFacets)
	m.HandleFunc("POST /api/v1/vault/starter:seed", s.handleStarterSeed)
	m.HandleFunc("POST /api/v1/vault/import", s.handleVaultImport)
	m.HandleFunc("GET /api/v1/vault/trash", s.handleListTrash)
	m.HandleFunc("POST /api/v1/vault/trash", s.handleTrash)
	m.HandleFunc("POST /api/v1/vault/trash:restore", s.handleRestoreTrash)
	m.HandleFunc("POST /api/v1/vault/trash:empty", s.handleEmptyTrash)
	m.HandleFunc("DELETE /api/v1/vault/trash/{id}", s.handlePurgeTrashItem)
	m.HandleFunc("GET /api/v1/vault/trash/settings", s.handleGetTrashSettings)
	m.HandleFunc("PUT /api/v1/vault/trash/settings", s.handlePutTrashSettings)
	m.HandleFunc("GET /api/v1/vault/summary", s.handleVaultSummary)

	m.HandleFunc("GET /api/v1/audio/library", s.handleAudioLibrary)
	m.HandleFunc("PATCH /api/v1/audio/tracks/{asset_id}", s.handlePatchAudioTrack)
	m.HandleFunc("POST /api/v1/audio/tracks/{asset_id}", s.handleAudioTrackAction)
	m.HandleFunc("GET /api/v1/audio/playlists", s.handleListAudioPlaylists)
	m.HandleFunc("POST /api/v1/audio/playlists", s.handleCreateAudioPlaylist)
	m.HandleFunc("PATCH /api/v1/audio/playlists/{id}", s.handlePatchAudioPlaylist)
	m.HandleFunc("DELETE /api/v1/audio/playlists/{id}", s.handleDeleteAudioPlaylist)
	m.HandleFunc("PUT /api/v1/audio/playlists/{id}/items", s.handleReplacePlaylistItems)
	m.HandleFunc("POST /api/v1/capture/snippet", s.handleCaptureSnippet)
	m.HandleFunc("POST /api/v1/capture/url", s.handleCaptureURL)
	m.HandleFunc("POST /api/v1/capture/thought", s.handleCaptureThought)
	m.HandleFunc("GET /api/v1/vault/collections", s.handleListCollections)
	m.HandleFunc("POST /api/v1/vault/collections", s.handleCreateCollection)
	m.HandleFunc("POST /api/v1/vault/collections:move", s.handleMoveCollections)
	m.HandleFunc("POST /api/v1/vault/collections:pin", s.handlePinCollections)
	m.HandleFunc("GET /api/v1/vault/collections/{id}", s.handleGetCollection)
	m.HandleFunc("PATCH /api/v1/vault/collections/{id}", s.handlePatchCollection)
	m.HandleFunc("DELETE /api/v1/vault/collections/{id}", s.handleDeleteCollection)
	m.HandleFunc("POST /api/v1/vault/collections/{id}/items", s.handleUpsertCollectionItem)
	m.HandleFunc("PUT /api/v1/vault/collections/{id}/items", s.handleUpsertCollectionItem)
	m.HandleFunc("DELETE /api/v1/vault/collections/{id}/items/{asset_id}", s.handleRemoveCollectionItem)
	m.HandleFunc("GET /api/v1/tags", s.handleListTags)
	m.HandleFunc("POST /api/v1/tags:rename", s.handleRenameTag)
	m.HandleFunc("POST /api/v1/tags:merge", s.handleMergeTags)
	m.HandleFunc("POST /api/v1/tags:auto-classify", s.handleAutoClassifyTags)
	m.HandleFunc("POST /api/v1/tags:apply-classify", s.handleApplyTagClassify)
	m.HandleFunc("PATCH /api/v1/tags/{key}", s.handlePatchTagMeta)
	m.HandleFunc("DELETE /api/v1/tags/{key}", s.handleDeleteTag)
	m.HandleFunc("POST /api/v1/tag-groups", s.handleCreateTagGroup)
	m.HandleFunc("DELETE /api/v1/tag-groups/{id}", s.handleDeleteTagGroup)
	m.HandleFunc("GET /api/v1/projects", s.handleListProjects)
	m.HandleFunc("POST /api/v1/projects", s.handleCreateProject)
	m.HandleFunc("GET /api/v1/projects/{id}", s.handleGetProject)
	m.HandleFunc("PATCH /api/v1/projects/{id}", s.handlePatchProject)
	m.HandleFunc("DELETE /api/v1/projects/{id}", s.handleDeleteProject)
	m.HandleFunc("POST /api/v1/projects/{id}/assets", s.handleLinkProjectAsset)
	m.HandleFunc("DELETE /api/v1/projects/{id}/assets/{asset_id}", s.handleUnlinkProjectAsset)
	m.HandleFunc("POST /api/v1/projects/{id}", s.handleProjectAction)
	m.HandleFunc("GET /api/v1/projects/{id}/pack-audit", s.handlePackAudit)
	m.HandleFunc("GET /api/v1/projects/{id}/showcase.html", s.handleProjectShowcaseHTML)
	m.HandleFunc("GET /api/v1/projects/{id}/page.html", s.handleProjectPageHTML)
	m.HandleFunc("GET /api/v1/projects/{id}/revisions", s.handleListProjectRevisions)
	m.HandleFunc("POST /api/v1/projects/{id}/revisions/{rev_id}", s.handleRestoreProjectRevision)
	m.HandleFunc("GET /api/v1/projects/{id}/backlinks", s.handleProjectBacklinks)
	m.HandleFunc("GET /api/v1/projects/{id}/shares", s.handleListProjectShares)
	m.HandleFunc("POST /api/v1/projects/{id}/shares", s.handleCreateProjectShare)
	m.HandleFunc("PATCH /api/v1/projects/{id}/shares/{share_id}", s.handlePatchProjectShare)
	m.HandleFunc("DELETE /api/v1/projects/{id}/shares/{share_id}", s.handleDeleteProjectShare)
	m.HandleFunc("GET /api/v1/public/shares/{token}", s.handlePublicShareGet)
	m.HandleFunc("GET /api/v1/public/shares/{token}/assets/{asset_id}/content", s.handlePublicShareAssetContent)
	m.HandleFunc("GET /api/v1/public/shares/{token}/download.md", s.handlePublicShareDownloadMD)
	m.HandleFunc("POST /api/v1/packs:import", s.handleImportPack)
	m.HandleFunc("GET /api/v1/changes", s.handleListChanges)
	m.HandleFunc("POST /api/v1/changes:preview", s.handlePreviewChanges)
	m.HandleFunc("POST /api/v1/changes:apply", s.handleApplyChanges)
	m.HandleFunc("POST /api/v1/changes:undo", s.handleUndoChanges)
	m.HandleFunc("POST /api/v1/changes:redo", s.handleRedoChanges)
	m.HandleFunc("GET /api/v1/insights", s.handleInsights)
	s.registerAgentAndSkillRoutes()
	s.registerM10Routes()
	s.registerACPSessions()
	m.HandleFunc("POST /api/v1/agent/sessions/{id}/cancel", s.handleCancelAgentSessionRun)
	m.HandleFunc("GET /api/v1/agent/sessions/{id}/status", s.handleGetAgentSessionStatus)
	m.HandleFunc("POST /api/v1/agent/sessions/{id}/messages", s.handleAgentSessionMessages)
	m.HandleFunc("POST /api/v1/acp/sessions/{id}/cancel", s.handleCancelAgentSessionRun)
	m.HandleFunc("GET /api/v1/acp/sessions/{id}/status", s.handleGetAgentSessionStatus)
	s.registerM12Routes()
	s.registerM13Routes()
	s.registerIdentity()
	s.registerSync()
	s.registerPrototypeRoutes()
	s.registerPlaybookRoutes()
	s.registerShareRoutes()
	m.HandleFunc("GET /api/v1/mcp/status", s.handleMCPStatus)
	m.HandleFunc("GET /api/v1/mcp/clients", s.handleListMCPClients)
	m.HandleFunc("POST /api/v1/mcp/clients", s.handleUpsertMCPClient)
	m.HandleFunc("DELETE /api/v1/mcp/clients/{id}", s.handleDeleteMCPClient)
	m.HandleFunc("POST /api/v1/mcp/clients/{id}", s.handleTestMCPClient)
	m.HandleFunc("GET /api/v1/mcp/client-presets", s.handleListMCPClientPresets)
	m.HandleFunc("POST /api/v1/mcp", s.handleMCP)
	s.registerV3InteropRoutes()
	m.HandleFunc("/", s.handleFallback)
}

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
