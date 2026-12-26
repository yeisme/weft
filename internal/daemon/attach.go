package daemon

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	DefaultHealthTimeout    = 300 * time.Millisecond
	DefaultReadinessTimeout = 5 * time.Second
	DefaultLockWaitTimeout  = 3 * time.Second
	defaultInitialBackoff   = 25 * time.Millisecond
	defaultMaxBackoff       = 250 * time.Millisecond
)

type AttachOptions struct {
	DataDir, ClientVersion, BinaryPath                            string
	ExpectedAPI                                                   int
	IdleTimeout, HealthTimeout, ReadinessTimeout, LockWaitTimeout time.Duration
	AllowReadonly, NoDaemon                                       bool
	Spawner                                                       Spawner
	Getenv                                                        func(string) string
}

type AttachResult struct {
	Client               *client.Client
	Health               apitypes.HealthResponse
	Endpoint, Mode, Role string
	Spawned, Upgraded    bool
	Discovery            *Discovery
}

func (r AttachResult) RequireWritable() error {
	if r.Mode == "rw" && r.Client != nil {
		return nil
	}
	return domain.NewError(domain.ErrDaemonRequired, "a running weft daemon is required for write operations")
}

func AttachOrSpawn(ctx context.Context, opts AttachOptions) (AttachResult, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if opts.ExpectedAPI <= 0 {
		opts.ExpectedAPI = apitypes.APIVersion
	}
	if opts.HealthTimeout <= 0 {
		opts.HealthTimeout = DefaultHealthTimeout
	}
	if opts.ReadinessTimeout <= 0 {
		opts.ReadinessTimeout = DefaultReadinessTimeout
	}
	if opts.LockWaitTimeout <= 0 {
		opts.LockWaitTimeout = DefaultLockWaitTimeout
	}
	if opts.IdleTimeout <= 0 {
		opts.IdleTimeout = DefaultIdleTimeout
	}
	if opts.Spawner == nil {
		opts.Spawner = DefaultSpawner
	}
	if opts.Getenv == nil {
		opts.Getenv = os.Getenv
	}
	if opts.NoDaemon {
		if opts.AllowReadonly {
			return readonlyResult(opts.ClientVersion, opts.ExpectedAPI), nil
		}
		return AttachResult{}, domain.NewError(domain.ErrDaemonRequired, "daemon disabled via --no-daemon")
	}
	resolved, err := ResolveEndpointWithEnv(opts.DataDir, opts.Getenv)
	if err != nil {
		return AttachResult{}, err
	}
	paths := resolved.Paths
	if cli, health, ok := probeEndpoint(ctx, resolved.Endpoint, resolved.Token, opts.HealthTimeout); ok {
		if health.API != opts.ExpectedAPI {
			cli.CloseIdleConnections()
			return AttachResult{}, versionSkewErr(health.API, opts.ExpectedAPI)
		}
		if needsUpgrade(opts.ClientVersion, health.Version) {
			return drainAndUpgrade(ctx, cli, paths, opts)
		}
		return AttachResult{Client: cli, Health: health, Endpoint: resolved.Endpoint, Mode: "rw", Role: "client", Discovery: resolved.Discovery}, nil
	}
	if resolved.Source == EndpointSourceEnv {
		if opts.AllowReadonly {
			return readonlyResult(opts.ClientVersion, opts.ExpectedAPI), nil
		}
		return AttachResult{}, domain.NewError(domain.ErrDaemonUnhealthy, "configured WEFT_ENDPOINT did not respond to health check")
	}
	if err := platform.EnsureDirs(paths); err != nil {
		if opts.AllowReadonly {
			return readonlyResult(opts.ClientVersion, opts.ExpectedAPI), nil
		}
		return AttachResult{}, domain.WrapError(domain.ErrDaemonRequired, "failed to prepare daemon runtime directory", err)
	}
	lk, lockErr := AcquireLock(paths.LockPath)
	if errors.Is(lockErr, ErrLockHeld) {
		if res, ok, err := waitForReady(ctx, opts.DataDir, opts.Getenv, opts.ExpectedAPI, opts.HealthTimeout, opts.LockWaitTimeout); err != nil {
			return AttachResult{}, err
		} else if ok {
			return res, nil
		}
		details := map[string]any{"hint": "run 'weft daemon restart'"}
		if pid := readLockedPID(paths); pid > 0 {
			details["pid"] = pid
		}
		return AttachResult{}, domain.NewError(domain.ErrDaemonUnhealthy, "daemon lock is held but health check failed").WithDetails(details)
	}
	if lockErr != nil {
		if opts.AllowReadonly {
			return readonlyResult(opts.ClientVersion, opts.ExpectedAPI), nil
		}
		return AttachResult{}, domain.WrapError(domain.ErrDaemonRequired, "unable to acquire daemon lock", lockErr)
	}
	removeStaleFilesLocked(paths)
	_ = lk.Release()
	return spawnAndWait(ctx, paths, opts, false)
}

