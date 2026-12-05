package daemon_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/internal/daemon"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/pkg/apitypes"
)

func shortTempDataDir(t *testing.T) string {
	t.Helper()
	// Keep paths compact so macOS 104-byte Unix domain socket sun_path is never exceeded.
	base := "/tmp"
	if runtime.GOOS == "windows" {
		base = ""
	}
	dir, err := os.MkdirTemp(base, "weftd-*")
	if err != nil {
		t.Fatalf("MkdirTemp: %v", err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	return dir
}

func TestFlockSingleLeaderAndDiscovery(t *testing.T) {
	dataDir := t.TempDir()
	paths := platform.ResolvePathsFor(dataDir)
	if err := platform.EnsureDirs(paths); err != nil {
		t.Fatalf("EnsureDirs: %v", err)
	}

	// 1. First leader acquires lock cleanly; second attempt fails with ErrLockHeld.
	lk1, err := daemon.AcquireLock(paths.LockPath)
	if err != nil {
		t.Fatalf("AcquireLock #1: %v", err)
	}
	defer func() { _ = lk1.Release() }()

	if !daemon.IsLocked(paths.LockPath) {
		t.Fatal("IsLocked should report true while lk1 is held")
	}
	if _, err := daemon.AcquireLock(paths.LockPath); !errors.Is(err, daemon.ErrLockHeld) {
		t.Fatalf("AcquireLock #2 err = %v, want ErrLockHeld", err)
	}

	// 2. WriteDiscovery writes 0600 JSON atomically and ReadDiscovery roundtrips it.
	started := time.Now().UTC().Truncate(time.Second)
	want := daemon.Discovery{
		PID:       os.Getpid(),
		Version:   "0.1.0-m1",
		API:       1,
		Endpoint:  "http://127.0.0.1:18990",
		TokenPath: paths.TokenPath,
		StartedAt: started,
	}
	if err := daemon.WriteDiscovery(paths.DiscoveryPath, want); err != nil {
		t.Fatalf("WriteDiscovery: %v", err)
	}
	if err := daemon.WriteTokenFile(paths.TokenPath, "secret-token-123"); err != nil {
		t.Fatalf("WriteTokenFile: %v", err)
	}

	if runtime.GOOS != "windows" {
		info, err := os.Stat(paths.DiscoveryPath)
		if err != nil {
			t.Fatalf("stat discovery: %v", err)
		}
		if perm := info.Mode().Perm(); perm != 0o600 {
			t.Fatalf("weftd.json mode = %04o, want 0600", perm)
		}
	}

	got, err := daemon.ReadDiscovery(paths.DiscoveryPath)
	if err != nil {
		t.Fatalf("ReadDiscovery: %v", err)
	}
	if got.PID != want.PID || got.Version != want.Version || got.API != want.API ||
		got.Endpoint != want.Endpoint || got.TokenPath != want.TokenPath || !got.StartedAt.Equal(want.StartedAt) {
		t.Fatalf("ReadDiscovery mismatch: got %+v, want %+v", got, want)
	}
	tok, err := daemon.ReadTokenFile(paths.TokenPath)
	if err != nil || tok != "secret-token-123" {
		t.Fatalf("ReadTokenFile = (%q, %v), want (secret-token-123, nil)", tok, err)
	}

	// 3. CleanupStale MUST NOT remove discovery while active leader holds lock.
	cleaned, err := daemon.CleanupStale(paths)
	if err != nil {
		t.Fatalf("CleanupStale while locked: %v", err)
	}
	if cleaned {
		t.Fatal("CleanupStale must not clean while lock is held")
	}
	if _, err := os.Stat(paths.DiscoveryPath); err != nil {
		t.Fatalf("weftd.json should still exist while lock is held: %v", err)
	}

	// 4. Release lock -> CleanupStale removes stale weftd.json & token.
	if err := lk1.Release(); err != nil {
		t.Fatalf("Release lk1: %v", err)
	}
	if daemon.IsLocked(paths.LockPath) {
		t.Fatal("IsLocked should report false after Release")
	}

	cleaned, err = daemon.CleanupStale(paths)
	if err != nil {
		t.Fatalf("CleanupStale after release: %v", err)
	}
	if !cleaned {
		t.Fatal("CleanupStale should report cleaned=true for stale discovery")
	}
	if _, err := os.Stat(paths.DiscoveryPath); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("stale weftd.json should be removed, stat err = %v", err)
	}

	// 5. AcquireLeader end-to-end lifecycle.
	leader, err := daemon.AcquireLeader(paths, want, "leader-tok-xyz")
	if err != nil {
		t.Fatalf("AcquireLeader: %v", err)
	}
	if _, err := daemon.AcquireLeader(paths, want, "second"); !errors.Is(err, daemon.ErrLockHeld) {
		t.Fatalf("second AcquireLeader err = %v, want ErrLockHeld", err)
	}
	if err := leader.Close(); err != nil {
		t.Fatalf("leader.Close: %v", err)
	}
	if _, err := os.Stat(paths.DiscoveryPath); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("leader.Close should remove weftd.json, stat err = %v", err)
	}
}

