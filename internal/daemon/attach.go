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

// AttachOptions configures AttachOrSpawn control-plane discovery, version-skew
// drain/upgrade, detached auto-spawn, and read-only fallback.
type AttachOptions struct {
	DataDir          string
	ClientVersion    string
	ExpectedAPI      int
	BinaryPath       string
	IdleTimeout      time.Duration
	HealthTimeout    time.Duration
	ReadinessTimeout time.Duration
	LockWaitTimeout  time.Duration
	AllowReadonly    bool
	NoDaemon         bool
	Spawner          Spawner
	Getenv           func(string) string
}

// AttachResult describes the resolved control-plane connection or readonly fallback.
type AttachResult struct {
	Client    *client.Client
	Health    apitypes.HealthResponse
	Endpoint  string
	Mode      string // "rw" | "ro"
	Role      string // "client" | "readonly"
	Spawned   bool
	Upgraded  bool
	Discovery *Discovery
}

// RequireWritable returns a structured DAEMON_REQUIRED error when the client is
// operating in read-only fallback mode without a live single-writer daemon.
func (r AttachResult) RequireWritable() error {
	if r.Mode == "rw" && r.Client != nil {
		return nil
	}
	return domain.NewError(domain.ErrDaemonRequired, "a running weft daemon is required for write operations")
}

