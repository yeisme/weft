package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	defaultDaemonHealthTimeout    = 300 * time.Millisecond
	defaultDaemonReadinessTimeout = 5 * time.Second
	defaultDaemonIdleTimeout      = 15 * time.Minute
	defaultAttachPollInitial      = 25 * time.Millisecond
	defaultAttachPollMax          = 250 * time.Millisecond
)

var (
	errDaemonBusyUpgrade = errors.New("DAEMON_BUSY_UPGRADE")
	errDaemonVersionSkew = errors.New("DAEMON_VERSION_SKEW")
	errDaemonUnhealthy   = errors.New("DAEMON_UNHEALTHY")
)

type discoveryRecord struct {
	PID       int       `json:"pid"`
	Version   string    `json:"version"`
	API       int       `json:"api"`
	Endpoint  string    `json:"endpoint"`
	TokenPath string    `json:"token_path,omitempty"`
	StartedAt time.Time `json:"started_at"`
}

// DaemonSpawnRequest captures the detached `weft serve` launch parameters.
type DaemonSpawnRequest struct {
	BinaryPath  string
	Args        []string
	Env         []string
	DataDir     string
	LogPath     string
	IdleTimeout time.Duration
}

// DaemonSpawner launches a detached weft daemon process (injectable in tests).
type DaemonSpawner func(ctx context.Context, req DaemonSpawnRequest) error

// AttachConfig configures desktop's attach-or-spawn control-plane handshake.
type AttachConfig struct {
	DataDir          string
	EndpointOverride string
	ClientVersion    string
	ExpectedAPI      int
	BinaryPath       string
	IdleTimeout      time.Duration
	HealthTimeout    time.Duration
	ReadinessTimeout time.Duration
	Spawner          DaemonSpawner
	Getenv           func(string) string
	Executable       func() (string, error)
}

// AttachedDaemon represents the active control-plane connection for the desktop host.
// On desktop quit, the daemon is intentionally left running so active MCP
// sessions stay alive until the daemon's own --idle-timeout expires.
type AttachedDaemon struct {
	Client   *client.Client
	Endpoint string
	Token    string
	Health   apitypes.HealthResponse
	Spawned  bool
	Upgraded bool
	ReadOnly bool
}

// AttachOrSpawn discovers a live Weft daemon, upgrades an older idle daemon via
// POST /api/v1/admin/drain, or spawns a detached `weft serve --detach --idle-timeout=15m`
// (without any :0 port handoff TOCTOU race) and polls readiness <= 5s.
func AttachOrSpawn(ctx context.Context, cfg AttachConfig) (*AttachedDaemon, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	expectedAPI := cfg.ExpectedAPI
	if expectedAPI <= 0 {
		expectedAPI = apitypes.APIVersion
	}
	healthTimeout := cfg.HealthTimeout
	if healthTimeout <= 0 {
		healthTimeout = defaultDaemonHealthTimeout
	}
	readinessTimeout := cfg.ReadinessTimeout
	if readinessTimeout <= 0 {
		readinessTimeout = defaultDaemonReadinessTimeout
	}
	idleTimeout := cfg.IdleTimeout
	if idleTimeout <= 0 {
		idleTimeout = defaultDaemonIdleTimeout
	}
	spawner := cfg.Spawner
	if spawner == nil {
		spawner = defaultDaemonSpawner
	}
	getenv := cfg.Getenv
	if getenv == nil {
		getenv = os.Getenv
	}
	executable := cfg.Executable
	if executable == nil {
		executable = os.Executable
	}

	ep, tok := resolveDaemonTarget(cfg.DataDir, cfg.EndpointOverride, getenv)
	if cli, health, ok := probeDaemon(ctx, ep, tok, healthTimeout); ok {
		if health.API != expectedAPI {
			cli.CloseIdleConnections()
			return nil, fmt.Errorf("%w: daemon api=%d want=%d", errDaemonVersionSkew, health.API, expectedAPI)
		}
		if cfg.ClientVersion != "" && health.Version != "" && compareSemver(cfg.ClientVersion, health.Version) > 0 {
			drainCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
			drainResp, err := cli.AdminDrain(drainCtx)
			cancel()
			cli.CloseIdleConnections()
			if err != nil || !drainResp.Draining || drainResp.ActiveJobs > 0 {
				return nil, fmt.Errorf("%w: active_jobs=%d", errDaemonBusyUpgrade, drainResp.ActiveJobs)
			}
			waitForDaemonExit(ctx, ep, tok, healthTimeout, 2*time.Second)
			return spawnAndWaitDaemon(ctx, cfg, expectedAPI, healthTimeout, readinessTimeout, idleTimeout, spawner, getenv, executable, true)
		}
		return &AttachedDaemon{
			Client:   cli,
			Endpoint: ep,
			Token:    tok,
			Health:   health,
		}, nil
	}

	if strings.TrimSpace(cfg.EndpointOverride) != "" {
		return nil, fmt.Errorf("%w: configured endpoint unreachable", errDaemonUnhealthy)
	}

	return spawnAndWaitDaemon(ctx, cfg, expectedAPI, healthTimeout, readinessTimeout, idleTimeout, spawner, getenv, executable, false)
}