func versionSkewErr(daemonAPI, clientAPI int) error {
	return domain.NewError(domain.ErrDaemonVersionSkew, fmt.Sprintf("daemon API version %d is incompatible with client API version %d", daemonAPI, clientAPI)).
		WithDetails(map[string]any{"daemon_api": daemonAPI, "client_api": clientAPI})
}

func drainAndUpgrade(ctx context.Context, cli *client.Client, paths platform.Paths, opts AttachOptions) (AttachResult, error) {
	drainCtx, cancel := context.WithTimeout(ctx, max(opts.HealthTimeout, 2*time.Second))
	drainResp, err := drainIfIdle(drainCtx, cli)
	cancel()
	cli.CloseIdleConnections()
	if err != nil {
		if client.IsCode(err, string(domain.ErrDaemonBusyUpgrade)) {
			return AttachResult{}, domain.NewError(domain.ErrDaemonBusyUpgrade, "daemon has active jobs and cannot upgrade now")
		}
		return AttachResult{}, domain.WrapError(domain.ErrDaemonBusyUpgrade, "failed to drain older daemon for upgrade", err)
	}
	if drainResp.ActiveJobs > 0 || !drainResp.Draining {
		return AttachResult{}, domain.NewError(domain.ErrDaemonBusyUpgrade, fmt.Sprintf("daemon has %d active job(s); deferring upgrade", drainResp.ActiveJobs)).
			WithDetails(map[string]any{"active_jobs": drainResp.ActiveJobs})
	}
	lk, err := waitForLockRelease(ctx, paths.LockPath, opts.LockWaitTimeout)
	if err != nil {
		return AttachResult{}, domain.NewError(domain.ErrDaemonUnhealthy, "draining daemon did not exit in time").WithDetails(map[string]any{"hint": "run 'weft daemon restart'"})
	}
	removeStaleFilesLocked(paths)
	_ = lk.Release()
	return spawnAndWait(ctx, paths, opts, true)
}

func spawnAndWait(ctx context.Context, paths platform.Paths, opts AttachOptions, upgraded bool) (AttachResult, error) {
	req := SpawnRequest{
		BinaryPath: opts.BinaryPath, Args: []string{"serve", "--detach", "--idle-timeout=" + opts.IdleTimeout.String()},
		Env: []string{platform.EnvDataDir + "=" + paths.DataDir}, DataDir: paths.DataDir,
		LogPath: filepath.Join(paths.LogsDir, "weftd.log"), IdleTimeout: opts.IdleTimeout,
	}
	if err := opts.Spawner(ctx, req); err != nil {
		if opts.AllowReadonly {
			return readonlyResult(opts.ClientVersion, opts.ExpectedAPI), nil
		}
		return AttachResult{}, domain.WrapError(domain.ErrDaemonRequired, "failed to spawn weft daemon", err)
	}
	res, ok, err := waitForReady(ctx, opts.DataDir, opts.Getenv, opts.ExpectedAPI, opts.HealthTimeout, opts.ReadinessTimeout)
	if err != nil {
		return AttachResult{}, err
	}
	if ok {
		res.Spawned, res.Upgraded = true, upgraded
		return res, nil
	}
	if opts.AllowReadonly {
		return readonlyResult(opts.ClientVersion, opts.ExpectedAPI), nil
	}
	return AttachResult{}, domain.NewError(domain.ErrDaemonUnhealthy, "spawned daemon did not become ready within timeout")
}

func sleepBackoff(ctx context.Context, deadline time.Time, backoff *time.Duration) (bool, error) {
	rem := time.Until(deadline)
	if rem <= 0 {
		return false, nil
	}
	timer := time.NewTimer(min(*backoff, rem))
	select {
	case <-ctx.Done():
		timer.Stop()
		return false, ctx.Err()
	case <-timer.C:
	}
	*backoff = min(*backoff*2, defaultMaxBackoff)
	return true, nil
}

