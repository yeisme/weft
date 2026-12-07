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

type DaemonSpawnRequest struct {
	BinaryPath, DataDir, LogPath string
	Args, Env                    []string
	IdleTimeout                  time.Duration
}

type DaemonSpawner func(ctx context.Context, req DaemonSpawnRequest) error

type AttachConfig struct {
	DataDir, EndpointOverride, ClientVersion, BinaryPath string
	ExpectedAPI                                          int
	IdleTimeout, HealthTimeout, ReadinessTimeout         time.Duration
	Spawner                                              DaemonSpawner
	Getenv                                               func(string) string
	Executable                                           func() (string, error)
}

type AttachedDaemon struct {
	Client            *client.Client
	Endpoint, Token   string
	Health            apitypes.HealthResponse
	Spawned, Upgraded bool
	ReadOnly          bool
}

func AttachOrSpawn(ctx context.Context, cfg AttachConfig) (*AttachedDaemon, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if cfg.ExpectedAPI <= 0 {
		cfg.ExpectedAPI = apitypes.APIVersion
	}
	if cfg.HealthTimeout <= 0 {
		cfg.HealthTimeout = defaultDaemonHealthTimeout
	}
	if cfg.ReadinessTimeout <= 0 {
		cfg.ReadinessTimeout = defaultDaemonReadinessTimeout
	}
	if cfg.IdleTimeout <= 0 {
		cfg.IdleTimeout = defaultDaemonIdleTimeout
	}
	if cfg.Spawner == nil {
		cfg.Spawner = defaultDaemonSpawner
	}
	if cfg.Getenv == nil {
		cfg.Getenv = os.Getenv
	}
	if cfg.Executable == nil {
		cfg.Executable = os.Executable
	}
	ep, tok := resolveDaemonTarget(cfg.DataDir, cfg.EndpointOverride, cfg.Getenv)
	if cli, health, ok := probeDaemon(ctx, ep, tok, cfg.HealthTimeout); ok {
		if health.API != cfg.ExpectedAPI {
			cli.CloseIdleConnections()
			return nil, fmt.Errorf("%w: daemon api=%d want=%d", errDaemonVersionSkew, health.API, cfg.ExpectedAPI)
		}
		if cfg.ClientVersion != "" && health.Version != "" && compareSemver(cfg.ClientVersion, health.Version) > 0 {
			drainCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
			drainResp, err := cli.AdminDrain(drainCtx)
			cancel()
			cli.CloseIdleConnections()
			if err != nil || !drainResp.Draining || drainResp.ActiveJobs > 0 {
				return nil, fmt.Errorf("%w: active_jobs=%d", errDaemonBusyUpgrade, drainResp.ActiveJobs)
			}
			waitForDaemonExit(ctx, ep, tok, cfg.HealthTimeout, 2*time.Second)
			return spawnAndWaitDaemon(ctx, cfg, true)
		}
		return &AttachedDaemon{Client: cli, Endpoint: ep, Token: tok, Health: health}, nil
	}
	if strings.TrimSpace(cfg.EndpointOverride) != "" {
		return nil, fmt.Errorf("%w: configured endpoint unreachable", errDaemonUnhealthy)
	}
	return spawnAndWaitDaemon(ctx, cfg, false)
}

