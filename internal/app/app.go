// Package app is Weft's single composition root wiring kernel.CoreService,
// httpapi, webui, daemon leader election, and typed client discovery.
package app

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime/debug"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/internal/daemon"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/evidence"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/internal/recipe"
	"github.com/yeisme/weft/internal/registry"
	"github.com/yeisme/weft/internal/repo"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/phash"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/internal/webui"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	// DefaultListenAddr binds an ephemeral loopback TCP port by default for browser/TCP mode.
	DefaultListenAddr = "127.0.0.1:0"
	// DefaultShutdownTimeout bounds graceful HTTP/job drain during shutdown.
	DefaultShutdownTimeout = 5 * time.Second
	// DefaultBlobGCRetention is the 30-day grace period before sweeping unreferenced blobs.
	DefaultBlobGCRetention = store.DefaultBlobGCRetention
	// EnvEndpoint optionally overrides weftd.json discovery for CLI clients.
	EnvEndpoint = "WEFT_ENDPOINT"
	// EnvWatchDirs optionally configures allowlisted directories for the Vault
	// WatchFolder ingester (comma-separated, strictly off by default).
	EnvWatchDirs = "WEFT_WATCH_DIRS"
)

// Version is the build version reported by weft health and weft doctor.
// It may be overridden via -ldflags "-X github.com/yeisme/weft/internal/app.Version=...".
var Version = "0.2.0"

var allowRootAliasRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`)

// AlreadyRunningError is returned when another live Weft leader already holds
// weftd.lock for the same WEFT_DATA directory.
type AlreadyRunningError struct {
	Discovery    daemon.Discovery
	HasDiscovery bool
}

func (e *AlreadyRunningError) Error() string {
	if e != nil && e.HasDiscovery {
		return fmt.Sprintf("weft leader is already running (pid=%d, endpoint=%s)", e.Discovery.PID, safeEndpointLabel(e.Discovery.Endpoint))
	}
	return daemon.ErrLockHeld.Error()
}

func (e *AlreadyRunningError) Unwrap() error {
	return daemon.ErrLockHeld
}

// ServerConfig configures a Weft HTTP/UDS control-plane runtime (weft up or weft serve).
type ServerConfig struct {
	Version             string
	Addr                string
	UseUDS              bool
	DataDir             string
	ReadOnly            bool
	EnableUI            bool
	DevReusableToken    bool
	DevUIURL            string
	AllowedOrigins      []string
	AllowedRoots        map[string]string
	WatchDirs           []string
	WatchFolderInterval time.Duration
	APIToken            string
	TokenOutPath        string
	WatchInterval       time.Duration
	DisableWatch        bool
	IdleTimeout         time.Duration
	ShutdownTimeout     time.Duration
	RegistryOpts        registry.LookupOptions
}

// LocalConfig configures a direct in-process CoreService (for CLI read-only or
// trusted local registration commands).
type LocalConfig struct {
	Version      string
	DataDir      string
	ReadOnly     bool
	AllowedRoots map[string]string
	RegistryOpts registry.LookupOptions
}

// DoctorDaemonStatus reports sanitized live daemon state for weft doctor.
type DoctorDaemonStatus struct {
	Running    bool   `json:"running"`
	Version    string `json:"version,omitempty"`
	API        int    `json:"api,omitempty"`
	Role       string `json:"role,omitempty"`
	Mode       string `json:"mode,omitempty"`
	ActiveJobs int    `json:"active_jobs"`
	Endpoint   string `json:"endpoint,omitempty"`
}

// DoctorReport is the strictly path-free JSON/text diagnostic report for weft doctor.
type DoctorReport struct {
	OK           bool                       `json:"ok"`
	WeftVersion  string                     `json:"weft_version"`
	Promptrepo   string                     `json:"promptrepo_version"`
	Dependencies []httpapi.DependencyStatus `json:"dependencies"`
	Daemon       DoctorDaemonStatus         `json:"daemon"`
}

// Runtime represents a running Weft leader (kernel + vault + evidence + recipes +
// optional watch folder + media server + httpapi + optional webui + idle monitor +
// flock/weftd.json discovery).
type Runtime struct {
	version         string
	paths           platform.Paths
	svc             *kernel.CoreService
	vaultSvc        *ingest.Service
	evidenceStore   *evidence.Store
	recipeSvc       *recipe.Service
	watchFolder     *phash.WatchFolder
	watchFolderDone chan struct{}
	mediaServer     *httpapi.MediaServer
	apiServer       *httpapi.Server
	httpServer      *http.Server
	listener        net.Listener
	ctrlListener    *daemon.ControlListener
	leader          *daemon.Leader
	idleMonitor     *daemon.IdleMonitor
	useUDS          bool
	endpoint        string
	loginURL        string
	apiToken        string
	shutdownTimeout time.Duration
	lookupOpts      registry.LookupOptions

	baseCtx    context.Context
	baseCancel context.CancelFunc

	newConnsMu sync.Mutex
	newConns   map[net.Conn]struct{}

	draining     atomic.Bool
	drainOnce    sync.Once
	drainCh      chan struct{}
	serveErrCh   chan error
	shutdownOnce sync.Once
	shutdownErr  error
}

// ParseAllowedRoots combines WEFT_ALLOWED_ROOTS env entries and explicit CLI
// --allow-root entries (CLI overrides env on alias collision). Each entry must
// be "alias=/abs/path" or an absolute/clean directory path (deriving alias from
// its base name). Empty inputs return an empty map so POST /api/v1/repos never
// allows arbitrary host paths by default.
func ParseAllowedRoots(envRaw string, cliEntries []string) (map[string]string, error) {
	out := make(map[string]string)

	for _, raw := range strings.Split(envRaw, ",") {
		entry := strings.TrimSpace(raw)
		if entry == "" {
			continue
		}
		alias, dir, err := parseOneAllowedRoot(entry)
		if err != nil {
			return nil, fmt.Errorf("invalid %s entry %q: %w", repo.EnvAllowedRoots, entry, err)
		}
		out[alias] = dir
	}

	for _, raw := range cliEntries {
		for _, part := range strings.Split(raw, ",") {
			entry := strings.TrimSpace(part)
			if entry == "" {
				continue
			}
			alias, dir, err := parseOneAllowedRoot(entry)
			if err != nil {
				return nil, fmt.Errorf("invalid --allow-root entry %q: %w", entry, err)
			}
			out[alias] = dir
		}
	}

	return out, nil
}

func parseOneAllowedRoot(entry string) (string, string, error) {
	var alias, rawDir string
	if eq := strings.IndexByte(entry, '='); eq >= 0 {
		alias = strings.TrimSpace(entry[:eq])
		rawDir = strings.TrimSpace(entry[eq+1:])
		if alias == "" || rawDir == "" {
			return "", "", fmt.Errorf("expected alias=/path/to/dir")
		}
	} else {
		rawDir = strings.TrimSpace(entry)
		if rawDir == "" {
			return "", "", fmt.Errorf("path must not be empty")
		}
	}

	absDir, err := filepath.Abs(rawDir)
	if err != nil {
		return "", "", fmt.Errorf("resolve directory path: %w", err)
	}
	cleaned := filepath.Clean(absDir)
	if cleaned == filepath.Dir(cleaned) {
		return "", "", fmt.Errorf("filesystem root cannot be allowlisted")
	}

	if alias == "" {
		alias = sanitizeAlias(filepath.Base(cleaned))
	}
	if !allowRootAliasRe.MatchString(alias) {
		return "", "", fmt.Errorf("alias %q must match [A-Za-z0-9][A-Za-z0-9._-]{0,63}", alias)
	}
	return alias, cleaned, nil
}

func sanitizeAlias(base string) string {
	var b strings.Builder
	for _, r := range base {
		switch {
		case (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '.' || r == '_' || r == '-':
			b.WriteRune(r)
		default:
			b.WriteByte('-')
		}
	}
	s := strings.TrimLeft(b.String(), "._-")
	if len(s) > 64 {
		s = s[:64]
	}
	return s
}

// ParseWatchDirs combines WEFT_WATCH_DIRS env entries and explicit CLI
// --watch-dir entries into a deduplicated slice of raw directory paths.
// Returns nil when neither is set so WatchFolder remains strictly off by default.
func ParseWatchDirs(envRaw string, cliEntries []string) []string {
	var out []string
	seen := make(map[string]struct{})
	add := func(raw string) {
		for _, part := range strings.Split(raw, ",") {
			trimmed := strings.TrimSpace(part)
			if trimmed == "" {
				continue
			}
			if _, dup := seen[trimmed]; dup {
				continue
			}
			seen[trimmed] = struct{}{}
			out = append(out, trimmed)
		}
	}
	if envRaw != "" {
		add(envRaw)
	}
	for _, entry := range cliEntries {
		add(entry)
	}
	return out
}

// SolutionDigestLookup is the minimal read subset needed to resolve live
// template digests for promptrepo:// references (satisfied by both
// *repo.Reader and *kernel.CoreService).
type SolutionDigestLookup interface {
	GetSolution(ctx context.Context, key domain.SolutionKey) (domain.Solution, error)
	ReadFile(ctx context.Context, key domain.SolutionKey, relPath string) (domain.FileContent, error)
}

// ParseVersionedSolutionRef parses a versioned promptrepo://<repo>/<pkg>/<id>@<ver>[?role=...&locale=...]
// reference into its SolutionKey, version, and optional query role/locale hints.
func ParseVersionedSolutionRef(ref string) (key domain.SolutionKey, version, queryRole, queryLocale string, ok bool) {
	s := strings.TrimSpace(ref)
	if !strings.HasPrefix(s, "promptrepo://") {
		return domain.SolutionKey{}, "", "", "", false
	}
	rest := strings.TrimPrefix(s, "promptrepo://")
	if qIdx := strings.IndexByte(rest, '?'); qIdx >= 0 {
		if vals, err := url.ParseQuery(rest[qIdx+1:]); err == nil {
			queryRole = strings.TrimSpace(vals.Get("role"))
			queryLocale = strings.TrimSpace(vals.Get("locale"))
		}
		rest = rest[:qIdx]
	}
	at := strings.LastIndexByte(rest, '@')
	if at <= 0 || at == len(rest)-1 {
		return domain.SolutionKey{}, "", "", "", false
	}
	pathPart := strings.Trim(rest[:at], "/")
	version = strings.TrimSpace(rest[at+1:])
	if version == "" {
		return domain.SolutionKey{}, "", "", "", false
	}
	parts := strings.Split(pathPart, "/")
	if len(parts) != 3 || parts[0] == "" || parts[1] == "" || parts[2] == "" {
		return domain.SolutionKey{}, "", "", "", false
	}
	return domain.SolutionKey{
		Repo:    parts[0],
		Package: parts[1],
		ID:      parts[2],
	}, version, queryRole, queryLocale, true
}

// NewSolutionDigestResolver builds an evidence.DigestResolver backed by a live
// SolutionDigestLookup (*repo.Reader or *kernel.CoreService). When a referenced
// repository or solution is not registered locally, it returns ("", nil) so
// external refs skip local drift comparison cleanly.
func NewSolutionDigestResolver(lookup SolutionDigestLookup) evidence.DigestResolver {
	if lookup == nil {
		return nil
	}
	return evidence.DigestResolverFunc(func(ctx context.Context, solutionRef, role, locale string) (string, error) {
		key, _, qRole, qLocale, ok := ParseVersionedSolutionRef(solutionRef)
		if !ok {
			return "", nil
		}
		targetRole := strings.TrimSpace(role)
		if targetRole == "" {
			targetRole = qRole
		}
		if targetRole == "" {
			targetRole = "main"
		}
		targetLocale := strings.TrimSpace(locale)
		if targetLocale == "" {
			targetLocale = qLocale
		}
		if targetLocale == "" {
			targetLocale = "en"
		}

		sol, err := lookup.GetSolution(ctx, key)
		if err != nil {
			return "", nil
		}
		for _, r := range sol.Roles {
			if r.Name != targetRole {
				continue
			}
			for _, tmpl := range r.Templates {
				if tmpl.Locale != targetLocale {
					continue
				}
				if tmpl.RelPath != "" {
					if fc, rErr := lookup.ReadFile(ctx, sol.Key, tmpl.RelPath); rErr == nil && strings.TrimSpace(fc.SHA256) != "" {
						return strings.TrimSpace(fc.SHA256), nil
					}
				}
				if strings.TrimSpace(tmpl.TemplateDigest) != "" {
					return strings.TrimSpace(tmpl.TemplateDigest), nil
				}
			}
			if r.Contract != nil && r.Contract.Locale == targetLocale && strings.TrimSpace(r.Contract.TemplateDigest) != "" {
				return strings.TrimSpace(r.Contract.TemplateDigest), nil
			}
		}
		return "", nil
	})
}

func computeAndPersistBlobPHash(ctx context.Context, casStore *cas.Store, sqlStore *store.Store, sha256Hex string) {
	if casStore == nil || sqlStore == nil || sqlStore.ReadOnly() || ctx.Err() != nil {
		return
	}
	_, _ = phash.ComputeAndPersist(ctx, casStore, sqlStore, sha256Hex)
}

// ValidateLoopbackAddr verifies addr targets a local loopback interface
// (127.0.0.1, localhost, or ::1) with a valid port (0..65535).
func ValidateLoopbackAddr(addr string) error {
	addr = strings.TrimSpace(addr)
	if addr == "" {
		return fmt.Errorf("listen address is required")
	}
	host, portStr, err := net.SplitHostPort(addr)
	if err != nil {
		return fmt.Errorf("invalid listen address %q: %w", addr, err)
	}
	switch strings.ToLower(strings.TrimSpace(host)) {
	case "127.0.0.1", "localhost", "::1":
	default:
		return fmt.Errorf("listen address %q must bind loopback only (127.0.0.1, localhost, or ::1)", addr)
	}
	port, err := strconv.Atoi(portStr)
	if err != nil || port < 0 || port > 65535 {
		return fmt.Errorf("invalid port in listen address %q", addr)
	}
	return nil
}

// StartServer wires the full Weft M2 control plane (kernel + Asset Vault +
// Scoped HMAC MediaServer + UDS/loopback HTTP + IdleMonitor + optional WebUI),
// acquires the single-writer leader lock, publishes weftd.json atomically, and
// begins serving.
func StartServer(ctx context.Context, cfg ServerConfig) (*Runtime, error) {
	version := strings.TrimSpace(cfg.Version)
	if version == "" {
		version = Version
	}

	useUDS := cfg.UseUDS
	addr := strings.TrimSpace(cfg.Addr)
	if useUDS && cfg.EnableUI {
		return nil, fmt.Errorf("UI mode requires a loopback HTTP listen address and cannot use --uds")
	}
	if useUDS && addr != "" {
		return nil, fmt.Errorf("cannot combine --uds with an explicit --addr")
	}
	if !useUDS {
		if addr == "" {
			addr = DefaultListenAddr
		}
		if err := ValidateLoopbackAddr(addr); err != nil {
			return nil, err
		}
	}

	paths, err := resolvePaths(cfg.DataDir)
	if err != nil {
		return nil, err
	}
	if err := platform.EnsureDirs(paths); err != nil {
		return nil, err
	}

	allowedOrigins := append([]string(nil), cfg.AllowedOrigins...)
	var uiHandler http.Handler
	if cfg.EnableUI {
		if devURL := strings.TrimSpace(cfg.DevUIURL); devURL != "" {
			proxy, err := webui.NewDevProxyHandler(devURL)
			if err != nil {
				return nil, fmt.Errorf("configure --dev-ui proxy: %w", err)
			}
			uiHandler = proxy
			if origin, ok := originFromURL(devURL); ok {
				allowedOrigins = append(allowedOrigins, origin)
			}
		} else {
			uiHandler = webui.NewHandler()
		}
	}

	// Acquire the exclusive single-writer leader lock BEFORE opening SQLite WAL
	// or binding weftd.sock so concurrent startups never race on DB/socket state.
	var leaderLock *daemon.Lock
	if !cfg.ReadOnly {
		lk, lockErr := daemon.AcquireLock(paths.LockPath)
		if lockErr != nil {
			if errors.Is(lockErr, daemon.ErrLockHeld) {
				return nil, alreadyRunningError(paths)
			}
			return nil, fmt.Errorf("acquire daemon leader lock: %w", lockErr)
		}
		leaderLock = lk
	}

	var (
		vaultSvc    *ingest.Service
		mediaSrv    *httpapi.MediaServer
		svc         *kernel.CoreService
		ctrlLn      *daemon.ControlListener
		ln          net.Listener
		leader      *daemon.Leader
		idleMonitor *daemon.IdleMonitor
		baseCancel  context.CancelFunc
	)
	cleanupOnErr := func() {
		if idleMonitor != nil {
			idleMonitor.Stop()
		}
		if baseCancel != nil {
			baseCancel()
		}
		if leader != nil {
			_ = leader.Close()
			leaderLock = nil
		}
		if ctrlLn != nil {
			_ = ctrlLn.Close()
		} else if ln != nil {
			_ = ln.Close()
		}
		if mediaSrv != nil {
			_ = mediaSrv.Close()
		}
		if svc != nil {
			_ = svc.Close()
		}
		if vaultSvc != nil {
			_ = vaultSvc.Close()
		}
		if leaderLock != nil {
			_ = leaderLock.Release()
		}
	}

	eventHub := events.NewHub(events.DefaultBufferSize)
	vaultSvc, err = ingest.NewService(ctx, ingest.Config{
		VaultDir:   paths.VaultDir,
		EventHub:   kernel.WrapEventHub(eventHub),
		ReadOnly:   cfg.ReadOnly,
		OnAnalyzed: computeAndPersistBlobPHash,
	})
	if err != nil {
		apiErr, isAPI := domain.AsAPIError(err)
		if !(cfg.ReadOnly && isAPI && apiErr.Code == domain.ErrNotFound) {
			cleanupOnErr()
			return nil, fmt.Errorf("initialize asset vault: %w", err)
		}
		vaultSvc = nil
	}

	if vaultSvc != nil {
		mediaSrv, err = httpapi.NewMediaServer(vaultSvc, httpapi.MediaServerOptions{
			AllowedOrigin:       httpapi.DefaultMediaAllowedOrigin,
			ExtraAllowedOrigins: allowedOrigins,
		})
		if err != nil {
			cleanupOnErr()
			return nil, fmt.Errorf("initialize media server: %w", err)
		}
		if err := mediaSrv.Start(); err != nil {
			cleanupOnErr()
			return nil, fmt.Errorf("start media server: %w", err)
		}
	}

	regAdapter := registry.NewAdapter(cfg.RegistryOpts)
	repoStore, err := repo.NewStore(repo.StoreConfig{
		DataDir:      paths.DataDir,
		AllowedRoots: cfg.AllowedRoots,
		Registry:     regAdapter,
	})
	if err != nil {
		cleanupOnErr()
		return nil, err
	}
	repoReader := repo.NewReader(repoStore, regAdapter)
	recipeSvc := recipe.NewService(repoStore)
	digestResolver := NewSolutionDigestResolver(repoReader)

	var evStore *evidence.Store
	if vaultSvc != nil {
		evStore, err = evidence.NewStore(vaultSvc.Store(), evidence.Options{
			DigestResolver: digestResolver,
		})
		if err != nil {
			cleanupOnErr()
			return nil, fmt.Errorf("initialize evidence store: %w", err)
		}
	}

	var watchFolder *phash.WatchFolder
	if len(cfg.WatchDirs) > 0 && vaultSvc != nil && !cfg.ReadOnly {
		watchFolder, err = phash.NewWatchFolder(vaultSvc, phash.WatchConfig{
			AllowedDirs:  cfg.WatchDirs,
			PollInterval: cfg.WatchFolderInterval,
			ComputePHash: true,
		})
		if err != nil {
			cleanupOnErr()
			return nil, fmt.Errorf("initialize watch folder: %w", err)
		}
	}

	role := "leader"
	mode := "rw"
	if cfg.ReadOnly {
		role = "readonly"
		mode = "ro"
	}

	svc, err = kernel.NewService(kernel.ServiceConfig{
		Version:       version,
		Role:          role,
		Mode:          mode,
		DataDir:       paths.DataDir,
		AllowedRoots:  cfg.AllowedRoots,
		RegistryOpts:  cfg.RegistryOpts,
		WatchInterval: cfg.WatchInterval,
		DisableWatch:  cfg.DisableWatch,
		Store:         repoStore,
		Registry:      regAdapter,
		Events:        eventHub,
		Vault:         vaultSvc,
		Evidence:      evStore,
		Recipes:       recipeSvc,
	})
	if err != nil {
		cleanupOnErr()
		return nil, err
	}

	// Bind control-plane listener (UDS in default daemon mode; loopback TCP for
	// browser UI or explicit --addr).
	var (
		endpoint     string
		httpAddr     string
		requireToken bool
	)
	if useUDS {
		ctrlLn, err = daemon.ListenControlPlane(paths)
		if err != nil {
			cleanupOnErr()
			if errors.Is(err, daemon.ErrSocketInUse) {
				return nil, alreadyRunningError(paths)
			}
			return nil, fmt.Errorf("listen control plane: %w", err)
		}
		ln = ctrlLn.Listener
		endpoint = ctrlLn.Endpoint
		requireToken = ctrlLn.RequiresToken || strings.TrimSpace(cfg.APIToken) != "" || strings.TrimSpace(cfg.TokenOutPath) != ""
	} else {
		ln, err = net.Listen("tcp", addr)
		if err != nil {
			cleanupOnErr()
			return nil, fmt.Errorf("listen %s: %w", addr, err)
		}
		httpAddr = ln.Addr().String()
		endpoint = "http://" + httpAddr
		requireToken = true
		if mediaSrv != nil {
			_ = mediaSrv.AddAllowedOrigin(endpoint)
			if host, port, splitErr := net.SplitHostPort(httpAddr); splitErr == nil {
				if host == "127.0.0.1" {
					_ = mediaSrv.AddAllowedOrigin("http://localhost:" + port)
				} else if host == "::1" {
					_ = mediaSrv.AddAllowedOrigin("http://[::1]:" + port)
				}
			}
		}
	}

	var (
		apiToken   string
		authMgr    *httpapi.AuthManager
		loginToken string
	)
	if requireToken {
		apiToken = strings.TrimSpace(cfg.APIToken)
		if apiToken == "" {
			apiToken, err = httpapi.GenerateRandomToken()
			if err != nil {
				cleanupOnErr()
				return nil, err
			}
		}
		authMgr = httpapi.NewAuthManager(apiToken)
		if cfg.EnableUI {
			loginToken, err = startupLoginToken(authMgr, cfg.DevReusableToken)
			if err != nil {
				cleanupOnErr()
				return nil, err
			}
		}
	}

	shutdownTimeout := cfg.ShutdownTimeout
	if shutdownTimeout <= 0 {
		shutdownTimeout = DefaultShutdownTimeout
	}

	idleMonitor = daemon.NewIdleMonitor(daemon.IdleMonitorOptions{
		Timeout:        cfg.IdleTimeout,
		ActiveJobsFunc: svc.ActiveJobs,
	})

	var baseCtx context.Context
	baseCtx, baseCancel = context.WithCancel(context.Background())
	rt := &Runtime{
		version:         version,
		paths:           paths,
		svc:             svc,
		vaultSvc:        vaultSvc,
		evidenceStore:   evStore,
		recipeSvc:       recipeSvc,
		watchFolder:     watchFolder,
		mediaServer:     mediaSrv,
		listener:        ln,
		ctrlListener:    ctrlLn,
		idleMonitor:     idleMonitor,
		useUDS:          useUDS,
		endpoint:        endpoint,
		apiToken:        apiToken,
		shutdownTimeout: shutdownTimeout,
		lookupOpts:      cfg.RegistryOpts,
		baseCtx:         baseCtx,
		baseCancel:      baseCancel,
		newConns:        make(map[net.Conn]struct{}),
		drainCh:         make(chan struct{}),
		serveErrCh:      make(chan error, 1),
	}
	if loginToken != "" {
		rt.loginURL = fmt.Sprintf("%s/auth/login?token=%s", rt.endpoint, loginToken)
	}

	// Ensure CoreService and Runtime implement optional httpapi capability interfaces at compile time.
	var (
		_ httpapi.RepoDeleter          = svc
		_ httpapi.SolutionDeleter      = svc
		_ httpapi.TrustedRepoRegistrar = svc
		_ httpapi.AdminDrainer         = rt
	)

	var vaultGCFn func(context.Context, time.Duration) ([]string, error)
	if vaultSvc != nil && !cfg.ReadOnly {
		vaultGCFn = vaultSvc.SweepUnreferencedBlobs
	}

	apiServer := httpapi.NewServer(svc, httpapi.Options{DigestResolver: digestResolver,
		DataDir:             paths.DataDir,
		AllowedOrigins:      allowedOrigins,
		RequireToken:        requireToken,
		Auth:                authMgr,
		EventHub:            svc.Events(),
		UIHandler:           uiHandler,
		DependencyChecker:   rt.CheckDependencies,
		DeleteRepo:          svc.DeleteRepo,
		DeleteSolution:      svc.DeleteSolution,
		Drain:               rt.Drain,
		RegisterTrustedRepo: svc.RegisterTrustedLocalRepo,
		VaultGC:             vaultGCFn,
		OnSSEStream:         idleMonitor.BeginSSE,
		MediaServer:         mediaSrv,
	})
	rt.apiServer = apiServer

	httpSrv := httpapi.NewHTTPServer(httpAddr, idleMonitor.WrapHTTP(apiServer))
	httpSrv.BaseContext = func(net.Listener) context.Context {
		return baseCtx
	}
	httpSrv.ConnState = func(c net.Conn, st http.ConnState) {
		rt.newConnsMu.Lock()
		if st == http.StateNew {
			rt.newConns[c] = struct{}{}
		} else {
			delete(rt.newConns, c)
		}
		rt.newConnsMu.Unlock()
	}
	httpSrv.RegisterOnShutdown(func() {
		// Unblock speculative/pre-connected 0-byte StateNew sockets immediately
		// (avoiding net/http's 5s StateNew wait per golang/go#22682) while
		// leaving active in-flight HTTP requests untouched to drain cleanly.
		rt.newConnsMu.Lock()
		conns := make([]net.Conn, 0, len(rt.newConns))
		for c := range rt.newConns {
			conns = append(conns, c)
		}
		rt.newConnsMu.Unlock()
		for _, c := range conns {
			_ = c.Close()
		}
	})
	rt.httpServer = httpSrv

	if tokenOut := strings.TrimSpace(cfg.TokenOutPath); tokenOut != "" && apiToken != "" {
		if err := daemon.WriteTokenFile(tokenOut, apiToken); err != nil {
			cleanupOnErr()
			return nil, fmt.Errorf("write --token-out: %w", err)
		}
	}

	if err := svc.Start(ctx); err != nil {
		cleanupOnErr()
		return nil, fmt.Errorf("start kernel service: %w", err)
	}

	go func() {
		if err := httpSrv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			rt.serveErrCh <- err
		}
		close(rt.serveErrCh)
	}()

	if leaderLock != nil {
		lk := leaderLock
		leaderLock = nil // ownership transfers to PublishLeader
		leader, err = daemon.PublishLeader(lk, paths, daemon.Discovery{
			PID:       os.Getpid(),
			Version:   version,
			API:       apitypes.APIVersion,
			Endpoint:  rt.endpoint,
			StartedAt: time.Now().UTC(),
		}, apiToken)
		if err != nil {
			_ = httpSrv.Close()
			cleanupOnErr()
			return nil, fmt.Errorf("publish daemon discovery: %w", err)
		}
		rt.leader = leader
	}

	if watchFolder != nil {
		done := make(chan struct{})
		rt.watchFolderDone = done
		go func() {
			defer close(done)
			_ = watchFolder.Run(baseCtx)
		}()
	}

	return rt, nil
}

// Endpoint returns the bound control-plane endpoint (unix://... or http://127.0.0.1:...).
func (r *Runtime) Endpoint() string { return r.endpoint }

// Addr returns the bound listener address string.
func (r *Runtime) Addr() string {
	if r.listener == nil {
		return ""
	}
	return r.listener.Addr().String()
}

func startupLoginToken(auth *httpapi.AuthManager, reusable bool) (string, error) {
	if !reusable {
		return auth.IssueOneTimeToken()
	}
	token, err := httpapi.GenerateRandomToken()
	if err != nil {
		return "", err
	}
	auth.RegisterReusableToken(token, 0)
	return token, nil
}

// LoginURL returns the startup browser login URL when UI mode is enabled.
func (r *Runtime) LoginURL() string { return r.loginURL }

// APIToken returns the active local API token for X-Weft-Token authentication.
func (r *Runtime) APIToken() string { return r.apiToken }

// Discovery returns the published weftd.json discovery metadata.
func (r *Runtime) Discovery() daemon.Discovery {
	if r.leader == nil {
		return daemon.Discovery{}
	}
	return r.leader.Discovery()
}

// Service returns the underlying *kernel.CoreService.
func (r *Runtime) Service() *kernel.CoreService { return r.svc }

// Vault returns the underlying *ingest.Service asset vault (may be nil in read-only mode if uninitialized).
func (r *Runtime) Vault() *ingest.Service { return r.vaultSvc }

// Evidence returns the underlying append-only *evidence.Store (may be nil in read-only mode if vault is uninitialized).
func (r *Runtime) Evidence() *evidence.Store { return r.evidenceStore }

// Recipes returns the underlying read-only *recipe.Service.
func (r *Runtime) Recipes() *recipe.Service { return r.recipeSvc }

// WatchFolder returns the optional allowlisted *phash.WatchFolder (nil unless explicitly configured).
func (r *Runtime) WatchFolder() *phash.WatchFolder { return r.watchFolder }

// MediaServer returns the underlying loopback *httpapi.MediaServer.
func (r *Runtime) MediaServer() *httpapi.MediaServer { return r.mediaServer }

// IdleMonitor returns the daemon's *daemon.IdleMonitor.
func (r *Runtime) IdleMonitor() *daemon.IdleMonitor { return r.idleMonitor }

// HTTPServer returns the configured *http.Server (ReadHeaderTimeout: 5s).
func (r *Runtime) HTTPServer() *http.Server { return r.httpServer }

// CheckDependencies returns strictly path-free toolchain availability metadata.
func (r *Runtime) CheckDependencies(ctx context.Context) []httpapi.DependencyStatus {
	return CheckDependencies(ctx, r.lookupOpts)
}

// Drain implements httpapi.AdminDrainer by checking active jobs and triggering
// an asynchronous graceful shutdown when idle so the HTTP drain response flushes cleanly.
func (r *Runtime) Drain(_ context.Context) (apitypes.DrainResponse, error) {
	active := 0
	if r.svc != nil {
		active = r.svc.ActiveJobs()
	}
	if active > 0 {
		return apitypes.DrainResponse{
			Draining:   false,
			ActiveJobs: active,
		}, nil
	}
	r.draining.Store(true)
	r.drainOnce.Do(func() {
		go func() {
			time.Sleep(25 * time.Millisecond)
			close(r.drainCh)
		}()
	})
	return apitypes.DrainResponse{
		Draining:   true,
		ActiveJobs: 0,
	}, nil
}

// Wait blocks until ctx is cancelled, POST /api/v1/admin/drain is invoked,
// the idle timeout expires, or the HTTP server encounters a fatal error, then
// performs a clean graceful shutdown draining jobs and releasing weftd.lock.
func (r *Runtime) Wait(ctx context.Context) error {
	var idleCh <-chan struct{}
	if r.idleMonitor != nil {
		idleCh = r.idleMonitor.IdleCh()
	}

	var serveErr error
	select {
	case <-ctx.Done():
	case <-r.drainCh:
	case <-idleCh:
	case err, ok := <-r.serveErrCh:
		if ok && err != nil {
			serveErr = err
		}
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), r.shutdownTimeout)
	defer cancel()
	shutdownErr := r.Shutdown(shutdownCtx)
	if serveErr != nil {
		return serveErr
	}
	return shutdownErr
}

// Shutdown gracefully drains active HTTP connections, media server, queued jobs,
// vault analysis workers, stops the watcher, removes discovery/socket/token files,
// and releases weftd.lock LAST. Safe to call multiple times.
func (r *Runtime) Shutdown(ctx context.Context) error {
	r.shutdownOnce.Do(func() {
		if ctx == nil {
			var cancel context.CancelFunc
			ctx, cancel = context.WithTimeout(context.Background(), r.shutdownTimeout)
			defer cancel()
		}

		var firstErr error
		recordErr := func(err error) {
			if err != nil && firstErr == nil {
				firstErr = err
			}
		}

		if r.idleMonitor != nil {
			r.idleMonitor.Stop()
		}

		// Cancel base request context so long-lived SSE streams and optional WatchFolder terminate cleanly.
		if r.baseCancel != nil {
			r.baseCancel()
		}
		if r.watchFolderDone != nil {
			select {
			case <-r.watchFolderDone:
			case <-ctx.Done():
			}
		}
		if r.httpServer != nil {
			err := r.httpServer.Shutdown(ctx)
			if errors.Is(err, context.DeadlineExceeded) {
				_ = r.httpServer.Close()
			} else {
				recordErr(err)
			}
		}
		if r.mediaServer != nil {
			err := r.mediaServer.Shutdown(ctx)
			if errors.Is(err, context.DeadlineExceeded) {
				_ = r.mediaServer.Close()
			} else {
				recordErr(err)
			}
		}
		if r.ctrlListener != nil {
			recordErr(r.ctrlListener.Close())
		}

		// Allow in-flight background jobs to finish before shutting down the runner.
		if r.svc != nil {
			waitForActiveJobs(ctx, r.svc)
			recordErr(r.svc.Close())
		}

		// Stop async vault analysis workers and close SQLite WAL cleanly before releasing lock.
		if r.vaultSvc != nil {
			recordErr(r.vaultSvc.Close())
		}

		if r.leader != nil {
			recordErr(r.leader.Close())
		}

		r.shutdownErr = firstErr
	})
	return r.shutdownErr
}

func waitForActiveJobs(ctx context.Context, svc *kernel.CoreService) {
	if svc == nil || svc.ActiveJobs() == 0 {
		return
	}
	ticker := time.NewTicker(25 * time.Millisecond)
	defer ticker.Stop()
	for svc.ActiveJobs() > 0 {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// OpenLocalService constructs an in-process *kernel.CoreService with watcher
// disabled for standalone CLI operations (weft ls fallback, weft check, weft repo).
func OpenLocalService(cfg LocalConfig) (*kernel.CoreService, error) {
	version := strings.TrimSpace(cfg.Version)
	if version == "" {
		version = Version
	}
	role := "client"
	mode := "rw"
	if cfg.ReadOnly {
		role = "readonly"
		mode = "ro"
	}
	dataDir := strings.TrimSpace(cfg.DataDir)
	if dataDir == "" {
		var err error
		dataDir, err = platform.DataDir()
		if err != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to resolve weft data directory", err)
		}
	}
	regAdapter := registry.NewAdapter(cfg.RegistryOpts)
	repoStore, err := repo.NewStore(repo.StoreConfig{
		DataDir:      dataDir,
		AllowedRoots: cfg.AllowedRoots,
		Registry:     regAdapter,
	})
	if err != nil {
		return nil, err
	}
	recipeSvc := recipe.NewService(repoStore)
	return kernel.NewService(kernel.ServiceConfig{
		Version:      version,
		Role:         role,
		Mode:         mode,
		DataDir:      dataDir,
		AllowedRoots: cfg.AllowedRoots,
		RegistryOpts: cfg.RegistryOpts,
		Store:        repoStore,
		Registry:     regAdapter,
		Recipes:      recipeSvc,
		DisableWatch: true,
	})
}

// OpenLocalVault opens the local Asset Vault directly for CLI read-only fallback
// or single-writer local CLI operations when no leader daemon is running.
func OpenLocalVault(ctx context.Context, dataDir string, readOnly bool) (*ingest.Service, error) {
	paths, err := resolvePaths(dataDir)
	if err != nil {
		return nil, err
	}
	if !readOnly {
		if err := platform.EnsureDirs(paths); err != nil {
			return nil, err
		}
	}
	return ingest.NewService(ctx, ingest.Config{
		VaultDir:   paths.VaultDir,
		ReadOnly:   readOnly,
		OnAnalyzed: computeAndPersistBlobPHash,
	})
}

// OpenLocalEvidence opens an append-only *evidence.Store backed by vaultSvc and
// wired with a live SolutionDigestLookup (may be nil to skip digest resolution).
func OpenLocalEvidence(vaultSvc *ingest.Service, lookup SolutionDigestLookup) (*evidence.Store, error) {
	if vaultSvc == nil {
		return nil, domain.NewError(domain.ErrDaemonRequired, "vault service is not initialized")
	}
	return evidence.NewStore(vaultSvc.Store(), evidence.Options{
		DigestResolver: NewSolutionDigestResolver(lookup),
	})
}

// ConnectLeader attempts to connect to a live Weft control-plane leader via
// WEFT_ENDPOINT, ${WEFT_DATA}/run/weftd.json, or default UDS socket and verifies
// readiness via GET /api/v1/health.
func ConnectLeader(ctx context.Context, dataDir string) (*client.Client, daemon.Discovery, bool) {
	resolved, err := daemon.ResolveEndpoint(dataDir)
	if err != nil || strings.TrimSpace(resolved.Endpoint) == "" {
		return nil, daemon.Discovery{}, false
	}

	c, err := client.New(client.Options{
		Endpoint: resolved.Endpoint,
		Token:    resolved.Token,
		Timeout:  client.DefaultTimeout,
	})
	if err != nil {
		return nil, daemon.Discovery{}, false
	}

	probeCtx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
	defer cancel()
	health, err := c.Health(probeCtx)
	if err != nil {
		c.CloseIdleConnections()
		return nil, daemon.Discovery{}, false
	}

	var disc daemon.Discovery
	if resolved.Discovery != nil {
		disc = *resolved.Discovery
	} else {
		disc = daemon.Discovery{
			Endpoint: resolved.Endpoint,
			API:      health.API,
		}
	}
	if disc.Endpoint == "" {
		disc.Endpoint = resolved.Endpoint
	}
	if disc.Version == "" {
		disc.Version = health.Version
	}
	if disc.API == 0 {
		disc.API = health.API
	}
	return c, disc, true
}

// PromptrepoVersion returns the linked github.com/yeisme/promptrepo version
// without ever exposing local replace filesystem paths.
func PromptrepoVersion() string {
	if info, ok := debug.ReadBuildInfo(); ok {
		for _, dep := range info.Deps {
			if dep.Path == "github.com/yeisme/promptrepo" {
				if v := strings.TrimSpace(dep.Version); v != "" && v != "(devel)" {
					return v
				}
			}
		}
	}
	return "v0.7.0"
}

// CheckDependencies inspects local toolchain availability (template-registry,
// promptrepo, git, ssh) and returns strictly path-free DependencyStatus entries.
func CheckDependencies(ctx context.Context, lookup registry.LookupOptions) []httpapi.DependencyStatus {
	items := []httpapi.DependencyStatus{
		probeRegistry(ctx, lookup),
		{
			Name:    "promptrepo",
			Found:   true,
			Version: PromptrepoVersion(),
			Source:  "embedded",
		},
		probePathTool(ctx, "git", "--version"),
		probePathTool(ctx, "ssh", "-V"),
	}
	for i := range items {
		items[i].Name = httpapi.SanitizeString(items[i].Name)
		items[i].Version = httpapi.SanitizeString(items[i].Version)
		items[i].Source = httpapi.SanitizeString(items[i].Source)
		items[i].Detail = httpapi.SanitizeString(items[i].Detail)
	}
	return items
}

// Doctor collects a complete, strictly path-free diagnostic report for weft doctor.
func Doctor(ctx context.Context, dataDir string, lookup registry.LookupOptions) DoctorReport {
	deps := CheckDependencies(ctx, lookup)
	regOK := false
	gitOK := false
	for _, d := range deps {
		switch d.Name {
		case "template-registry":
			regOK = d.Found
		case "git":
			gitOK = d.Found
		}
	}

	daemonStatus := DoctorDaemonStatus{Running: false}
	if c, disc, ok := ConnectLeader(ctx, dataDir); ok {
		probeCtx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
		health, hErr := c.Health(probeCtx)
		cancel()
		daemonStatus.Running = true
		daemonStatus.Version = httpapi.SanitizeString(disc.Version)
		daemonStatus.API = disc.API
		daemonStatus.Endpoint = safeEndpointLabel(disc.Endpoint)
		if hErr == nil {
			daemonStatus.Version = httpapi.SanitizeString(health.Version)
			daemonStatus.API = health.API
			daemonStatus.Role = health.Role
			daemonStatus.Mode = health.Mode
			daemonStatus.ActiveJobs = health.ActiveJobs
		}
		c.CloseIdleConnections()
	}

	return DoctorReport{
		OK:           regOK && gitOK,
		WeftVersion:  Version,
		Promptrepo:   PromptrepoVersion(),
		Dependencies: deps,
		Daemon:       daemonStatus,
	}
}

func probeRegistry(ctx context.Context, lookup registry.LookupOptions) httpapi.DependencyStatus {
	res, err := registry.FindBinary(lookup)
	if err != nil {
		return httpapi.DependencyStatus{
			Name:   "template-registry",
			Found:  false,
			Source: "missing",
			Detail: "template-registry binary not found",
		}
	}
	ver := runVersionCmd(ctx, res.Path, "version")
	if ver == "" {
		ver = runVersionCmd(ctx, res.Path, "--version")
	}
	return httpapi.DependencyStatus{
		Name:    "template-registry",
		Found:   true,
		Version: ver,
		Source:  res.Source,
	}
}

func probePathTool(ctx context.Context, name, arg string) httpapi.DependencyStatus {
	binPath, err := exec.LookPath(name)
	if err != nil || binPath == "" {
		return httpapi.DependencyStatus{
			Name:   name,
			Found:  false,
			Source: "missing",
		}
	}
	ver := runVersionCmd(ctx, binPath, arg)
	return httpapi.DependencyStatus{
		Name:    name,
		Found:   true,
		Version: ver,
		Source:  "path",
	}
}

func runVersionCmd(ctx context.Context, binPath, arg string) string {
	probeCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()

	cmd := exec.CommandContext(probeCtx, binPath, arg)
	cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "LC_ALL=C")
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	if err := cmd.Run(); err != nil && out.Len() == 0 {
		return ""
	}
	line := strings.TrimSpace(out.String())
	if idx := strings.IndexByte(line, '\n'); idx >= 0 {
		line = strings.TrimSpace(line[:idx])
	}
	if len(line) > 160 {
		line = line[:160]
	}
	return line
}

func resolvePaths(dataDir string) (platform.Paths, error) {
	if dir := strings.TrimSpace(dataDir); dir != "" {
		return platform.ResolvePathsFor(dir), nil
	}
	return platform.ResolvePaths()
}

func alreadyRunningError(paths platform.Paths) error {
	if disc, err := daemon.ReadDiscovery(paths.DiscoveryPath); err == nil {
		return &AlreadyRunningError{Discovery: disc, HasDiscovery: true}
	}
	return &AlreadyRunningError{}
}

func originFromURL(raw string) (string, bool) {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Scheme == "" || u.Host == "" {
		return "", false
	}
	return strings.ToLower(u.Scheme) + "://" + strings.ToLower(u.Host), true
}

// SafeEndpointLabel formats an endpoint string for CLI/diagnostic output without
// ever exposing host filesystem paths (e.g. UDS paths become "unix-socket").
func SafeEndpointLabel(ep string) string {
	return safeEndpointLabel(ep)
}

func safeEndpointLabel(ep string) string {
	ep = strings.TrimSpace(ep)
	if strings.HasPrefix(ep, "http://") || strings.HasPrefix(ep, "https://") {
		return ep
	}
	if strings.HasPrefix(ep, "unix://") || strings.HasPrefix(ep, "/") {
		return "unix-socket"
	}
	return ""
}