// TestSingleLeaderHelperProcess is invoked as a subprocess by TestSingleLeaderAcrossProcesses.
func TestSingleLeaderHelperProcess(t *testing.T) {
	lockPath := os.Getenv("WEFT_TEST_HELPER_LOCK")
	if lockPath == "" {
		return
	}
	lk, err := daemon.AcquireLock(lockPath)
	if errors.Is(err, daemon.ErrLockHeld) {
		fmt.Println("LOCK_HELD")
		os.Exit(10)
	}
	if err != nil {
		fmt.Printf("LOCK_ERR:%v\n", err)
		os.Exit(11)
	}
	defer func() { _ = lk.Release() }()

	if readyFile := os.Getenv("WEFT_TEST_HELPER_READY"); readyFile != "" {
		_ = os.WriteFile(readyFile, []byte("acquired\n"), 0o600)
	}
	fmt.Println("LOCK_ACQUIRED")

	holdMS := 2500
	if os.Getenv("WEFT_TEST_HELPER_QUICK") == "1" {
		holdMS = 10
	}
	time.Sleep(time.Duration(holdMS) * time.Millisecond)
	os.Exit(0)
}

func TestSingleLeaderAcrossProcesses(t *testing.T) {
	dataDir := t.TempDir()
	paths := platform.ResolvePathsFor(dataDir)
	if err := platform.EnsureDirs(paths); err != nil {
		t.Fatalf("EnsureDirs: %v", err)
	}
	readyFile := filepath.Join(dataDir, "leader.ready")

	// Start subprocess 1 holding weftd.lock.
	cmd1 := exec.Command(os.Args[0], "-test.run=^TestSingleLeaderHelperProcess$")
	cmd1.Env = append(os.Environ(),
		"WEFT_TEST_HELPER_LOCK="+paths.LockPath,
		"WEFT_TEST_HELPER_READY="+readyFile,
	)
	if err := cmd1.Start(); err != nil {
		t.Fatalf("start helper #1: %v", err)
	}
	defer func() {
		if cmd1.Process != nil {
			_ = cmd1.Process.Kill()
			_ = cmd1.Wait()
		}
	}()

	// Wait until subprocess 1 confirms lock acquisition.
	deadline := time.Now().Add(3 * time.Second)
	for {
		if _, err := os.Stat(readyFile); err == nil {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("helper #1 did not acquire lock within timeout")
		}
		time.Sleep(15 * time.Millisecond)
	}

	// Subprocess 2 MUST fail with exit 10 (ErrLockHeld).
	cmd2 := exec.Command(os.Args[0], "-test.run=^TestSingleLeaderHelperProcess$")
	cmd2.Env = append(os.Environ(), "WEFT_TEST_HELPER_LOCK="+paths.LockPath)
	out2, err2 := cmd2.CombinedOutput()
	if err2 == nil {
		t.Fatalf("helper #2 unexpectedly succeeded while helper #1 held lock: %s", string(out2))
	}
	var exitErr *exec.ExitError
	if !errors.As(err2, &exitErr) || exitErr.ExitCode() != 10 {
		t.Fatalf("helper #2 exit = %v, want exit code 10 (LOCK_HELD); output:\n%s", err2, string(out2))
	}

	// Kill subprocess 1 abruptly -> OS kernel releases flock immediately -> subprocess 3 succeeds!
	if err := cmd1.Process.Kill(); err != nil {
		t.Fatalf("kill helper #1: %v", err)
	}
	_ = cmd1.Wait()
	cmd1.Process = nil

	cmd3 := exec.Command(os.Args[0], "-test.run=^TestSingleLeaderHelperProcess$")
	cmd3.Env = append(os.Environ(),
		"WEFT_TEST_HELPER_LOCK="+paths.LockPath,
		"WEFT_TEST_HELPER_QUICK=1",
	)
	out3, err3 := cmd3.CombinedOutput()
	if err3 != nil || !strings.Contains(string(out3), "LOCK_ACQUIRED") {
		t.Fatalf("helper #3 should acquire lock after helper #1 died: err=%v out=%s", err3, string(out3))
	}
}

