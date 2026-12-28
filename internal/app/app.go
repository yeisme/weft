// Package app is Weft's single composition root wiring daemon leader election,
// Vault CAS/SQLite ingest, in-memory bitset index, 3-source capture, Creator Skills,
// loopback media server, httpapi, and embedded webui.
package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/internal/daemon"
	"github.com/yeisme/weft/internal/deploy"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/engine"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/mcpclient"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/internal/plugins"
	"github.com/yeisme/weft/internal/research"
	"github.com/yeisme/weft/internal/skills"
	replica "github.com/yeisme/weft/internal/sync"
	"github.com/yeisme/weft/internal/translate"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/migrate"
	"github.com/yeisme/weft/internal/vault/phash"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/watch"
	"github.com/yeisme/weft/internal/webui"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	DefaultListenAddr      = "127.0.0.1:0"
	DefaultShutdownTimeout = 5 * time.Second
	EnvEndpoint            = "WEFT_ENDPOINT"
	EnvWatchDirs           = "WEFT_WATCH_DIRS"
)

var Version = apitypes.ReleaseVersion

type AlreadyRunningError struct {
	Discovery    daemon.Discovery
	HasDiscovery bool
}

func (e *AlreadyRunningError) Error() string {
	if e != nil && e.HasDiscovery {
		return fmt.Sprintf("weft leader is already running (pid=%d, endpoint=%s)", e.Discovery.PID, SafeEndpointLabel(e.Discovery.Endpoint))
	}
	return daemon.ErrLockHeld.Error()
}
func (e *AlreadyRunningError) Unwrap() error { return daemon.ErrLockHeld }

type ServerConfig struct {
	RuntimeMode, PublicURL                                   string
	Version, Addr, DataDir, DevUIURL, APIToken, TokenOutPath string
	UseUDS, ReadOnly, EnableUI, DevReusableToken, NoAuth     bool
	DisableResearchScheduler                                 bool
	AllowedOrigins, WatchDirs                                []string
	WatchFolderInterval, IdleTimeout, ShutdownTimeout        time.Duration
	ResearchTickInterval                                     time.Duration
}

type LocalBundle struct {
	Paths      platform.Paths
	Vault      *ingest.Service
	Index      *index.Engine
	Capture    *capture.Service
	Skills     *skills.Engine
	ACP        *acp.Manager
	Translate  *translate.Service
	Engine     *engine.Engine
	Deploy     *deploy.Engine
	Creds      *agent.Credentials
	Plugins    *plugins.Manager
	MCPClients *mcpclient.Manager
}

func (b *LocalBundle) Close() error {
	if b != nil && b.ACP != nil {
		b.ACP.Close()
	}
	if b != nil && b.Vault != nil {
		return b.Vault.Close()
	}
	return nil
}

type DoctorDaemonStatus struct {
	Running       bool   `json:"running"`
	Version       string `json:"version,omitempty"`
	API           int    `json:"api,omitempty"`
	Role          string `json:"role,omitempty"`
	Mode          string `json:"mode,omitempty"`
	IndexedAssets int    `json:"indexed_assets"`
	Endpoint      string `json:"endpoint,omitempty"`
}

type DoctorReport struct {
	RuntimeMode   string             `json:"runtime_mode"`
	SyncPeers     int                `json:"sync_peers"`
	OpenConflicts int                `json:"open_conflicts"`
	OK            bool               `json:"ok"`
	WeftVersion   string             `json:"weft_version"`
	SchemaVersion int                `json:"schema_version"`
	IndexedAssets int                `json:"indexed_assets"`
	AudioTracks   int                `json:"audio_tracks"`
	TrashCount    int                `json:"trash_count"`
	Daemon        DoctorDaemonStatus `json:"daemon"`
}

