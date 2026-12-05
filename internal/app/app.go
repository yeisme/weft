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
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/internal/registry"
	"github.com/yeisme/weft/internal/repo"
	"github.com/yeisme/weft/internal/webui"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	// DefaultListenAddr binds an ephemeral loopback TCP port by default.
	DefaultListenAddr = "127.0.0.1:0"
	// DefaultShutdownTimeout bounds graceful HTTP/job drain during shutdown.
	DefaultShutdownTimeout = 5 * time.Second
	// EnvEndpoint optionally overrides weftd.json discovery for CLI clients.
	EnvEndpoint = "WEFT_ENDPOINT"
)

// Version is the build version reported by weft health and weft doctor.
// It may be overridden via -ldflags "-X github.com/yeisme/weft/internal/app.Version=...".
var Version = "0.1.0-m1"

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

// ServerConfig configures a Weft HTTP control-plane runtime (weft up or weft serve).
type ServerConfig struct {
	Version         string
	Addr            string
	DataDir         string
	EnableUI        bool
	DevUIURL        string
	AllowedOrigins  []string
	AllowedRoots    map[string]string
	APIToken        string
	TokenOutPath    string
	WatchInterval   time.Duration
	DisableWatch    bool
	ShutdownTimeout time.Duration
	RegistryOpts    registry.LookupOptions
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
	Running  bool   `json:"running"`
	Version  string `json:"version,omitempty"`
	API      int    `json:"api,omitempty"`
	Role     string `json:"role,omitempty"`
	Mode     string `json:"mode,omitempty"`
	Endpoint string `json:"endpoint,omitempty"`
}

// DoctorReport is the strictly path-free JSON/text diagnostic report for weft doctor.
type DoctorReport struct {
	OK           bool                       `json:"ok"`
	WeftVersion  string                     `json:"weft_version"`
	Promptrepo   string                     `json:"promptrepo_version"`
	Dependencies []httpapi.DependencyStatus `json:"dependencies"`
	Daemon       DoctorDaemonStatus         `json:"daemon"`
}

