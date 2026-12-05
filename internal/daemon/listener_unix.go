//go:build unix

package daemon

import "github.com/yeisme/weft/internal/platform"

func listenControlPlanePlatform(paths platform.Paths) (*ControlListener, error) {
	ln, err := ListenUDS(paths.SocketPath)
	if err != nil {
		return nil, err
	}
	return &ControlListener{
		Listener:      ln,
		Endpoint:      UnixEndpoint(paths.SocketPath),
		SocketPath:    paths.SocketPath,
		RequiresToken: false,
	}, nil
}