func TestStaleSocketRecovery(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Unix domain socket permissions & stale socket test runs on unix")
	}
	dataDir := shortTempDataDir(t)
	paths := platform.ResolvePathsFor(dataDir)

	// 1. Bind live listener -> second bind MUST refuse to unlink live socket (ErrSocketInUse).
	live, err := daemon.ListenControlPlane(paths)
	if err != nil {
		t.Fatalf("ListenControlPlane #1: %v", err)
	}
	runInfo, err := os.Stat(paths.RunDir)
	if err != nil || runInfo.Mode().Perm() != 0o700 {
		t.Fatalf("run dir mode = %04o (err=%v), want 0700", runInfo.Mode().Perm(), err)
	}
	sockInfo, err := os.Stat(paths.SocketPath)
	if err != nil || sockInfo.Mode().Perm() != 0o600 {
		t.Fatalf("socket mode = %04o (err=%v), want 0600", sockInfo.Mode().Perm(), err)
	}

	if _, err := daemon.ListenControlPlane(paths); !errors.Is(err, daemon.ErrSocketInUse) {
		t.Fatalf("ListenControlPlane while live err = %v, want ErrSocketInUse", err)
	}

	// 2. Close underlying listener WITHOUT removing socket file (simulating crash / stale socket).
	_ = live.Listener.Close()
	if _, err := os.Stat(paths.SocketPath); errors.Is(err, os.ErrNotExist) {
		// Create a stale file placeholder if Go's unixListener.Close unlinked it on this OS.
		if err := os.WriteFile(paths.SocketPath, nil, 0o600); err != nil {
			t.Fatalf("create stale socket placeholder: %v", err)
		}
	}

	// 3. Recovery bind MUST remove stale socket and serve requests cleanly over UDS.
	recovered, err := daemon.ListenControlPlane(paths)
	if err != nil {
		t.Fatalf("ListenControlPlane recovery failed: %v", err)
	}
	defer recovered.Close()

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/health", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(apitypes.HealthResponse{
			Version: "0.2.0",
			API:     apitypes.APIVersion,
			Role:    "leader",
			Mode:    "rw",
		})
	})
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() { _ = srv.Serve(recovered.Listener) }()
	defer srv.Close()

	cli, err := client.New(client.Options{Endpoint: recovered.Endpoint})
	if err != nil {
		t.Fatalf("client.New: %v", err)
	}
	defer cli.CloseIdleConnections()

	health, err := cli.Health(context.Background())
	if err != nil || health.Version != "0.2.0" {
		t.Fatalf("Health on recovered UDS = (%+v, %v)", health, err)
	}
}