func spawnAndWaitDaemon(ctx context.Context, cfg AttachConfig, upgraded bool) (*AttachedDaemon, error) {
	bin := strings.TrimSpace(cfg.BinaryPath)
	if bin == "" {
		var err error
		if bin, err = resolveWeftBinaryFrom(cfg.Executable, runtime.GOOS, cfg.Getenv); err != nil {
			return nil, err
		}
	}
	env := []string{"WEFT_DATA=" + cfg.DataDir}
	if regBin := resolveBundledRegistryFrom(cfg.Executable, runtime.GOOS); regBin != "" {
		env = append(env, "WEFT_REGISTRY_BIN="+regBin)
	}
	if err := cfg.Spawner(ctx, DaemonSpawnRequest{
		BinaryPath: bin, Args: []string{"serve", "--detach", "--idle-timeout=" + cfg.IdleTimeout.String()},
		Env: env, DataDir: cfg.DataDir, LogPath: filepath.Join(cfg.DataDir, "logs", "weftd.log"), IdleTimeout: cfg.IdleTimeout,
	}); err != nil {
		return nil, fmt.Errorf("spawn weft daemon: %w", err)
	}
	deadline, backoff := time.Now().Add(cfg.ReadinessTimeout), defaultAttachPollInitial
	for {
		ep, tok := resolveDaemonTarget(cfg.DataDir, cfg.EndpointOverride, cfg.Getenv)
		if cli, health, ok := probeDaemon(ctx, ep, tok, cfg.HealthTimeout); ok {
			if health.API != cfg.ExpectedAPI {
				cli.CloseIdleConnections()
				return nil, fmt.Errorf("%w: daemon api=%d want=%d", errDaemonVersionSkew, health.API, cfg.ExpectedAPI)
			}
			return &AttachedDaemon{Client: cli, Endpoint: ep, Token: tok, Health: health, Spawned: true, Upgraded: upgraded}, nil
		}
		remaining := time.Until(deadline)
		if remaining <= 0 {
			return nil, fmt.Errorf("%w: daemon did not become ready within %s", errDaemonUnhealthy, cfg.ReadinessTimeout)
		}
		timer := time.NewTimer(min(backoff, remaining))
		select {
		case <-ctx.Done():
			timer.Stop()
			return nil, ctx.Err()
		case <-timer.C:
		}
		backoff = min(backoff*2, defaultAttachPollMax)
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
	if logFile != nil {
		cmd.Stdout, cmd.Stderr = logFile, logFile
	}
	cmd.Env = append(os.Environ(), req.Env...)
	configureDetachedDaemon(cmd)
	if err := cmd.Start(); err != nil {
		return err
	}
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
	return "unix://" + filepath.ToSlash(filepath.Join(runDir, "weftd.sock")), defaultTok
}

func readTokenFile(p string) string {
	raw, err := os.ReadFile(p)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(raw))
}

func probeDaemon(ctx context.Context, endpoint, token string, timeout time.Duration) (*client.Client, apitypes.HealthResponse, bool) {
	cli, err := client.New(client.Options{Endpoint: endpoint, Token: token, Timeout: client.DefaultTimeout})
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
	for deadline := time.Now().Add(maxWait); time.Now().Before(deadline); {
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

func resolveWeftBinaryFrom(executable func() (string, error), goos string, getenv func(string) string) (string, error) {
	binName := "weft"
	if goos == "windows" {
		binName = "weft.exe"
	}
	if executable != nil {
		if exe, err := executable(); err == nil && exe != "" {
			for _, cand := range bundledBinCandidates(filepath.Dir(exe), goos, binName) {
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
	if exe, err := executable(); err == nil && exe != "" {
		for _, cand := range bundledBinCandidates(filepath.Dir(exe), goos, binName) {
			if info, err := os.Stat(cand); err == nil && !info.IsDir() {
				return cand
			}
		}
	}
	return ""
}

func bundledBinCandidates(exeDir, goos, binName string) []string {
	if goos == "darwin" {
		return []string{filepath.Join(exeDir, "..", "Resources", "bin", binName), filepath.Join(exeDir, "resources", "bin", binName), filepath.Join(exeDir, binName)}
	}
	return []string{filepath.Join(exeDir, "resources", "bin", binName), filepath.Join(exeDir, "bin", binName), filepath.Join(exeDir, binName)}
}

func compareSemver(a, b string) int {
	pa, pb := parseDesktopSemver(a), parseDesktopSemver(b)
	for i := 0; i < 3; i++ {
		if pa.nums[i] != pb.nums[i] {
			return cmpUpdaterInt(pa.nums[i], pb.nums[i])
		}
	}
	if pa.pre == pb.pre {
		return 0
	}
	if pa.pre == "" {
		return 1
	}
	if pb.pre == "" {
		return -1
	}
	return strings.Compare(pa.pre, pb.pre)
}

type desktopSemver struct {
	nums [3]int
	pre  string
}

func parseDesktopSemver(raw string) desktopSemver {
	s, _, _ := strings.Cut(strings.TrimPrefix(strings.TrimSpace(raw), "v"), "+")
	core, pre, _ := strings.Cut(s, "-")
	out := desktopSemver{pre: pre}
	for i, part := range strings.Split(core, ".") {
		if i < 3 {
			if n, err := strconv.Atoi(part); err == nil && n >= 0 {
				out.nums[i] = n
			}
		}
	}
	return out
}