func spawnAndWaitDaemon(
	ctx context.Context,
	cfg AttachConfig,
	expectedAPI int,
	healthTimeout, readinessTimeout, idleTimeout time.Duration,
	spawner DaemonSpawner,
	getenv func(string) string,
	executable func() (string, error),
	upgraded bool,
) (*AttachedDaemon, error) {
	bin := strings.TrimSpace(cfg.BinaryPath)
	if bin == "" {
		resolved, err := resolveWeftBinaryFrom(executable, runtime.GOOS, getenv)
		if err != nil {
			return nil, err
		}
		bin = resolved
	}

	env := []string{"WEFT_DATA=" + cfg.DataDir}
	if regBin := resolveBundledRegistryFrom(executable, runtime.GOOS); regBin != "" {
		env = append(env, "WEFT_REGISTRY_BIN="+regBin)
	}

	req := DaemonSpawnRequest{
		BinaryPath:  bin,
		Args:        []string{"serve", "--detach", "--idle-timeout=" + idleTimeout.String()},
		Env:         env,
		DataDir:     cfg.DataDir,
		LogPath:     filepath.Join(cfg.DataDir, "logs", "weftd.log"),
		IdleTimeout: idleTimeout,
	}

	if err := spawner(ctx, req); err != nil {
		return nil, fmt.Errorf("spawn weft daemon: %w", err)
	}

	deadline := time.Now().Add(readinessTimeout)
	backoff := defaultAttachPollInitial
	for {
		ep, tok := resolveDaemonTarget(cfg.DataDir, cfg.EndpointOverride, getenv)
		if cli, health, ok := probeDaemon(ctx, ep, tok, healthTimeout); ok {
			if health.API != expectedAPI {
				cli.CloseIdleConnections()
				return nil, fmt.Errorf("%w: daemon api=%d want=%d", errDaemonVersionSkew, health.API, expectedAPI)
			}
			return &AttachedDaemon{
				Client:   cli,
				Endpoint: ep,
				Token:    tok,
				Health:   health,
				Spawned:  true,
				Upgraded: upgraded,
			}, nil
		}

		remaining := time.Until(deadline)
		if remaining <= 0 {
			return nil, fmt.Errorf("%w: daemon did not become ready within %s", errDaemonUnhealthy, readinessTimeout)
		}
		wait := backoff
		if wait > remaining {
			wait = remaining
		}
		timer := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			timer.Stop()
			return nil, ctx.Err()
		case <-timer.C:
		}
		backoff *= 2
		if backoff > defaultAttachPollMax {
			backoff = defaultAttachPollMax
		}
	}
}

func defaultDaemonSpawner(_ context.Context, req DaemonSpawnRequest) error {
	var logFile *os.File
	if req.LogPath != "" {
		if err := os.MkdirAll(filepath.Dir(req.LogPath), 0o700); err != nil {
			return err
		}
		f, err := os.OpenFile(req.LogPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
		if err != nil {
			return err
		}
		logFile = f
		defer func() { _ = logFile.Close() }()
	}

	cmd := exec.Command(req.BinaryPath, req.Args...)
	cmd.Stdin = nil
	if logFile != nil {
		cmd.Stdout = logFile
		cmd.Stderr = logFile
	}
	cmd.Env = append(os.Environ(), req.Env...)
	configureDetachedDaemon(cmd)

	if err := cmd.Start(); err != nil {
		return err
	}
	// Detach: desktop quit MUST NOT kill the daemon.
	_ = cmd.Process.Release()
	return nil
}

func resolveDaemonTarget(dataDir, override string, getenv func(string) string) (string, string) {
	runDir := filepath.Join(dataDir, "run")
	defaultTok := readTokenFile(filepath.Join(runDir, "token"))

	if ep := strings.TrimSpace(override); ep != "" {
		return ep, defaultTok
	}
	if getenv != nil {
		if ep := strings.TrimSpace(getenv("WEFT_ENDPOINT")); ep != "" {
			return ep, defaultTok
		}
	}
	if raw, err := os.ReadFile(filepath.Join(runDir, "weftd.json")); err == nil {
		var rec discoveryRecord
		if json.Unmarshal(raw, &rec) == nil && strings.TrimSpace(rec.Endpoint) != "" {
			tok := ""
			if rec.TokenPath != "" {
				tok = readTokenFile(rec.TokenPath)
			}
			if tok == "" {
				tok = defaultTok
			}
			return strings.TrimSpace(rec.Endpoint), tok
		}
	}
	sockPath := filepath.Join(runDir, "weftd.sock")
	return "unix://" + filepath.ToSlash(sockPath), defaultTok
}

func readTokenFile(p string) string {
	raw, err := os.ReadFile(p)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(raw))
}