type Runtime struct {
	api                                   *httpapi.Server
	version, endpoint, loginURL, apiToken string
	paths                                 platform.Paths
	vaultSvc                              *ingest.Service
	index                                 *index.Engine
	autoEng                               *engine.Engine
	pluginMgr                             *plugins.Manager
	mcpClients                            *mcpclient.Manager
	researchSched                         *research.Scheduler
	watchFolderDone                       chan struct{}
	watchSvcDone                          chan struct{}
	mediaServer                           *httpapi.MediaServer
	httpServer                            *http.Server
	ctrlListener                          *daemon.ControlListener
	leader                                *daemon.Leader
	idleMonitor                           *daemon.IdleMonitor
	shutdownTimeout                       time.Duration
	baseCancel                            context.CancelFunc
	draining                              atomic.Bool
	drainOnce, shutdownOnce               sync.Once
	endStreams                            context.CancelFunc
	drainCh                               chan struct{}
	serveErrCh                            chan error
}

func ResolvePaths(dataDir string) (platform.Paths, error) {
	if strings.TrimSpace(dataDir) != "" {
		return platform.ResolvePathsFor(dataDir), nil
	}
	return platform.ResolvePaths()
}

func ParseWatchDirs(envRaw string, cliEntries []string) []string {
	var out []string
	seen := map[string]struct{}{}
	for _, raw := range append([]string{envRaw}, cliEntries...) {
		for _, part := range strings.Split(raw, ",") {
			if t := strings.TrimSpace(part); t != "" {
				if _, ok := seen[t]; !ok {
					seen[t] = struct{}{}
					out = append(out, t)
				}
			}
		}
	}
	return out
}

func OpenLocal(ctx context.Context, dataDir string, readOnly bool) (*LocalBundle, error) {
	paths, err := ResolvePaths(dataDir)
	if err != nil {
		return nil, err
	}
	if !readOnly {
		if err := platform.EnsureDirs(paths); err != nil {
			return nil, err
		}
	}
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{
		VaultDir: paths.VaultDir, ReadOnly: readOnly,
		OnAnalyzed: func(c context.Context, cs *cas.Store, st *store.Store, sha string) {
			_, _ = phash.ComputeAndPersist(c, cs, st, sha)
		},
	})
	if err != nil {
		return nil, err
	}
	idx := index.New()
	if err := idx.Hydrate(ctx, vaultSvc.Store()); err != nil {
		_ = vaultSvc.Close()
		return nil, err
	}
	vaultSvc.SetOnMutate(func(op, id string) {
		if op == "deleted" {
			idx.DeleteAsset(id)
		} else {
			idx.SyncAssetFromStore(context.Background(), vaultSvc.Store(), id)
		}
	})
	creds := agent.NewCredentials(paths.DataDir)
	mcpClients := mcpclient.NewManager(paths.DataDir, nil)
	pluginMgr := plugins.NewManager(paths.DataDir)
	skillEng := skills.NewEngine(vaultSvc.Store(), idx, creds, nil)
	acpMgr := acp.NewManager(vaultSvc.Store(), idx, creds, nil, paths.DataDir, nil)
	transSvc := translate.NewService(vaultSvc.Store(), creds, acpMgr, nil, nil)
	autoEng := engine.New(engine.Config{
		Store: vaultSvc.Store(), Index: idx, Skills: skillEng, ACP: acpMgr, Translate: transSvc, MCPCaller: mcpClients, DataDir: paths.DataDir,
	})
	deployEng := deploy.NewEngine(deploy.Config{
		Store: vaultSvc.Store(), Vault: vaultSvc, Creds: creds, DataDir: paths.DataDir,
	})
	return &LocalBundle{
		Paths: paths, Vault: vaultSvc, Index: idx,
		Capture: capture.NewService(vaultSvc), Skills: skillEng,
		ACP: acpMgr, Translate: transSvc, Engine: autoEng, Deploy: deployEng, Creds: creds,
		Plugins: pluginMgr, MCPClients: mcpClients,
	}, nil
}