func TestResolveEndpointPriority(t *testing.T) {
	dataDir := t.TempDir()
	paths := platform.ResolvePathsFor(dataDir)
	if err := platform.EnsureDirs(paths); err != nil {
		t.Fatalf("EnsureDirs: %v", err)
	}

	// 1. Default: unix://${WEFT_DATA}/run/weftd.sock
	res, err := daemon.ResolveEndpointWithEnv(dataDir, func(string) string { return "" })
	if err != nil {
		t.Fatalf("ResolveEndpoint default: %v", err)
	}
	if res.Source != daemon.EndpointSourceDefault || res.Endpoint != daemon.UnixEndpoint(paths.SocketPath) {
		t.Fatalf("default endpoint = (%q, %s), want (%q, default)", res.Endpoint, res.Source, daemon.UnixEndpoint(paths.SocketPath))
	}

	// 2. weftd.json overrides default.
	if err := daemon.WriteDiscovery(paths.DiscoveryPath, daemon.Discovery{
		PID:      os.Getpid(),
		Version:  "0.2.0",
		API:      1,
		Endpoint: "http://127.0.0.1:19999",
	}); err != nil {
		t.Fatalf("WriteDiscovery: %v", err)
	}
	res, err = daemon.ResolveEndpointWithEnv(dataDir, func(string) string { return "" })
	if err != nil || res.Source != daemon.EndpointSourceDiscovery || res.Endpoint != "http://127.0.0.1:19999" {
		t.Fatalf("discovery endpoint = (%+v, %v)", res, err)
	}

	// 3. WEFT_ENDPOINT overrides weftd.json.
	res, err = daemon.ResolveEndpointWithEnv(dataDir, func(k string) string {
		if k == daemon.EnvEndpoint {
			return "unix:///tmp/custom-s101.sock"
		}
		return ""
	})
	if err != nil || res.Source != daemon.EndpointSourceEnv || res.Endpoint != "unix:///tmp/custom-s101.sock" {
		t.Fatalf("env endpoint = (%+v, %v)", res, err)
	}
}

type fakeDaemonServer struct {
	leader *daemon.Leader
	ctrl   *daemon.ControlListener
	srv    *http.Server
}

func startFakeDaemon(t *testing.T, paths platform.Paths, version string, api int, activeJobs int, stopOnDrain bool) *fakeDaemonServer {
	t.Helper()
	ctrl, err := daemon.ListenControlPlane(paths)
	if err != nil {
		t.Fatalf("ListenControlPlane: %v", err)
	}
	leader, err := daemon.AcquireLeader(paths, daemon.Discovery{
		PID:      os.Getpid(),
		Version:  version,
		API:      api,
		Endpoint: ctrl.Endpoint,
	}, "")
	if err != nil {
		_ = ctrl.Close()
		t.Fatalf("AcquireLeader: %v", err)
	}

	fd := &fakeDaemonServer{leader: leader, ctrl: ctrl}
	var closeOnce sync.Once
	shutdown := func() {
		closeOnce.Do(func() {
			if fd.srv != nil {
				_ = fd.srv.Close()
			}
			_ = fd.ctrl.Close()
			_ = fd.leader.Close()
		})
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/health", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(apitypes.HealthResponse{
			Version:   version,
			API:       api,
			Role:      "leader",
			Mode:      "rw",
			StartedAt: time.Now().UTC(),
		})
	})
	mux.HandleFunc("POST /api/v1/admin/drain", func(w http.ResponseWriter, _ *http.Request) {
		if activeJobs > 0 {
			_ = json.NewEncoder(w).Encode(apitypes.DrainResponse{
				Draining:   false,
				ActiveJobs: activeJobs,
			})
			return
		}
		_ = json.NewEncoder(w).Encode(apitypes.DrainResponse{
			Draining:   true,
			ActiveJobs: 0,
		})
		if stopOnDrain {
			go func() {
				time.Sleep(20 * time.Millisecond)
				shutdown()
			}()
		}
	})

	fd.srv = &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() { _ = fd.srv.Serve(ctrl.Listener) }()
	t.Cleanup(shutdown)
	return fd
}