func probeDaemon(ctx context.Context, endpoint, token string, timeout time.Duration) (*client.Client, apitypes.HealthResponse, bool) {
	cli, err := client.New(client.Options{
		Endpoint: endpoint,
		Token:    token,
		Timeout:  client.DefaultTimeout,
	})
	if err != nil {
		return nil, apitypes.HealthResponse{}, false
	}
	probeCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	h, err := cli.Health(probeCtx)
	if err != nil {
		cli.CloseIdleConnections()
		return nil, apitypes.HealthResponse{}, false
	}
	return cli, h, true
}

func waitForDaemonExit(ctx context.Context, endpoint, token string, healthTimeout, maxWait time.Duration) {
	deadline := time.Now().Add(maxWait)
	for time.Now().Before(deadline) {
		cli, _, ok := probeDaemon(ctx, endpoint, token, healthTimeout)
		if !ok {
			return
		}
		cli.CloseIdleConnections()
		timer := time.NewTimer(30 * time.Millisecond)
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
		}
	}
}

// resolveWeftBinaryFrom resolves the bundled weft binary first (Contents/Resources/bin/weft
// on macOS or resources/bin/weft on Linux/Windows), then WEFT_BIN, then PATH.
func resolveWeftBinaryFrom(executable func() (string, error), goos string, getenv func(string) string) (string, error) {
	binName := "weft"
	if goos == "windows" {
		binName = "weft.exe"
	}
	if executable != nil {
		if exe, err := executable(); err == nil && exe != "" {
			dir := filepath.Dir(exe)
			candidates := bundledBinCandidates(dir, goos, binName)
			for _, cand := range candidates {
				if info, err := os.Stat(cand); err == nil && !info.IsDir() {
					return cand, nil
				}
			}
		}
	}
	if getenv != nil {
		if envBin := strings.TrimSpace(getenv("WEFT_BIN")); envBin != "" {
			if info, err := os.Stat(envBin); err == nil && !info.IsDir() {
				return envBin, nil
			}
		}
	}
	p, err := exec.LookPath("weft")
	if err != nil {
		return "", fmt.Errorf("locate weft binary: %w", err)
	}
	return p, nil
}

func resolveBundledRegistryFrom(executable func() (string, error), goos string) string {
	binName := "template-registry"
	if goos == "windows" {
		binName = "template-registry.exe"
	}
	if executable == nil {
		return ""
	}
	exe, err := executable()
	if err != nil || exe == "" {
		return ""
	}
	for _, cand := range bundledBinCandidates(filepath.Dir(exe), goos, binName) {
		if info, err := os.Stat(cand); err == nil && !info.IsDir() {
			return cand
		}
	}
	return ""
}

func bundledBinCandidates(exeDir, goos, binName string) []string {
	if goos == "darwin" {
		return []string{
			filepath.Join(exeDir, "..", "Resources", "bin", binName),
			filepath.Join(exeDir, "resources", "bin", binName),
			filepath.Join(exeDir, binName),
		}
	}
	return []string{
		filepath.Join(exeDir, "resources", "bin", binName),
		filepath.Join(exeDir, "bin", binName),
		filepath.Join(exeDir, binName),
	}
}

func compareSemver(a, b string) int {
	pa := parseDesktopSemver(a)
	pb := parseDesktopSemver(b)
	for i := 0; i < 3; i++ {
		if pa.nums[i] < pb.nums[i] {
			return -1
		}
		if pa.nums[i] > pb.nums[i] {
			return 1
		}
	}
	if pa.pre == "" && pb.pre == "" {
		return 0
	}
	if pa.pre == "" {
		return 1
	}
	if pb.pre == "" {
		return -1
	}
	if pa.pre < pb.pre {
		return -1
	}
	if pa.pre > pb.pre {
		return 1
	}
	return 0
}

type desktopSemver struct {
	nums [3]int
	pre  string
}

func parseDesktopSemver(raw string) desktopSemver {
	s := strings.TrimPrefix(strings.TrimSpace(raw), "v")
	if plus := strings.IndexByte(s, '+'); plus >= 0 {
		s = s[:plus]
	}
	var out desktopSemver
	if dash := strings.IndexByte(s, '-'); dash >= 0 {
		out.pre = s[dash+1:]
		s = s[:dash]
	}
	parts := strings.Split(s, ".")
	for i := 0; i < len(parts) && i < 3; i++ {
		if n, err := strconv.Atoi(parts[i]); err == nil && n >= 0 {
			out.nums[i] = n
		}
	}
	return out
}
