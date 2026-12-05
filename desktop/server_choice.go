package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	serverModeLocal  = "local"
	serverModeRemote = "remote"
	serverChoiceFile = "server.json"
	serverProbeWait  = 3 * time.Second
)

var (
	errInvalidServerEndpoint = errors.New("invalid_endpoint")
	errServerUnreachable     = errors.New("unreachable")
	errServerIncompatible    = errors.New("incompatible_daemon")
	errServerLocked          = errors.New("locked")
)

type serverChoiceDisk struct {
	Mode     string `json:"mode"`
	Endpoint string `json:"endpoint,omitempty"`
	Label    string `json:"label,omitempty"`
}

// ServerChoice describes the active local or remote SSH-UDS proxy target
// (e.g. local weftd.sock or s101 SSH-forwarded unix:// socket) without leaking
// arbitrary sensitive details.
type ServerChoice struct {
	Configured bool   `json:"configured"`
	Mode       string `json:"mode"`
	Label      string `json:"label,omitempty"`
	Locked     bool   `json:"locked"`
}

// serverState manages switching the desktop reverse proxy between the local
// daemon and a remote SSH-UDS target (e.g. s101) persisted in server.json (0600).
type serverState struct {
	mu            sync.Mutex
	configPath    string
	locked        bool
	configured    bool
	mode          string
	label         string
	endpoint      string
	token         string
	localEndpoint func() (string, string)
	onSwitch      func(endpoint, token string)
}

func newServerState(configDir string, cfg desktopConfig, localEndpoint func() (string, string), onSwitch func(endpoint, token string)) *serverState {
	st := &serverState{
		configPath:    filepath.Join(configDir, serverChoiceFile),
		locked:        cfg.endpointLocked,
		mode:          serverModeLocal,
		label:         "local",
		localEndpoint: localEndpoint,
		onSwitch:      onSwitch,
	}

	if st.locked {
		st.configured = true
		st.endpoint = cfg.endpointOverride
		st.mode = serverModeRemote
		if strings.HasPrefix(cfg.endpointOverride, "unix://") || isLoopbackEndpoint(cfg.endpointOverride) {
			st.mode = serverModeLocal
		}
		return st
	}

	// Default to local endpoint first.
	if localEndpoint != nil {
		st.endpoint, st.token = localEndpoint()
	}

	raw, err := os.ReadFile(st.configPath)
	if err != nil {
		return st
	}
	var disk serverChoiceDisk
	if json.Unmarshal(raw, &disk) != nil {
		return st
	}
	switch disk.Mode {
	case serverModeLocal:
		st.configured = true
		st.mode = serverModeLocal
		st.label = "local"
	case serverModeRemote:
		if normalized, err := validateControlEndpoint(disk.Endpoint); err == nil {
			st.configured = true
			st.mode = serverModeRemote
			st.endpoint = normalized
			st.token = ""
			st.label = sanitizeLabel(disk.Label, "remote")
		}
	}
	return st
}

func (s *serverState) currentTarget() (string, string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.mode == serverModeLocal && s.localEndpoint != nil {
		if ep, tok := s.localEndpoint(); ep != "" {
			return ep, tok
		}
	}
	return s.endpoint, s.token
}

func (s *serverState) view() ServerChoice {
	s.mu.Lock()
	defer s.mu.Unlock()
	return ServerChoice{
		Configured: s.configured,
		Mode:       s.mode,
		Label:      s.label,
		Locked:     s.locked,
	}
}

// setTarget validates, probes (for remote targets), atomically persists server.json (0600),
// and applies the new control-plane target to the desktop reverse proxy.
func (s *serverState) setTarget(ctx context.Context, mode, rawEndpoint, label string) (ServerChoice, error) {
	s.mu.Lock()
	locked := s.locked
	s.mu.Unlock()
	if locked {
		return ServerChoice{}, errServerLocked
	}

	var targetEP, targetTok, cleanLabel string
	switch mode {
	case serverModeLocal:
		if s.localEndpoint != nil {
			targetEP, targetTok = s.localEndpoint()
		}
		cleanLabel = "local"
	case serverModeRemote:
		normalized, err := validateControlEndpoint(rawEndpoint)
		if err != nil {
			return ServerChoice{}, fmt.Errorf("%w: %v", errInvalidServerEndpoint, err)
		}
		if err := probeRemoteTarget(ctx, normalized); err != nil {
			return ServerChoice{}, err
		}
		targetEP = normalized
		cleanLabel = sanitizeLabel(label, "remote")
	default:
		return ServerChoice{}, errInvalidServerEndpoint
	}

	disk := serverChoiceDisk{
		Mode:  mode,
		Label: cleanLabel,
	}
	if mode == serverModeRemote {
		disk.Endpoint = targetEP
	}
	data, err := json.MarshalIndent(disk, "", "  ")
	if err != nil {
		return ServerChoice{}, err
	}
	data = append(data, '\n')
	if err := writeFile0600Atomic(s.configPath, data); err != nil {
		return ServerChoice{}, err
	}

	s.mu.Lock()
	s.configured = true
	s.mode = mode
	s.endpoint = targetEP
	s.token = targetTok
	s.label = cleanLabel
	onSwitch := s.onSwitch
	s.mu.Unlock()

	if onSwitch != nil && targetEP != "" {
		onSwitch(targetEP, targetTok)
	}
	return s.view(), nil
}

func probeRemoteTarget(ctx context.Context, endpoint string) error {
	cli, err := client.New(client.Options{
		Endpoint: endpoint,
		Timeout:  serverProbeWait,
	})
	if err != nil {
		return errInvalidServerEndpoint
	}
	defer cli.CloseIdleConnections()

	probeCtx, cancel := context.WithTimeout(ctx, serverProbeWait)
	defer cancel()
	health, err := cli.Health(probeCtx)
	if err != nil {
		return errServerUnreachable
	}
	if health.API != apitypes.APIVersion {
		return errServerIncompatible
	}
	return nil
}

func isLoopbackEndpoint(ep string) bool {
	if strings.HasPrefix(ep, "http://127.0.0.1") || strings.HasPrefix(ep, "http://localhost") || strings.HasPrefix(ep, "http://[::1]") {
		return true
	}
	return false
}

func sanitizeLabel(raw, fallback string) string {
	s := strings.TrimSpace(raw)
	if s == "" || strings.ContainsAny(s, `/\`) {
		return fallback
	}
	if len(s) > 48 {
		s = s[:48]
	}
	return s
}

func writeFile0600Atomic(targetPath string, data []byte) error {
	dir := filepath.Dir(targetPath)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	if runtime.GOOS != "windows" {
		_ = os.Chmod(dir, 0o700)
	}
	tmp, err := os.CreateTemp(dir, ".weft-server-*")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()
	if runtime.GOOS != "windows" {
		if err := tmp.Chmod(0o600); err != nil {
			_ = tmp.Close()
			return err
		}
	}
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpPath, targetPath); err != nil {
		return err
	}
	cleanup = false
	return nil
}