func StartServer(ctx context.Context, cfg ServerConfig) (_ *Runtime, retErr error) {
	if cfg.RuntimeMode == "" {
		cfg.RuntimeMode = "embedded"
	}
	if cfg.RuntimeMode != "embedded" && cfg.RuntimeMode != "headless" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "invalid runtime mode")
	}
	if cfg.PublicURL != "" && !replica.ValidEndpoint(cfg.PublicURL) {
		return nil, domain.NewError(domain.ErrInvalidArgument, "public URL must be an HTTP origin")
	}
	ver := strings.TrimSpace(cfg.Version)
	if ver == "" {
		ver = Version
	}
	paths, err := ResolvePaths(cfg.DataDir)
	if err != nil {
		return nil, err
	}
	if err := platform.EnsureDirs(paths); err != nil {
		return nil, err
	}

	var cleanups []func()
	defer func() {
		if retErr != nil {
			for i := len(cleanups) - 1; i >= 0; i-- {
				cleanups[i]()
			}
		}
	}()

	var lk *daemon.Lock
	if !cfg.ReadOnly {
		lk, err = daemon.AcquireLock(paths.LockPath)
		if err != nil {
			if errors.Is(err, daemon.ErrLockHeld) {
				disc, dErr := daemon.ReadDiscovery(paths.DiscoveryPath)
				return nil, &AlreadyRunningError{Discovery: disc, HasDiscovery: dErr == nil}
			}
			return nil, err
		}
		cleanups = append(cleanups, func() {
			if lk != nil {
				_ = lk.Release()
			}
		})
	}

	hub := events.NewHub(events.DefaultBufferSize)
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{
		VaultDir: paths.VaultDir, EventHub: hub, ReadOnly: cfg.ReadOnly,
		OnAnalyzed: func(c context.Context, cs *cas.Store, st *store.Store, sha string) {
			_, _ = phash.ComputeAndPersist(c, cs, st, sha)
		},
	})
	if err != nil {
		return nil, err
	}
	cleanups = append(cleanups, func() { _ = vaultSvc.Close() })

	idx := index.New()
	if err := idx.Hydrate(ctx, vaultSvc.Store()); err != nil {
		return nil, err
	}
	creds := agent.NewCredentials(paths.DataDir)
	mcpClients := mcpclient.NewManager(paths.DataDir, nil)
	pluginMgr := plugins.NewManager(paths.DataDir)
	capSvc := capture.NewService(vaultSvc)
	skillEng := skills.NewEngine(vaultSvc.Store(), idx, creds, nil)
	acpMgr := acp.NewManager(vaultSvc.Store(), idx, creds, hub, paths.DataDir, nil)
	if !cfg.ReadOnly {
		// Only the daemon that holds the lock may say that the turns found open are over.
		if err := acpMgr.Recover(ctx); err != nil {
			return nil, err
		}
	}
	transSvc := translate.NewService(vaultSvc.Store(), creds, acpMgr, hub, nil)
	autoEng := engine.New(engine.Config{
		Store: vaultSvc.Store(), Index: idx, Hub: hub, Skills: skillEng, ACP: acpMgr, Translate: transSvc, MCPCaller: mcpClients, DataDir: paths.DataDir,
	})
	deployEng := deploy.NewEngine(deploy.Config{
		Store: vaultSvc.Store(), Vault: vaultSvc, Creds: creds, Hub: hub, DataDir: paths.DataDir,
	})
	researchRunner := research.NewRunner(research.RunnerConfig{
		Store: vaultSvc.Store(), Vault: vaultSvc, Index: idx, ACP: acpMgr, Hub: hub,
	})
	researchSched := research.NewScheduler(vaultSvc.Store(), researchRunner, cfg.ResearchTickInterval)
	linkRunner := research.NewLinkRunner(research.LinkRunnerConfig{
		Vault: vaultSvc, Capture: capSvc, Index: idx, ACP: acpMgr, MCP: mcpClients, Hub: hub,
	})
	cleanups = append(cleanups, linkRunner.Close)
	if !cfg.ReadOnly {
		if err := linkRunner.Recover(ctx); err != nil {
			return nil, err
		}
	}
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: ver, ReadOnly: cfg.ReadOnly, Vault: vaultSvc, Events: hub})

	var (
		ln       net.Listener
		ctrlLn   *daemon.ControlListener
		endpoint string
	)
	if cfg.UseUDS {
		if ctrlLn, err = daemon.ListenControlPlane(paths); err != nil {
			return nil, err
		}
		ln, endpoint = ctrlLn.Listener, ctrlLn.Endpoint
		cleanups = append(cleanups, func() { _ = ctrlLn.Close() })
	} else {
		addr := strings.TrimSpace(cfg.Addr)
		if addr == "" {
			addr = DefaultListenAddr
		}
		if err := validateLoopbackAddr(addr); cfg.RuntimeMode != "headless" && err != nil {
			return nil, err
		}
		if ln, err = net.Listen("tcp", addr); err != nil {
			return nil, err
		}
		endpoint = "http://" + ln.Addr().String()
		cleanups = append(cleanups, func() { _ = ln.Close() })
	}

	requireToken := !cfg.NoAuth && (!cfg.UseUDS || (ctrlLn != nil && ctrlLn.RequiresToken))
	apiToken := strings.TrimSpace(cfg.APIToken)
	if requireToken && apiToken == "" {
		if envTok := strings.TrimSpace(os.Getenv("WEFT_API_TOKEN")); len(envTok) >= 32 {
			apiToken = envTok
		}
	}
	if requireToken && apiToken == "" {
		if tok, err := loadOrCreatePersistentToken(paths.DataDir); err == nil {
			apiToken = tok
		}
	}
	if requireToken && apiToken == "" {
		if apiToken, err = httpapi.GenerateRandomToken(); err != nil {
			return nil, err
		}
	}
	var authMgr *httpapi.AuthManager
	var loginURL string
	if requireToken {
		authMgr = httpapi.NewAuthManager(apiToken)
		if cfg.DevReusableToken {
			authMgr.RegisterReusableToken(apiToken, 30*24*time.Hour)
		}
		if !cfg.UseUDS && cfg.EnableUI {
			if cfg.DevReusableToken {
				loginURL = endpoint + "/auth/login?token=" + url.QueryEscape(apiToken)
			} else if tok, err := authMgr.IssueOneTimeToken(); err == nil {
				loginURL = endpoint + "/auth/login?token=" + url.QueryEscape(tok)
			}
		}
	}

	extraOrigins := append([]string(nil), cfg.AllowedOrigins...)
	if !cfg.UseUDS {
		extraOrigins = append(extraOrigins, endpoint)
	}
	if pub := strings.TrimRight(strings.TrimSpace(cfg.PublicURL), "/"); pub != "" {
		extraOrigins = append(extraOrigins, pub)
	}
	if cfg.DevUIURL != "" {
		extraOrigins = append(extraOrigins, cfg.DevUIURL)
	}
	mediaSrv, err := httpapi.NewMediaServer(vaultSvc, httpapi.MediaServerOptions{
		AllowedOrigin: httpapi.DefaultMediaAllowedOrigin, ExtraAllowedOrigins: extraOrigins,
	})
	if err == nil {
		_ = mediaSrv.Start()
		cleanups = append(cleanups, func() { _ = mediaSrv.Close() })
	}

	var uiHandler http.Handler
	if cfg.EnableUI {
		if strings.TrimSpace(cfg.DevUIURL) != "" {
			if uiHandler, err = webui.NewDevProxyHandler(cfg.DevUIURL); err != nil {
				return nil, err
			}
		} else {
			uiHandler = webui.NewHandler()
		}
	}

	baseCtx, baseCancel := context.WithCancel(context.Background())
	rt := &Runtime{
		version: ver, paths: paths, vaultSvc: vaultSvc, index: idx, autoEng: autoEng, pluginMgr: pluginMgr, mcpClients: mcpClients, researchSched: researchSched, mediaServer: mediaSrv, ctrlListener: ctrlLn,
		endpoint: endpoint, loginURL: loginURL, apiToken: apiToken,
		shutdownTimeout: cfg.ShutdownTimeout, baseCancel: baseCancel,
		drainCh: make(chan struct{}), serveErrCh: make(chan error, 1),
	}
	if rt.shutdownTimeout <= 0 {
		rt.shutdownTimeout = DefaultShutdownTimeout
	}
	if cfg.IdleTimeout > 0 {
		rt.idleMonitor = daemon.NewIdleMonitor(daemon.IdleMonitorOptions{
			Timeout: cfg.IdleTimeout, OnIdle: rt.triggerDrain,
			ActiveJobsFunc: func() int { return acpMgr.ActiveTurns() + linkRunner.Active() },
		})
	}
	if !cfg.ReadOnly {
		_ = autoEng.Start(baseCtx)
		cleanups = append(cleanups, func() { autoEng.Stop() })
		if !cfg.DisableResearchScheduler {
			researchSched.Start(baseCtx)
			cleanups = append(cleanups, func() { researchSched.Stop() })
		}
		// The daily look at the trash: it looks once some minutes after the start and then once a day, and only
		// clears what the person has asked to be cleared on its own.
		autoClear := ingest.NewAutoClear(vaultSvc, ingest.AutoClearOptions{}, nil, nil, nil)
		autoClear.Start(baseCtx)
		cleanups = append(cleanups, func() { autoClear.Stop() })
	}

	publicURL := strings.TrimRight(cfg.PublicURL, "/")
	if publicURL == "" && !cfg.UseUDS {
		publicURL = endpoint
	}
	listenAddr := ""
	if !cfg.UseUDS {
		listenAddr = ln.Addr().String()
	}
	watchSvc := watch.NewService(paths.DataDir, vaultSvc, idx, hub, watch.Options{
		PollInterval: cfg.WatchFolderInterval,
	})
	rt.api = httpapi.NewServer(core, httpapi.Options{
		DataDir: paths.DataDir, AllowedOrigins: extraOrigins, Auth: authMgr, RequireToken: requireToken,
		EventHub: hub, UIHandler: uiHandler, VaultService: vaultSvc, Index: idx, Capture: capSvc, Skills: skillEng,
		ACP: acpMgr, RemoteACP: acpMgr.RemoteHub(), Research: researchRunner, LinkResearch: linkRunner, Translate: transSvc, Engine: autoEng, Deploy: deployEng,
		Plugins: pluginMgr, MCPClients: mcpClients,
		Credentials: creds, MediaServer: mediaSrv, Watcher: watchSvc,
		Drain: func(ctx context.Context) (apitypes.DrainResponse, error) {
			busy := acpMgr.ActiveTurns() + linkRunner.Active()
			if busy > 0 && daemon.DrainOnlyIfIdle(ctx) {
				return apitypes.DrainResponse{ActiveJobs: busy}, nil // an upgrade waits; a person's stop does not
			}
			rt.triggerDrain()
			return apitypes.DrainResponse{Draining: true, ActiveJobs: busy}, nil
		},
		OnSSEStream: func() func() {
			if rt.idleMonitor != nil {
				return rt.idleMonitor.BeginSSE()
			}
			return nil
		},
	}, httpapi.RuntimeOptions{Mode: cfg.RuntimeMode, Version: ver, ListenAddr: listenAddr, PublicURL: publicURL})
	if !cfg.ReadOnly {
		if err := rt.api.StartDiscovery(baseCtx); err != nil {
			baseCancel()
			return nil, err
		}
	}
	cleanups = append(cleanups, rt.api.Close)
	streams, endStreams := context.WithCancel(context.Background())
	rt.endStreams = endStreams
	handler := daemon.MarkDrainIfIdle(endableStreams(streams, rt.api))
	if rt.idleMonitor != nil {
		handler = rt.idleMonitor.WrapHTTP(handler)
	}
	rt.httpServer = httpapi.NewHTTPServer(ln.Addr().String(), handler)

	if lk != nil {
		startedAt := time.Now().UTC()
		leader, err := daemon.PublishLeader(lk, paths, daemon.Discovery{
			Version: ver, API: apitypes.APIVersion, PID: os.Getpid(), Endpoint: endpoint, StartedAt: startedAt,
		}, apiToken)
		lk = nil // owned or released by PublishLeader
		if err != nil {
			baseCancel()
			return nil, err
		}
		rt.leader = leader
		_ = enrichDiscoveryFileV3(paths.DiscoveryPath, leader.Discovery(), requireToken)
	}
	if out := strings.TrimSpace(cfg.TokenOutPath); out != "" {
		_ = os.MkdirAll(filepath.Dir(out), 0o700)
		_ = os.WriteFile(out, []byte(apiToken+"\n"), 0o600)
	}
	if !cfg.ReadOnly && len(cfg.WatchDirs) > 0 {
		if wf, wErr := phash.NewWatchFolder(vaultSvc, phash.WatchConfig{AllowedDirs: cfg.WatchDirs, PollInterval: cfg.WatchFolderInterval, ComputePHash: true}); wErr == nil {
			rt.watchFolderDone = make(chan struct{})
			go func() { defer close(rt.watchFolderDone); _ = wf.Run(baseCtx) }()
		}
	}
	if !cfg.ReadOnly && watchSvc != nil {
		rt.watchSvcDone = make(chan struct{})
		go func() { defer close(rt.watchSvcDone); _ = watchSvc.Run(baseCtx) }()
	}
	go func() {
		if err := rt.httpServer.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			rt.serveErrCh <- err
		}
		close(rt.serveErrCh)
	}()
	return rt, nil
}