func TestAttachOrSpawnHappyPath(t *testing.T) {
	dataDir := shortTempDataDir(t)
	paths := platform.ResolvePathsFor(dataDir)

	var spawnReq daemon.SpawnRequest
	var spawnCalls atomic.Int32

	res, err := daemon.AttachOrSpawn(context.Background(), daemon.AttachOptions{
		DataDir:          dataDir,
		ClientVersion:    "0.2.0",
		ReadinessTimeout: 3 * time.Second,
		Getenv:           func(string) string { return "" },
		Spawner: func(_ context.Context, req daemon.SpawnRequest) error {
			spawnCalls.Add(1)
			spawnReq = req
			// Verify lock was released before spawning!
			if daemon.IsLocked(paths.LockPath) {
				t.Errorf("weftd.lock must be released before calling Spawner")
			}
			go func() {
				time.Sleep(30 * time.Millisecond)
				startFakeDaemon(t, paths, "0.2.0", apitypes.APIVersion, 0, true)
			}()
			return nil
		},
	})
	if err != nil {
		t.Fatalf("AttachOrSpawn: %v", err)
	}
	defer res.Client.CloseIdleConnections()

	if !res.Spawned || res.Mode != "rw" || res.Health.Version != "0.2.0" || spawnCalls.Load() != 1 {
		t.Fatalf("unexpected AttachResult: %+v (spawns=%d)", res, spawnCalls.Load())
	}
	if err := res.RequireWritable(); err != nil {
		t.Fatalf("RequireWritable on rw attach: %v", err)
	}
	if !strings.Contains(strings.Join(spawnReq.Args, " "), "--detach") || !strings.Contains(strings.Join(spawnReq.Args, " "), "--idle-timeout=15m") {
		t.Fatalf("unexpected spawn args: %v", spawnReq.Args)
	}
}

func TestVersionSkewDrain(t *testing.T) {
	t.Run("idle old daemon drains and spawns new version", func(t *testing.T) {
		dataDir := shortTempDataDir(t)
		paths := platform.ResolvePathsFor(dataDir)
		startFakeDaemon(t, paths, "0.1.0-m1", apitypes.APIVersion, 0, true)

		var spawned atomic.Bool
		res, err := daemon.AttachOrSpawn(context.Background(), daemon.AttachOptions{
			DataDir:          dataDir,
			ClientVersion:    "0.2.0",
			ReadinessTimeout: 3 * time.Second,
			LockWaitTimeout:  2 * time.Second,
			Getenv:           func(string) string { return "" },
			Spawner: func(_ context.Context, _ daemon.SpawnRequest) error {
				spawned.Store(true)
				go func() {
					time.Sleep(25 * time.Millisecond)
					startFakeDaemon(t, paths, "0.2.0", apitypes.APIVersion, 0, true)
				}()
				return nil
			},
		})
		if err != nil {
			t.Fatalf("AttachOrSpawn upgrade: %v", err)
		}
		defer res.Client.CloseIdleConnections()

		if !spawned.Load() || !res.Upgraded || !res.Spawned || res.Health.Version != "0.2.0" {
			t.Fatalf("expected upgraded attach to 0.2.0, got %+v", res)
		}
	})

	t.Run("busy old daemon returns DAEMON_BUSY_UPGRADE", func(t *testing.T) {
		dataDir := shortTempDataDir(t)
		paths := platform.ResolvePathsFor(dataDir)
		startFakeDaemon(t, paths, "0.1.0-m1", apitypes.APIVersion, 2, false)

		_, err := daemon.AttachOrSpawn(context.Background(), daemon.AttachOptions{
			DataDir:       dataDir,
			ClientVersion: "0.2.0",
			Getenv:        func(string) string { return "" },
			Spawner: func(_ context.Context, _ daemon.SpawnRequest) error {
				t.Fatal("spawner must NOT run while old daemon is busy")
				return nil
			},
		})
		apiErr, ok := domain.AsAPIError(err)
		if !ok || apiErr.Code != domain.ErrDaemonBusyUpgrade {
			t.Fatalf("err = %v, want DAEMON_BUSY_UPGRADE", err)
		}
	})

	t.Run("incompatible API major version returns DAEMON_VERSION_SKEW", func(t *testing.T) {
		dataDir := shortTempDataDir(t)
		paths := platform.ResolvePathsFor(dataDir)
		startFakeDaemon(t, paths, "0.2.0", apitypes.APIVersion+1, 0, false)

		_, err := daemon.AttachOrSpawn(context.Background(), daemon.AttachOptions{
			DataDir:       dataDir,
			ClientVersion: "0.2.0",
			Getenv:        func(string) string { return "" },
		})
		apiErr, ok := domain.AsAPIError(err)
		if !ok || apiErr.Code != domain.ErrDaemonVersionSkew {
			t.Fatalf("err = %v, want DAEMON_VERSION_SKEW", err)
		}
	})
}

