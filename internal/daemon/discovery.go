package daemon

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/platform"
)

// Discovery describes the active Weft control-plane daemon written atomically
// to ${WEFT_DATA}/run/weftd.json (0600, local machine only — never served over HTTP).
type Discovery struct {
	PID       int       `json:"pid"`
	Version   string    `json:"version"`
	API       int       `json:"api"`
	Endpoint  string    `json:"endpoint"`
	TokenPath string    `json:"token_path,omitempty"`
	StartedAt time.Time `json:"started_at"`
}

// WriteDiscovery atomically writes d to discoveryPath with 0600 permissions.
func WriteDiscovery(discoveryPath string, d Discovery) error {
	if strings.TrimSpace(discoveryPath) == "" {
		return fmt.Errorf("discovery path is empty")
	}
	if d.PID <= 0 {
		d.PID = os.Getpid()
	}
	if strings.TrimSpace(d.Endpoint) == "" {
		return fmt.Errorf("discovery endpoint is required")
	}
	if d.API <= 0 {
		return fmt.Errorf("discovery api version must be positive")
	}
	if d.StartedAt.IsZero() {
		d.StartedAt = time.Now().UTC()
	}

	raw, err := json.MarshalIndent(d, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal discovery: %w", err)
	}
	raw = append(raw, '\n')
	return writeFileAtomic0600(discoveryPath, raw)
}

// ReadDiscovery loads and validates weftd.json from discoveryPath.
func ReadDiscovery(discoveryPath string) (Discovery, error) {
	raw, err := os.ReadFile(discoveryPath)
	if err != nil {
		return Discovery{}, err
	}
	var d Discovery
	if err := json.Unmarshal(raw, &d); err != nil {
		return Discovery{}, fmt.Errorf("parse discovery: %w", err)
	}
	if strings.TrimSpace(d.Endpoint) == "" || d.API <= 0 {
		return Discovery{}, fmt.Errorf("invalid discovery payload")
	}
	return d, nil
}

// RemoveDiscovery removes discoveryPath if it exists.
func RemoveDiscovery(discoveryPath string) error {
	err := os.Remove(discoveryPath)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

// WriteTokenFile atomically stores the local API bearer token with 0600 mode.
func WriteTokenFile(tokenPath, token string) error {
	token = strings.TrimSpace(token)
	if strings.TrimSpace(tokenPath) == "" || token == "" {
		return fmt.Errorf("token path and token value are required")
	}
	return writeFileAtomic0600(tokenPath, []byte(token+"\n"))
}

// ReadTokenFile reads and trims the local API token file.
func ReadTokenFile(tokenPath string) (string, error) {
	raw, err := os.ReadFile(tokenPath)
	if err != nil {
		return "", err
	}
	tok := strings.TrimSpace(string(raw))
	if tok == "" {
		return "", fmt.Errorf("token file is empty")
	}
	return tok, nil
}

// CleanupStale removes stale weftd.json, token, and socket files ONLY if no
// live leader currently holds weftd.lock. Returns true if any stale file was removed.
func CleanupStale(paths platform.Paths) (bool, error) {
	// If run dir doesn't exist yet, nothing can be stale.
	if _, err := os.Stat(paths.RunDir); errors.Is(err, os.ErrNotExist) {
		return false, nil
	}

	lk, err := AcquireLock(paths.LockPath)
	if errors.Is(err, ErrLockHeld) {
		// Active leader owns the run files; leave them intact.
		return false, nil
	}
	if err != nil {
		return false, err
	}
	defer func() { _ = lk.Release() }()

	cleaned := false
	for _, p := range []string{paths.DiscoveryPath, paths.TokenPath, paths.SocketPath} {
		if strings.TrimSpace(p) == "" {
			continue
		}
		if err := os.Remove(p); err == nil {
			cleaned = true
		} else if !errors.Is(err, os.ErrNotExist) {
			return cleaned, fmt.Errorf("remove stale runtime file: %w", err)
		}
	}
	return cleaned, nil
}

// Leader holds the active single-writer lock and its published discovery files.
type Leader struct {
	lock      *Lock
	paths     platform.Paths
	discovery Discovery
	hasToken  bool
}

// AcquireLeader ensures runtime directories exist, acquires weftd.lock, writes
// the optional token file, and publishes weftd.json atomically.
func AcquireLeader(paths platform.Paths, d Discovery, apiToken string) (*Leader, error) {
	if err := platform.EnsureDirs(paths); err != nil {
		return nil, err
	}
	lk, err := AcquireLock(paths.LockPath)
	if err != nil {
		return nil, err
	}
	return PublishLeader(lk, paths, d, apiToken)
}

// PublishLeader publishes the optional token file and weftd.json atomically
// using an already-acquired exclusive weftd.lock. If publishing fails, lk is
// released cleanly.
func PublishLeader(lk *Lock, paths platform.Paths, d Discovery, apiToken string) (*Leader, error) {
	if lk == nil {
		return nil, fmt.Errorf("leader lock is required")
	}

	hasToken := false
	if strings.TrimSpace(apiToken) != "" {
		if err := WriteTokenFile(paths.TokenPath, apiToken); err != nil {
			_ = lk.Release()
			return nil, err
		}
		d.TokenPath = paths.TokenPath
		hasToken = true
	}

	if d.PID <= 0 {
		d.PID = os.Getpid()
	}
	if d.StartedAt.IsZero() {
		d.StartedAt = time.Now().UTC()
	}
	if err := WriteDiscovery(paths.DiscoveryPath, d); err != nil {
		if hasToken {
			_ = os.Remove(paths.TokenPath)
		}
		_ = lk.Release()
		return nil, err
	}

	return &Leader{
		lock:      lk,
		paths:     paths,
		discovery: d,
		hasToken:  hasToken,
	}, nil
}

// Discovery returns the published Discovery metadata for this leader.
func (l *Leader) Discovery() Discovery {
	return l.discovery
}

// Close removes discovery/token runtime files and releases the leader lock.
func (l *Leader) Close() error {
	if l == nil {
		return nil
	}
	var firstErr error
	if err := RemoveDiscovery(l.paths.DiscoveryPath); err != nil && firstErr == nil {
		firstErr = err
	}
	if l.hasToken {
		if err := os.Remove(l.paths.TokenPath); err != nil && !errors.Is(err, os.ErrNotExist) && firstErr == nil {
			firstErr = err
		}
	}
	if err := l.lock.Release(); err != nil && firstErr == nil {
		firstErr = err
	}
	return firstErr
}

func writeFileAtomic0600(targetPath string, data []byte) error {
	dir := filepath.Dir(targetPath)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return fmt.Errorf("create runtime directory: %w", err)
	}
	if runtime.GOOS != "windows" {
		_ = os.Chmod(dir, 0o700)
	}

	tmp, err := os.CreateTemp(dir, ".weft-tmp-*")
	if err != nil {
		return fmt.Errorf("create temp file: %w", err)
	}
	tmpPath := tmp.Name()
	cleanupTmp := true
	defer func() {
		if cleanupTmp {
			_ = os.Remove(tmpPath)
		}
	}()

	if runtime.GOOS != "windows" {
		if err := tmp.Chmod(0o600); err != nil {
			_ = tmp.Close()
			return fmt.Errorf("chmod temp file: %w", err)
		}
	}
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("write temp file: %w", err)
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("sync temp file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temp file: %w", err)
	}
	if err := os.Rename(tmpPath, targetPath); err != nil {
		return fmt.Errorf("atomic rename: %w", err)
	}
	cleanupTmp = false
	return nil
}