// endableStreams lets a stopping daemon end the event streams, which would otherwise keep it alive for as long
// as Studio is open.
func endableStreams(streams context.Context, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/events" {
			ctx, cancel := context.WithCancel(r.Context())
			defer cancel()
			defer context.AfterFunc(streams, cancel)()
			r = r.WithContext(ctx)
		}
		next.ServeHTTP(w, r)
	})
}

func (r *Runtime) Endpoint() string         { return r.endpoint }
func (r *Runtime) LoginURL() string         { return r.loginURL }
func (r *Runtime) APIToken() string         { return r.apiToken }
func (r *Runtime) Vault() *ingest.Service   { return r.vaultSvc }
func (r *Runtime) Index() *index.Engine     { return r.index }
func (r *Runtime) DrainCh() <-chan struct{} { return r.drainCh }
func (r *Runtime) ServeErr() <-chan error   { return r.serveErrCh }
func (r *Runtime) triggerDrain()            { r.draining.Store(true); r.drainOnce.Do(func() { close(r.drainCh) }) }

func (r *Runtime) Wait(ctx context.Context) error {
	var serveErr error
	select {
	case <-ctx.Done():
	case <-r.drainCh:
	case err, ok := <-r.serveErrCh:
		if ok {
			serveErr = err
		}
	}
	_ = r.Shutdown(context.Background())
	return serveErr
}

