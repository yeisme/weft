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
	"sync/atomic"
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

type ServerChoice struct {
	Configured bool   `json:"configured"`
	Mode       string `json:"mode"`
	Label      string `json:"label,omitempty"`
	Locked     bool   `json:"locked"`
}

// The desktop process binds one Host and switches its single proxy target.
var desktopServer atomic.Pointer[serverState]

type serverState struct {
	switchMu              sync.Mutex
	mu                    sync.Mutex
	configPath            string
	locked, configured    bool
	mode, label, endpoint string
	token                 string
	localEndpoint         func() (string, string)
	onSwitch              func(endpoint, token string)
}

func newServerState(configDir string, cfg desktopConfig, localEndpoint func() (string, string), onSwitch func(endpoint, token string)) *serverState {
	st := &serverState{
		configPath: filepath.Join(configDir, serverChoiceFile), locked: cfg.endpointLocked,
		mode: serverModeLocal, label: "local", localEndpoint: localEndpoint, onSwitch: onSwitch,
	}
	defer desktopServer.Store(st)
	if st.locked {
		st.configured, st.endpoint, st.mode = true, cfg.endpointOverride, serverModeRemote
		if strings.HasPrefix(cfg.endpointOverride, "unix://") || isLoopbackEndpoint(cfg.endpointOverride) {
			st.mode = serverModeLocal
		}
		return st
	}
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
		st.configured, st.mode, st.label = true, serverModeLocal, "local"
	case serverModeRemote:
		if norm, err := validateControlEndpoint(disk.Endpoint); err == nil {
			st.configured, st.mode, st.endpoint, st.token, st.label = true, serverModeRemote, norm, "", sanitizeLabel(disk.Label, "remote")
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
	return ServerChoice{Configured: s.configured, Mode: s.mode, Label: s.label, Locked: s.locked}
}

func (s *serverState) setTarget(ctx context.Context, mode, rawEndpoint, label string) (ServerChoice, error) {
	return s.setAuthenticatedTarget(ctx, mode, rawEndpoint, label, "")
}
func (s *serverState) setAuthenticatedTarget(ctx context.Context, mode, rawEndpoint, label, token string) (ServerChoice, error) {
	s.switchMu.Lock()
	defer s.switchMu.Unlock()
	if mode == "embedded" {
		mode = serverModeLocal
	}
	if mode == "headless" {
		mode = serverModeRemote
	}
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
		if targetEP == "" {
			return ServerChoice{}, errServerUnreachable
		}
		cleanLabel = "local"
	case serverModeRemote:
		norm, err := validateControlEndpoint(rawEndpoint)
		if err != nil {
			return ServerChoice{}, fmt.Errorf("%w: %v", errInvalidServerEndpoint, err)
		}
		if err := probeRemoteTarget(ctx, norm); err != nil {
			return ServerChoice{}, err
		}
		targetTok = token
		targetEP, cleanLabel = norm, sanitizeLabel(label, "remote")
	default:
		return ServerChoice{}, errInvalidServerEndpoint
	}
	disk := serverChoiceDisk{Mode: mode, Label: cleanLabel}
	if mode == serverModeRemote {
		disk.Endpoint = targetEP
	}
	data, err := json.MarshalIndent(disk, "", "  ")
	if err != nil {
		return ServerChoice{}, err
	}
	if err := writeFile0600Atomic(s.configPath, append(data, '\n')); err != nil {
		return ServerChoice{}, err
	}
	s.mu.Lock()
	s.configured, s.mode, s.endpoint, s.token, s.label = true, mode, targetEP, targetTok, cleanLabel
	onSwitch := s.onSwitch
	s.mu.Unlock()
	if onSwitch != nil && targetEP != "" {
		onSwitch(targetEP, targetTok)
	}
	return s.view(), nil
}

func probeRemoteTarget(ctx context.Context, endpoint string) error {
	cli, err := client.New(client.Options{Endpoint: endpoint, Timeout: serverProbeWait})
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
	return strings.HasPrefix(ep, "http://127.0.0.1") || strings.HasPrefix(ep, "http://localhost") || strings.HasPrefix(ep, "http://[::1]")
}

func sanitizeLabel(raw, fallback string) string {
	s := strings.TrimSpace(raw)
	if s == "" || strings.ContainsAny(s, `/\`) {
		return fallback
	}
	if len(s) > 48 {
		return s[:48]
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
	tmpPath, cleanup := tmp.Name(), true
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
