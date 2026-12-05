// Package daemon implements M1 single-writer leader election via OS file locks
// and atomic weftd.json discovery management under ${WEFT_DATA}/run.
package daemon

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"sync"
)

// ErrLockHeld indicates another live Weft writer process already holds weftd.lock.
var ErrLockHeld = errors.New("weft daemon lock is already held by another process")

// Lock represents an exclusive, non-blocking OS file lock on weftd.lock.
// Ownership is governed by the OS kernel and automatically released if the
// holding process exits unexpectedly.
type Lock struct {
	mu   sync.Mutex
	path string
	file *os.File
}

// Path returns the lock file path.
func (l *Lock) Path() string {
	if l == nil {
		return ""
	}
	return l.path
}

// AcquireLock attempts a non-blocking exclusive lock on lockPath.
// Returns ErrLockHeld if another process currently holds the lock.
func AcquireLock(lockPath string) (*Lock, error) {
	if lockPath == "" {
		return nil, fmt.Errorf("lock path is empty")
	}
	dir := filepath.Dir(lockPath)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, fmt.Errorf("create lock directory: %w", err)
	}
	if runtime.GOOS != "windows" {
		_ = os.Chmod(dir, 0o700)
	}

	f, err := os.OpenFile(lockPath, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, fmt.Errorf("open lock file: %w", err)
	}
	if runtime.GOOS != "windows" {
		_ = f.Chmod(0o600)
	}

	if err := lockFileNonBlocking(f); err != nil {
		_ = f.Close()
		return nil, err
	}

	// Best-effort diagnostic PID record inside the locked file (kernel lock is authoritative).
	_ = f.Truncate(0)
	_, _ = f.Seek(0, 0)
	_, _ = fmt.Fprintf(f, "%d\n", os.Getpid())
	_ = f.Sync()

	return &Lock{
		path: lockPath,
		file: f,
	}, nil
}

// Release unlocks and closes the underlying OS file handle. It is safe to call
// more than once.
func (l *Lock) Release() error {
	if l == nil {
		return nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.file == nil {
		return nil
	}
	f := l.file
	l.file = nil
	unlockErr := unlockFile(f)
	closeErr := f.Close()
	if unlockErr != nil {
		return unlockErr
	}
	return closeErr
}

// IsLocked probes whether lockPath is currently held by an active leader.
func IsLocked(lockPath string) bool {
	if _, err := os.Stat(lockPath); errors.Is(err, os.ErrNotExist) {
		return false
	}
	lk, err := AcquireLock(lockPath)
	if errors.Is(err, ErrLockHeld) {
		return true
	}
	if err != nil {
		return false
	}
	_ = lk.Release()
	return false
}