func (r *Runtime) Shutdown(ctx context.Context) error {
	r.shutdownOnce.Do(func() {
		r.baseCancel()
		if r.idleMonitor != nil {
			r.idleMonitor.Stop()
		}
		if ctx == nil {
			var cancel context.CancelFunc
			ctx, cancel = context.WithTimeout(context.Background(), r.shutdownTimeout)
			defer cancel()
		}
		closed := make(chan struct{})
		go func() {
			defer close(closed)
			if r.httpServer != nil {
				_ = r.httpServer.Shutdown(ctx) // no new requests from here on; those under way finish
			}
		}()
		r.endStreams() // an event stream stays open for as long as somebody watches
		if r.api != nil {
			r.api.Close() // turns and research end, and write down that they were cut off
		}
		<-closed
		if r.mediaServer != nil {
			_ = r.mediaServer.Close()
		}
		if r.autoEng != nil {
			r.autoEng.Stop()
		}
		if r.researchSched != nil {
			r.researchSched.Stop()
		}
		if r.watchFolderDone != nil {
			<-r.watchFolderDone
		}
		if r.watchSvcDone != nil {
			<-r.watchSvcDone
		}
		if r.ctrlListener != nil {
			_ = r.ctrlListener.Close()
		}
		if r.vaultSvc != nil {
			_ = r.vaultSvc.Close()
		}
		if r.leader != nil {
			_ = r.leader.Close()
		}
	})
	return nil
}