func TestReadonlyFallback(t *testing.T) {
	dataDir := shortTempDataDir(t)
	failSpawner := func(_ context.Context, _ daemon.SpawnRequest) error {
		return errors.New("sandbox forbids exec")
	}

	// 1. AllowReadonly=true degrades cleanly to ro mode; writes fail with DAEMON_REQUIRED.
	res, err := daemon.AttachOrSpawn(context.Background(), daemon.AttachOptions{
		DataDir:       dataDir,
		ClientVersion: "0.2.0",
		AllowReadonly: true,
		Getenv:        func(string) string { return "" },
		Spawner:       failSpawner,
	})
	if err != nil {
		t.Fatalf("AttachOrSpawn readonly fallback err = %v", err)
	}
	if res.Mode != "ro" || res.Role != "readonly" || res.Client != nil {
		t.Fatalf("expected readonly fallback, got %+v", res)
	}
	writeErr := res.RequireWritable()
	apiErr, ok := domain.AsAPIError(writeErr)
	if !ok || apiErr.Code != domain.ErrDaemonRequired {
		t.Fatalf("RequireWritable err = %v, want DAEMON_REQUIRED", writeErr)
	}

	// 2. AllowReadonly=false fails with DAEMON_REQUIRED immediately.
	_, err = daemon.AttachOrSpawn(context.Background(), daemon.AttachOptions{
		DataDir:       dataDir,
		ClientVersion: "0.2.0",
		AllowReadonly: false,
		Getenv:        func(string) string { return "" },
		Spawner:       failSpawner,
	})
	apiErr, ok = domain.AsAPIError(err)
	if !ok || apiErr.Code != domain.ErrDaemonRequired {
		t.Fatalf("strict spawn failure err = %v, want DAEMON_REQUIRED", err)
	}
}

func TestIdleMonitor(t *testing.T) {
	var fired atomic.Bool
	var extJobs atomic.Int32

	mon := daemon.NewIdleMonitor(daemon.IdleMonitorOptions{
		Timeout:       80 * time.Millisecond,
		CheckInterval: 15 * time.Millisecond,
		ActiveJobsFunc: func() int {
			return int(extJobs.Load())
		},
		OnIdle: func() {
			fired.Store(true)
		},
	})
	defer mon.Stop()

	// Hold an active SSE stream and job longer than Timeout -> MUST NOT trigger idle.
	endReq := mon.BeginRequest()
	endSSE := mon.BeginSSE()
	extJobs.Store(1)

	time.Sleep(120 * time.Millisecond)
	if fired.Load() {
		t.Fatal("IdleMonitor fired while request/SSE/job were active")
	}

	// Release everything -> IdleMonitor MUST fire promptly after Timeout.
	endReq()
	endSSE()
	extJobs.Store(0)

	select {
	case <-mon.IdleCh():
	case <-time.After(500 * time.Millisecond):
		t.Fatal("IdleMonitor did not fire after becoming idle")
	}
	if !fired.Load() {
		t.Fatal("OnIdle callback was not invoked")
	}
}
