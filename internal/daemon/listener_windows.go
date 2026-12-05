//go:build windows

package daemon

import (
	"errors"
	"fmt"
	"net"

	"github.com/yeisme/weft/internal/platform"
)

func listenControlPlanePlatform(paths platform.Paths) (*ControlListener, error) {
	// Prefer AF_UNIX on Windows 10 1803+; fall back to token-authenticated loopback TCP.
	ln, err := ListenUDS(paths.SocketPath)
	if err == nil {
		return &ControlListener{
			Listener:      ln,
			Endpoint:      UnixEndpoint(paths.SocketPath),
			SocketPath:    paths.SocketPath,
			RequiresToken: false,
		}, nil
	}
	if errors.Is(err, ErrSocketInUse) {
		return nil, err
	}

	tcpLn, tcpErr := net.Listen("tcp", "127.0.0.1:0")
	if tcpErr != nil {
		return nil, fmt.Errorf("AF_UNIX failed (%v) and loopback fallback failed: %w", err, tcpErr)
	}
	return &ControlListener{
		Listener:      tcpLn,
		Endpoint:      "http://" + tcpLn.Addr().String(),
		RequiresToken: true,
	}, nil
}