func ConnectLeader(ctx context.Context, dataDir string) (*client.Client, daemon.Discovery, bool) {
	paths, err := ResolvePaths(dataDir)
	if err != nil {
		return nil, daemon.Discovery{}, false
	}
	disc, err := daemon.ReadDiscovery(paths.DiscoveryPath)
	if err != nil {
		return nil, daemon.Discovery{}, false
	}
	tok := ""
	if disc.TokenPath != "" {
		tok, _ = daemon.ReadTokenFile(disc.TokenPath)
	}
	cli, err := client.New(client.Options{Endpoint: disc.Endpoint, Token: tok, Timeout: 10 * time.Second})
	if err != nil {
		return nil, daemon.Discovery{}, false
	}
	pCtx, cancel := context.WithTimeout(ctx, 400*time.Millisecond)
	defer cancel()
	if _, err := cli.Health(pCtx); err != nil {
		cli.CloseIdleConnections()
		return nil, daemon.Discovery{}, false
	}
	return cli, disc, true
}

func NewLocalMCPServer(b *LocalBundle, allowWrite bool, allowIngestDirs []string) (*mcpserver.Server, error) {
	return NewLocalMCPServerWithToolset(b, allowWrite, allowIngestDirs, "")
}

func NewLocalMCPServerWithToolset(b *LocalBundle, allowWrite bool, allowIngestDirs []string, toolset string) (*mcpserver.Server, error) {
	return httpapi.NewMCPServerWithDeps(httpapi.MCPServiceDeps{
		VaultSvc:        b.Vault,
		Index:           b.Index,
		Capture:         b.Capture,
		Skills:          b.Skills,
		AllowWrite:      allowWrite,
		AllowIngestDirs: allowIngestDirs,
		DataDir:         b.Vault.CAS().Root(), // the vault, where the pictures are
		Toolset:         toolset,
		Telemetry: func(ctx context.Context, name, status string, elapsed time.Duration) {
			_ = b.Vault.Store().RecordTelemetry(ctx, domain.TelemetryEvent{Kind: "mcp_call", Name: name, Status: status, DurationMS: elapsed.Milliseconds()})
		},
	})
}

