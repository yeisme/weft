package daemon

import (
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/platform"
)

// ErrSocketInUse indicates a live daemon is already accepting connections on weftd.sock.
var ErrSocketInUse = errors.New("weft daemon socket is already in use by a live process")

// ControlListener holds the bound control-plane listener (Unix Domain Socket on
// Unix and Win10+, or a token-authenticated loopback TCP fallback on Windows).
type ControlListener struct {
	Listener      net.Listener
	Endpoint      string
	SocketPath    string
	RequiresToken bool
}

// Close closes the underlying listener and removes the socket file if owned.
func (c *ControlListener) Close() error {
	if c == nil {
		return nil
	}
	var firstErr error
	if c.Listener != nil {
		if err := c.Listener.Close(); err != nil && !errors.Is(err, net.ErrClosed) {
			firstErr = err
		}
	}
	if c.SocketPath != "" {
		if err := os.Remove(c.SocketPath); err != nil && !errors.Is(err, os.ErrNotExist) && firstErr == nil {
			firstErr = err
		}
	}
	return firstErr
}

// UnixEndpoint formats a socket filesystem path as a unix:// control-plane endpoint.
func UnixEndpoint(socketPath string) string {
	return "unix://" + filepath.ToSlash(filepath.Clean(socketPath))
}

// ListenControlPlane binds the daemon control-plane listener under paths.RunDir
// (0700 dir, 0600 socket). On Unix it always binds UDS with stale-socket
// detection and safe recovery. On Windows it attempts AF_UNIX first and falls
// back to loopback TCP (127.0.0.1:0) requiring a bearer token if AF_UNIX is
// unavailable.
func ListenControlPlane(paths platform.Paths) (*ControlListener, error) {
	if err := platform.EnsureDirs(paths); err != nil {
		return nil, err
	}
	return listenControlPlanePlatform(paths)
}

// ListenUDS binds a Unix Domain Socket at socketPath with 0700 parent directory
// and 0600 socket permissions, safely recovering stale sockets while refusing
// to unlink a live active socket.
func ListenUDS(socketPath string) (net.Listener, error) {
	socketPath = strings.TrimSpace(socketPath)
	if socketPath == "" {
		return nil, fmt.Errorf("socket path is empty")
	}

	dir := filepath.Dir(socketPath)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, fmt.Errorf("create socket directory: %w", err)
	}
	if runtime.GOOS != "windows" {
		if err := os.Chmod(dir, 0o700); err != nil {
			return nil, fmt.Errorf("chmod socket directory: %w", err)
		}
	}

	if err := prepareSocketPath(socketPath); err != nil {
		return nil, err
	}

	ln, err := net.Listen("unix", socketPath)
	if err != nil {
		return nil, fmt.Errorf("listen unix socket: %w", err)
	}
	if runtime.GOOS != "windows" {
		if err := os.Chmod(socketPath, 0o600); err != nil {
			_ = ln.Close()
			_ = os.Remove(socketPath)
			return nil, fmt.Errorf("chmod unix socket: %w", err)
		}
	}
	return ln, nil
}

// prepareSocketPath checks if socketPath already exists:
//   - If a live process answers DialTimeout("unix", socketPath), returns ErrSocketInUse.
//   - If the entry is a directory, returns an error rather than removing it.
//   - If the socket is stale/unresponsive, removes it so net.Listen can bind cleanly.
func prepareSocketPath(socketPath string) error {
	info, err := os.Lstat(socketPath)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("stat existing socket: %w", err)
	}
	if info.IsDir() {
		return fmt.Errorf("socket path is a directory")
	}

	// Probe whether a live daemon is currently listening on this socket.
	if conn, dialErr := net.DialTimeout("unix", socketPath, 200*time.Millisecond); dialErr == nil {
		_ = conn.Close()
		return ErrSocketInUse
	}

	if err := os.Remove(socketPath); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("remove stale socket: %w", err)
	}
	return nil
}