// AttachOrSpawn attaches to a running Weft control-plane daemon, upgrades an
// older idle daemon via POST /api/v1/admin/drain, or spawns a new detached
// `weft serve --detach --idle-timeout=15m` instance and polls readiness up to 5s.
//
// When AllowReadonly is true and spawning is impossible (or NoDaemon is set),
// it degrades cleanly to Mode="ro", Role="readonly" where writes return DAEMON_REQUIRED.
func AttachOrSpawn(ctx context.Context, opts AttachOptions) (AttachResult, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	expectedAPI := opts.ExpectedAPI
	if expectedAPI <= 0 {
		expectedAPI = apitypes.APIVersion
	}
	healthTimeout := opts.HealthTimeout
	if healthTimeout <= 0 {
		healthTimeout = DefaultHealthTimeout
	}
	readinessTimeout := opts.ReadinessTimeout
	if readinessTimeout <= 0 {
		readinessTimeout = DefaultReadinessTimeout
	}
	lockWaitTimeout := opts.LockWaitTimeout
	if lockWaitTimeout <= 0 {
		lockWaitTimeout = DefaultLockWaitTimeout
	}
	idleTimeout := opts.IdleTimeout
	if idleTimeout <= 0 {
		idleTimeout = DefaultIdleTimeout
	}
	spawner := opts.Spawner
	if spawner == nil {
		spawner = DefaultSpawner
	}
	getenv := opts.Getenv
	if getenv == nil {
		getenv = os.Getenv
	}

	if opts.NoDaemon {
		if opts.AllowReadonly {
			return readonlyResult(opts.ClientVersion, expectedAPI), nil
		}
		return AttachResult{}, domain.NewError(domain.ErrDaemonRequired, "daemon disabled via --no-daemon")
	}

	resolved, err := ResolveEndpointWithEnv(opts.DataDir, getenv)
	if err != nil {
		return AttachResult{}, err
	}
	paths := resolved.Paths

	// Step 1: Probe existing endpoint with strict 300ms default timeout.
	if cli, health, ok := probeEndpoint(ctx, resolved.Endpoint, resolved.Token, healthTimeout); ok {
		if health.API != expectedAPI {
			cli.CloseIdleConnections()
			return AttachResult{}, domain.NewError(
				domain.ErrDaemonVersionSkew,
				fmt.Sprintf("daemon API version %d is incompatible with client API version %d", health.API, expectedAPI),
			).WithDetails(map[string]any{
				"daemon_api": health.API,
				"client_api": expectedAPI,
			})
		}

		// Check client > daemon version skew: drain idle daemon & spawn upgraded version.
		if needsUpgrade(opts.ClientVersion, health.Version) {
			return drainAndUpgrade(ctx, cli, resolved, paths, opts, expectedAPI, healthTimeout, readinessTimeout, lockWaitTimeout, idleTimeout, spawner, getenv)
		}

		return AttachResult{
			Client:    cli,
			Health:    health,
			Endpoint:  resolved.Endpoint,
			Mode:      "rw",
			Role:      "client",
			Discovery: resolved.Discovery,
		}, nil
	}

	// If WEFT_ENDPOINT was explicitly forced to a remote/custom address that is
	// unreachable, do not silently spawn a local daemon under a different endpoint.
	if resolved.Source == EndpointSourceEnv {
		if opts.AllowReadonly {
			return readonlyResult(opts.ClientVersion, expectedAPI), nil
		}
		return AttachResult{}, domain.NewError(domain.ErrDaemonUnhealthy, "configured WEFT_ENDPOINT did not respond to health check")
	}

	// Step 2: Health failed -> try acquiring weftd.lock to elect ourselves as spawner.
	if err := platform.EnsureDirs(paths); err != nil {
		if opts.AllowReadonly {
			return readonlyResult(opts.ClientVersion, expectedAPI), nil
		}
		return AttachResult{}, domain.WrapError(domain.ErrDaemonRequired, "failed to prepare daemon runtime directory", err)
	}

	lk, lockErr := AcquireLock(paths.LockPath)
	if errors.Is(lockErr, ErrLockHeld) {
		// Another leader holds the lock (possibly still booting). Wait up to 3s.
		if res, ok, err := waitForReady(ctx, opts.DataDir, getenv, expectedAPI, healthTimeout, lockWaitTimeout); err != nil {
			return AttachResult{}, err
		} else if ok {
			return res, nil
		}
		pid := readLockedPID(paths)
		details := map[string]any{"hint": "run 'weft daemon restart'"}
		if pid > 0 {
			details["pid"] = pid
		}
		return AttachResult{}, domain.NewError(
			domain.ErrDaemonUnhealthy,
			"daemon lock is held but health check failed",
		).WithDetails(details)
	}
	if lockErr != nil {
		if opts.AllowReadonly {
			return readonlyResult(opts.ClientVersion, expectedAPI), nil
		}
		return AttachResult{}, domain.WrapError(domain.ErrDaemonRequired, "unable to acquire daemon lock", lockErr)
	}

	// Clean stale runtime files while holding lock, then release lock BEFORE spawning
	// so the child daemon acquires weftd.lock and binds its own listener cleanly.
	removeStaleFilesLocked(paths)
	_ = lk.Release()

	return spawnAndWait(ctx, paths, opts, expectedAPI, healthTimeout, readinessTimeout, idleTimeout, spawner, getenv, false)
}

func drainAndUpgrade(
	ctx context.Context,
	cli *client.Client,
	resolved ResolvedEndpoint,
	paths platform.Paths,
	opts AttachOptions,
	expectedAPI int,
	healthTimeout, readinessTimeout, lockWaitTimeout, idleTimeout time.Duration,
	spawner Spawner,
	getenv func(string) string,
) (AttachResult, error) {
	drainCtx, cancel := context.WithTimeout(ctx, maxDuration(healthTimeout, 2*time.Second))
	drainResp, err := cli.AdminDrain(drainCtx)
	cancel()
	cli.CloseIdleConnections()

	if err != nil {
		if client.IsCode(err, string(domain.ErrDaemonBusyUpgrade)) {
			return AttachResult{}, domain.NewError(domain.ErrDaemonBusyUpgrade, "daemon has active jobs and cannot upgrade now")
		}
		return AttachResult{}, domain.WrapError(domain.ErrDaemonBusyUpgrade, "failed to drain older daemon for upgrade", err)
	}
	if drainResp.ActiveJobs > 0 || !drainResp.Draining {
		return AttachResult{}, domain.NewError(
			domain.ErrDaemonBusyUpgrade,
			fmt.Sprintf("daemon has %d active job(s); deferring upgrade", drainResp.ActiveJobs),
		).WithDetails(map[string]any{"active_jobs": drainResp.ActiveJobs})
	}

	// Wait for the draining daemon to release weftd.lock.
	lk, err := waitForLockRelease(ctx, paths.LockPath, lockWaitTimeout)
	if err != nil {
		return AttachResult{}, domain.NewError(
			domain.ErrDaemonUnhealthy,
			"draining daemon did not exit in time",
		).WithDetails(map[string]any{"hint": "run 'weft daemon restart'"})
	}
	removeStaleFilesLocked(paths)
	_ = lk.Release()

	return spawnAndWait(ctx, paths, opts, expectedAPI, healthTimeout, readinessTimeout, idleTimeout, spawner, getenv, true)
}