func Doctor(ctx context.Context, dataDir string) DoctorReport {
	report := DoctorReport{OK: true, WeftVersion: Version, RuntimeMode: "embedded"}
	paths, err := ResolvePaths(dataDir)
	if err != nil {
		report.OK = false
		return report
	}
	if cli, disc, ok := ConnectLeader(ctx, dataDir); ok {
		defer cli.CloseIdleConnections()
		if h, err := cli.Health(ctx); err == nil {
			report.Daemon = DoctorDaemonStatus{
				Running: true, Version: h.Version, API: h.API, Role: h.Role, Mode: h.Mode,
				IndexedAssets: h.IndexedAssets, Endpoint: SafeEndpointLabel(disc.Endpoint),
			}
			report.IndexedAssets = h.IndexedAssets
		}
	}
	if st, err := store.OpenReadOnly(ctx, paths.DBPath); err == nil {
		if ver, err := migrate.Version(ctx, st.DB()); err == nil {
			report.SchemaVersion = ver
			if ver >= 9 {
				_ = st.DB().QueryRowContext(ctx, "SELECT (SELECT count(*) FROM sync_devices WHERE id<>'local' AND state<>'revoked'),(SELECT count(*) FROM sync_conflicts WHERE status='open')").Scan(&report.SyncPeers, &report.OpenConflicts)
			}
			if ver >= 11 {
				_ = st.DB().QueryRowContext(ctx, "SELECT (SELECT count(*) FROM audio_tracks),(SELECT count(*) FROM assets WHERE deleted_at IS NOT NULL)").Scan(&report.AudioTracks, &report.TrashCount)
			}
		}
		_ = st.Close()
	}
	return report
}