// Runtime represents a running Weft leader (kernel + httpapi + optional webui +
// flock/weftd.json discovery).
type Runtime struct {
	version         string
	paths           platform.Paths
	svc             *kernel.CoreService
	apiServer       *httpapi.Server
	httpServer      *http.Server
	listener        net.Listener
	leader          *daemon.Leader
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

// StartServer wires the full Weft M1 control plane, acquires the single-writer
// leader lock, publishes weftd.json + token atomically, and begins serving.
func StartServer(ctx context.Context, cfg ServerConfig) (*Runtime, error) {
	version := strings.TrimSpace(cfg.Version)
	if version == "" {
		version = Version
	}
	addr := strings.TrimSpace(cfg.Addr)
	if addr == "" {
		addr = DefaultListenAddr
	}
	if err := ValidateLoopbackAddr(addr); err != nil {
		return nil, err
	}

	paths, err := resolvePaths(cfg.DataDir)
	if err != nil {
		return nil, err
	}
	if err := platform.EnsureDirs(paths); err != nil {
		return nil, err
	}

	// Fast-path check so a fixed-port second process reports the running leader
	// instead of an opaque "address already in use" error.
	if daemon.IsLocked(paths.LockPath) {
		return nil, alreadyRunningError(paths)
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

	apiToken := strings.TrimSpace(cfg.APIToken)
	if apiToken == "" {
		apiToken, err = httpapi.GenerateRandomToken()
		if err != nil {
			return nil, err
		}
	}
	authMgr := httpapi.NewAuthManager(apiToken)

	var oneTimeToken string
	if cfg.EnableUI {
		oneTimeToken, err = authMgr.IssueOneTimeToken()
		if err != nil {
			return nil, err
		}
	}

	svc, err := kernel.NewService(kernel.ServiceConfig{
		Version:       version,
		Role:          "leader",
		Mode:          "rw",
		DataDir:       paths.DataDir,
		AllowedRoots:  cfg.AllowedRoots,
		RegistryOpts:  cfg.RegistryOpts,
		WatchInterval: cfg.WatchInterval,
		DisableWatch:  cfg.DisableWatch,
	})
	if err != nil {
		return nil, err
	}

	shutdownTimeout := cfg.ShutdownTimeout
	if shutdownTimeout <= 0 {
		shutdownTimeout = DefaultShutdownTimeout
	}

	baseCtx, baseCancel := context.WithCancel(context.Background())
	rt := &Runtime{
		version:         version,
		paths:           paths,
		svc:             svc,
		apiToken:        apiToken,
		shutdownTimeout: shutdownTimeout,
		lookupOpts:      cfg.RegistryOpts,
		baseCtx:         baseCtx,
		baseCancel:      baseCancel,
		newConns:        make(map[net.Conn]struct{}),
		drainCh:         make(chan struct{}),
		serveErrCh:      make(chan error, 1),
	}

	// Ensure CoreService implements optional httpapi capability interfaces at compile time.
	var (
		_ httpapi.RepoDeleter     = svc
		_ httpapi.SolutionDeleter = svc
		_ httpapi.AdminDrainer    = rt
	)

	apiServer := httpapi.NewServer(svc, httpapi.Options{
		AllowedOrigins:    allowedOrigins,
		RequireToken:      true,
		Auth:              authMgr,
		EventHub:          svc.Events(),
		UIHandler:         uiHandler,
		DependencyChecker: rt.CheckDependencies,
		DeleteRepo:        svc.DeleteRepo,
		DeleteSolution:    svc.DeleteSolution,
		Drain:             rt.Drain,
	})
	rt.apiServer = apiServer

	httpSrv := httpapi.NewHTTPServer(addr, apiServer)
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

	ln, err := net.Listen("tcp", addr)
	if err != nil {
		baseCancel()
		_ = svc.Close()
		return nil, fmt.Errorf("listen %s: %w", addr, err)
	}
	rt.listener = ln
	rt.endpoint = "http://" + ln.Addr().String()
	if oneTimeToken != "" {
		rt.loginURL = fmt.Sprintf("%s/auth/login?token=%s", rt.endpoint, oneTimeToken)
	}

	leader, err := daemon.AcquireLeader(paths, daemon.Discovery{
		PID:       os.Getpid(),
		Version:   version,
		API:       apitypes.APIVersion,
		Endpoint:  rt.endpoint,
		StartedAt: time.Now().UTC(),
	}, apiToken)
	if err != nil {
		_ = ln.Close()
		baseCancel()
		_ = svc.Close()
		if errors.Is(err, daemon.ErrLockHeld) {
			return nil, alreadyRunningError(paths)
		}
		return nil, fmt.Errorf("acquire daemon leader lock: %w", err)
	}
	rt.leader = leader

	if tokenOut := strings.TrimSpace(cfg.TokenOutPath); tokenOut != "" {
		if err := daemon.WriteTokenFile(tokenOut, apiToken); err != nil {
			_ = leader.Close()
			_ = ln.Close()
			baseCancel()
			_ = svc.Close()
			return nil, fmt.Errorf("write --token-out: %w", err)
		}
	}

	if err := svc.Start(ctx); err != nil {
		_ = leader.Close()
		_ = ln.Close()
		baseCancel()
		_ = svc.Close()
		return nil, fmt.Errorf("start kernel service: %w", err)
	}

	go func() {
		if err := httpSrv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			rt.serveErrCh <- err
		}
		close(rt.serveErrCh)
	}()

	return rt, nil
}

// Endpoint returns the bound loopback HTTP URL (e.g. http://127.0.0.1:54321).
func (r *Runtime) Endpoint() string { return r.endpoint }

// Addr returns the bound loopback host:port string.
func (r *Runtime) Addr() string {
	if r.listener == nil {
		return ""
	}
	return r.listener.Addr().String()
}

// LoginURL returns the one-time browser login URL when UI mode is enabled.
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

// HTTPServer returns the configured *http.Server (ReadHeaderTimeout: 5s).
func (r *Runtime) HTTPServer() *http.Server { return r.httpServer }

// CheckDependencies returns strictly path-free toolchain availability metadata.
func (r *Runtime) CheckDependencies(ctx context.Context) []httpapi.DependencyStatus {
	return CheckDependencies(ctx, r.lookupOpts)
}

// Drain implements httpapi.AdminDrainer by reporting active jobs and triggering
// an asynchronous graceful shutdown so the HTTP drain response flushes cleanly.
func (r *Runtime) Drain(_ context.Context) (apitypes.DrainResponse, error) {
	r.draining.Store(true)
	active := 0
	if r.svc != nil {
		active = r.svc.ActiveJobs()
	}
	r.drainOnce.Do(func() {
		go func() {
			time.Sleep(25 * time.Millisecond)
			close(r.drainCh)
		}()
	})
	return apitypes.DrainResponse{
		Draining:   true,
		ActiveJobs: active,
	}, nil
}

// Wait blocks until ctx is cancelled, POST /api/v1/admin/drain is invoked, or
// the HTTP server encounters a fatal error, then performs a clean graceful
// shutdown draining jobs and releasing weftd.lock.
func (r *Runtime) Wait(ctx context.Context) error {
	var serveErr error
	select {
	case <-ctx.Done():
	case <-r.drainCh:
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

// Shutdown gracefully drains active HTTP connections and queued jobs, stops the
// watcher, removes discovery/token files, and releases weftd.lock. Safe to call
// multiple times.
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

		// Cancel base request context so long-lived SSE streams terminate cleanly.
		if r.baseCancel != nil {
			r.baseCancel()
		}
		if r.httpServer != nil {
			err := r.httpServer.Shutdown(ctx)
			if errors.Is(err, context.DeadlineExceeded) {
				_ = r.httpServer.Close()
			} else {
				recordErr(err)
			}
		}

		// Allow in-flight background jobs to finish before shutting down the runner.
		if r.svc != nil {
			waitForActiveJobs(ctx, r.svc)
			recordErr(r.svc.Close())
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
	return kernel.NewService(kernel.ServiceConfig{
		Version:      version,
		Role:         role,
		Mode:         mode,
		DataDir:      cfg.DataDir,
		AllowedRoots: cfg.AllowedRoots,
		RegistryOpts: cfg.RegistryOpts,
		DisableWatch: true,
	})
}

// ConnectLeader attempts to connect to a live Weft control-plane leader via
// WEFT_ENDPOINT or ${WEFT_DATA}/run/weftd.json and verifies readiness via
// GET /api/v1/health.
func ConnectLeader(ctx context.Context, dataDir string) (*client.Client, daemon.Discovery, bool) {
	paths, err := resolvePaths(dataDir)
	if err != nil {
		return nil, daemon.Discovery{}, false
	}

	var disc daemon.Discovery
	if envEP := strings.TrimSpace(os.Getenv(EnvEndpoint)); envEP != "" {
		disc = daemon.Discovery{
			Endpoint:  envEP,
			API:       apitypes.APIVersion,
			TokenPath: paths.TokenPath,
		}
	} else {
		d, err := daemon.ReadDiscovery(paths.DiscoveryPath)
		if err != nil {
			return nil, daemon.Discovery{}, false
		}
		disc = d
	}

	token := ""
	if disc.TokenPath != "" {
		if tok, err := daemon.ReadTokenFile(disc.TokenPath); err == nil {
			token = tok
		}
	}
	if token == "" && paths.TokenPath != "" {
		if tok, err := daemon.ReadTokenFile(paths.TokenPath); err == nil {
			token = tok
		}
	}

	c, err := client.New(client.Options{
		Endpoint: disc.Endpoint,
		Token:    token,
		Timeout:  2 * time.Second,
	})
	if err != nil {
		return nil, daemon.Discovery{}, false
	}

	probeCtx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
	defer cancel()
	health, err := c.Health(probeCtx)
	if err != nil {
		return nil, daemon.Discovery{}, false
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
		}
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