func spawnAndWait(
	ctx context.Context,
	paths platform.Paths,
	opts AttachOptions,
	expectedAPI int,
	healthTimeout, readinessTimeout, idleTimeout time.Duration,
	spawner Spawner,
	getenv func(string) string,
	upgraded bool,
) (AttachResult, error) {
	req := SpawnRequest{
		BinaryPath:  opts.BinaryPath,
		Args:        []string{"serve", "--detach", "--idle-timeout=" + idleTimeout.String()},
		Env:         []string{platform.EnvDataDir + "=" + paths.DataDir},
		DataDir:     paths.DataDir,
		LogPath:     filepath.Join(paths.LogsDir, "weftd.log"),
		IdleTimeout: idleTimeout,
	}

	if err := spawner(ctx, req); err != nil {
		if opts.AllowReadonly {
			return readonlyResult(opts.ClientVersion, expectedAPI), nil
		}
		return AttachResult{}, domain.WrapError(domain.ErrDaemonRequired, "failed to spawn weft daemon", err)
	}

	res, ok, err := waitForReady(ctx, opts.DataDir, getenv, expectedAPI, healthTimeout, readinessTimeout)
	if err != nil {
		return AttachResult{}, err
	}
	if ok {
		res.Spawned = true
		res.Upgraded = upgraded
		return res, nil
	}

	if opts.AllowReadonly {
		return readonlyResult(opts.ClientVersion, expectedAPI), nil
	}
	return AttachResult{}, domain.NewError(domain.ErrDaemonUnhealthy, "spawned daemon did not become ready within timeout")
}

func waitForReady(
	ctx context.Context,
	dataDir string,
	getenv func(string) string,
	expectedAPI int,
	healthTimeout, totalTimeout time.Duration,
) (AttachResult, bool, error) {
	deadline := time.Now().Add(totalTimeout)
	backoff := defaultInitialBackoff

	for {
		resolved, err := ResolveEndpointWithEnv(dataDir, getenv)
		if err == nil {
			if cli, health, ok := probeEndpoint(ctx, resolved.Endpoint, resolved.Token, healthTimeout); ok {
				if health.API != expectedAPI {
					cli.CloseIdleConnections()
					return AttachResult{}, false, domain.NewError(
						domain.ErrDaemonVersionSkew,
						fmt.Sprintf("daemon API version %d is incompatible with client API version %d", health.API, expectedAPI),
					).WithDetails(map[string]any{
						"daemon_api": health.API,
						"client_api": expectedAPI,
					})
				}
				return AttachResult{
					Client:    cli,
					Health:    health,
					Endpoint:  resolved.Endpoint,
					Mode:      "rw",
					Role:      "client",
					Discovery: resolved.Discovery,
				}, true, nil
			}
		}

		remaining := time.Until(deadline)
		if remaining <= 0 {
			return AttachResult{}, false, nil
		}
		sleepDur := backoff
		if sleepDur > remaining {
			sleepDur = remaining
		}
		timer := time.NewTimer(sleepDur)
		select {
		case <-ctx.Done():
			timer.Stop()
			return AttachResult{}, false, ctx.Err()
		case <-timer.C:
		}
		backoff *= 2
		if backoff > defaultMaxBackoff {
			backoff = defaultMaxBackoff
		}
	}
}