func validateLoopbackAddr(addr string) error {
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		return domain.NewError(domain.ErrInvalidArgument, "listen address must be host:port")
	}
	switch strings.ToLower(strings.TrimSpace(host)) {
	case "127.0.0.1", "localhost", "::1":
		return nil
	default:
		return domain.NewError(domain.ErrForbiddenOrigin, "weft only binds to loopback addresses (127.0.0.1, localhost, [::1])")
	}
}

func SafeEndpointLabel(ep string) string {
	if strings.HasPrefix(ep, "unix://") || strings.HasPrefix(ep, "/") {
		return "unix://weftd.sock"
	}
	return ep
}

// loadOrCreatePersistentToken keeps a stable, owner-only (0600) local machine token under
// ${WEFT_DATA}/local_auth_token so restarting weft never invalidates browser sessions or requires
// re-pasting a brand-new token every launch.
func loadOrCreatePersistentToken(dataDir string) (string, error) {
	if strings.TrimSpace(dataDir) == "" {
		return "", domain.NewError(domain.ErrInvalidArgument, "data dir is empty")
	}
	tokPath := filepath.Join(dataDir, "local_auth_token")
	if info, err := os.Lstat(tokPath); err == nil && info.Mode().IsRegular() {
		if raw, rErr := os.ReadFile(tokPath); rErr == nil {
			if existing := strings.TrimSpace(string(raw)); len(existing) >= 32 && !strings.ContainsAny(existing, "\r\n\t ") {
				return existing, nil
			}
		}
	}
	tok, err := httpapi.GenerateRandomToken()
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(dataDir, 0o700); err != nil {
		return "", err
	}
	tmp := tokPath + ".tmp"
	if err := os.WriteFile(tmp, []byte(tok+"\n"), 0o600); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, tokPath); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	return tok, nil
}

// enrichDiscoveryFileV3 augments weftd.json with yeisme-loopback-discovery/v1 metadata
// while preserving all legacy daemon.Discovery fields for backwards compatibility.
func enrichDiscoveryFileV3(discoveryPath string, d daemon.Discovery, authRequired bool) error {
	if strings.TrimSpace(discoveryPath) == "" {
		return nil
	}
	baseURL := strings.TrimRight(strings.TrimSpace(d.Endpoint), "/")
	payload := map[string]any{
		"schema":             domain.SchemaLoopbackDiscoveryV1,
		"product_id":         "weft-inspiration-vault",
		"app":                "weft-inspiration-vault",
		"handoff_protocol":   domain.SchemaHandoffV1,
		"mcp_apps_supported": true,
		"pid":                d.PID,
		"version":            d.Version,
		"api":                d.API,
		"endpoint":           d.Endpoint,
		"base_url":           baseURL,
		"mcp_endpoint":       baseURL + "/api/v1/mcp",
		"health_url":         baseURL + "/api/v1/health",
		"auth_required":      authRequired,
		"capabilities": []string{
			domain.SchemaDesignTokenV1,
			domain.SchemaMCPAppV1,
			domain.SchemaDesignLintV1,
			domain.SchemaHandoffV1,
			domain.SchemaApprovalV1,
			domain.SchemaPluginInteropV1,
		},
		"started_at": d.StartedAt.UTC().Format(time.RFC3339),
	}
	if strings.TrimSpace(d.TokenPath) != "" {
		payload["token_path"] = d.TokenPath
	}
	raw, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		return err
	}
	tmp := discoveryPath + ".v3.tmp"
	if err := os.WriteFile(tmp, append(raw, '\n'), 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, discoveryPath); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}
