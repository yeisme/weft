package daemon_test

import (
	"errors"
	"os"
	"runtime"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/daemon"
	"github.com/yeisme/weft/internal/platform"
)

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