func waitForLockRelease(ctx context.Context, lockPath string, timeout time.Duration) (*Lock, error) {
	deadline := time.Now().Add(timeout)
	backoff := defaultInitialBackoff

	for {
		lk, err := AcquireLock(lockPath)
		if err == nil {
			return lk, nil
		}
		if !errors.Is(err, ErrLockHeld) {
			return nil, err
		}
		remaining := time.Until(deadline)
		if remaining <= 0 {
			return nil, ErrLockHeld
		}
		sleepDur := backoff
		if sleepDur > remaining {
			sleepDur = remaining
		}
		timer := time.NewTimer(sleepDur)
		select {
		case <-ctx.Done():
			timer.Stop()
			return nil, ctx.Err()
		case <-timer.C:
		}
		backoff *= 2
		if backoff > defaultMaxBackoff {
			backoff = defaultMaxBackoff
		}
	}
}

func probeEndpoint(ctx context.Context, endpoint, token string, timeout time.Duration) (*client.Client, apitypes.HealthResponse, bool) {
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
	health, err := cli.Health(probeCtx)
	if err != nil {
		cli.CloseIdleConnections()
		return nil, apitypes.HealthResponse{}, false
	}
	return cli, health, true
}

func removeStaleFilesLocked(paths platform.Paths) {
	for _, p := range []string{paths.DiscoveryPath, paths.TokenPath, paths.SocketPath} {
		if strings.TrimSpace(p) == "" {
			continue
		}
		_ = os.Remove(p)
	}
}

func readLockedPID(paths platform.Paths) int {
	if d, err := ReadDiscovery(paths.DiscoveryPath); err == nil && d.PID > 0 {
		return d.PID
	}
	raw, err := os.ReadFile(paths.LockPath)
	if err != nil {
		return 0
	}
	pid, err := strconv.Atoi(strings.TrimSpace(string(raw)))
	if err != nil || pid <= 0 {
		return 0
	}
	return pid
}

func readonlyResult(version string, api int) AttachResult {
	return AttachResult{
		Mode: "ro",
		Role: "readonly",
		Health: apitypes.HealthResponse{
			Version: version,
			API:     api,
			Role:    "readonly",
			Mode:    "ro",
		},
	}
}

func needsUpgrade(clientVersion, daemonVersion string) bool {
	cv := strings.TrimSpace(clientVersion)
	dv := strings.TrimSpace(daemonVersion)
	if cv == "" || dv == "" {
		return false
	}
	return CompareSemver(cv, dv) > 0
}

// CompareSemver compares two semantic versions (with optional leading "v" and
// pre-release suffixes like "0.1.0-m1"). Returns -1 if a < b, 0 if equal, 1 if a > b.
func CompareSemver(a, b string) int {
	pa := parseSemver(a)
	pb := parseSemver(b)
	for i := 0; i < 3; i++ {
		if pa.nums[i] < pb.nums[i] {
			return -1
		}
		if pa.nums[i] > pb.nums[i] {
			return 1
		}
	}
	// Release version > pre-release version of the same major.minor.patch.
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

type semver struct {
	nums [3]int
	pre  string
}

func parseSemver(raw string) semver {
	s := strings.TrimPrefix(strings.TrimSpace(raw), "v")
	if plus := strings.IndexByte(s, '+'); plus >= 0 {
		s = s[:plus]
	}
	var out semver
	if dash := strings.IndexByte(s, '-'); dash >= 0 {
		out.pre = s[dash+1:]
		s = s[:dash]
	}
	parts := strings.Split(s, ".")
	for i := 0; i < len(parts) && i < 3; i++ {
		n, err := strconv.Atoi(parts[i])
		if err == nil && n >= 0 {
			out.nums[i] = n
		}
	}
	return out
}

func maxDuration(a, b time.Duration) time.Duration {
	if a > b {
		return a
	}
	return b
}