func waitForReady(ctx context.Context, dataDir string, getenv func(string) string, expectedAPI int, healthTimeout, totalTimeout time.Duration) (AttachResult, bool, error) {
	deadline, backoff := time.Now().Add(totalTimeout), defaultInitialBackoff
	for {
		if resolved, err := ResolveEndpointWithEnv(dataDir, getenv); err == nil {
			if cli, health, ok := probeEndpoint(ctx, resolved.Endpoint, resolved.Token, healthTimeout); ok {
				if health.API != expectedAPI {
					cli.CloseIdleConnections()
					return AttachResult{}, false, versionSkewErr(health.API, expectedAPI)
				}
				return AttachResult{Client: cli, Health: health, Endpoint: resolved.Endpoint, Mode: "rw", Role: "client", Discovery: resolved.Discovery}, true, nil
			}
		}
		ok, err := sleepBackoff(ctx, deadline, &backoff)
		if !ok || err != nil {
			return AttachResult{}, false, err
		}
	}
}

func waitForLockRelease(ctx context.Context, lockPath string, timeout time.Duration) (*Lock, error) {
	deadline, backoff := time.Now().Add(timeout), defaultInitialBackoff
	for {
		lk, err := AcquireLock(lockPath)
		if err == nil {
			return lk, nil
		}
		if !errors.Is(err, ErrLockHeld) {
			return nil, err
		}
		ok, sErr := sleepBackoff(ctx, deadline, &backoff)
		if sErr != nil {
			return nil, sErr
		}
		if !ok {
			return nil, ErrLockHeld
		}
	}
}

func probeEndpoint(ctx context.Context, endpoint, token string, timeout time.Duration) (*client.Client, apitypes.HealthResponse, bool) {
	cli, err := client.New(client.Options{Endpoint: endpoint, Token: token, Timeout: client.DefaultTimeout})
	if err != nil {
		return nil, apitypes.HealthResponse{}, false
	}
	probeCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	health, err := cli.Health(probeCtx)
	if err != nil {
		cli.CloseIdleConnections()
		return nil, apitypes.HealthResponse{}, false
	}
	return cli, health, true
}

func removeStaleFilesLocked(paths platform.Paths) {
	for _, p := range []string{paths.DiscoveryPath, paths.TokenPath, paths.SocketPath} {
		if strings.TrimSpace(p) != "" {
			_ = os.Remove(p)
		}
	}
}

func readLockedPID(paths platform.Paths) int {
	if d, err := ReadDiscovery(paths.DiscoveryPath); err == nil && d.PID > 0 {
		return d.PID
	}
	if raw, err := os.ReadFile(paths.LockPath); err == nil {
		if pid, err := strconv.Atoi(strings.TrimSpace(string(raw))); err == nil && pid > 0 {
			return pid
		}
	}
	return 0
}

func readonlyResult(version string, api int) AttachResult {
	return AttachResult{Mode: "ro", Role: "readonly", Health: apitypes.HealthResponse{Version: version, API: api, Role: "readonly", Mode: "ro"}}
}

func needsUpgrade(clientVersion, daemonVersion string) bool {
	cv, dv := strings.TrimSpace(clientVersion), strings.TrimSpace(daemonVersion)
	return cv != "" && dv != "" && CompareSemver(cv, dv) > 0
}

func CompareSemver(a, b string) int {
	pa, pb := parseSemver(a), parseSemver(b)
	for i := 0; i < 3; i++ {
		if pa.nums[i] < pb.nums[i] {
			return -1
		}
		if pa.nums[i] > pb.nums[i] {
			return 1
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

type semver struct {
	nums [3]int
	pre  string
}

func parseSemver(raw string) semver {
	s, _, _ := strings.Cut(strings.TrimPrefix(strings.TrimSpace(raw), "v"), "+")
	core, pre, _ := strings.Cut(s, "-")
	out := semver{pre: pre}
	for i, part := range strings.Split(core, ".") {
		if i < 3 {
			if n, err := strconv.Atoi(part); err == nil && n >= 0 {
				out.nums[i] = n
			}
		}
	}
	return out
}
