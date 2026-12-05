package daemon

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// DefaultIdleTimeout is passed to detached weft serve instances spawned on demand.
const DefaultIdleTimeout = 15 * time.Minute

// SpawnRequest describes the detached daemon process to launch.
type SpawnRequest struct {
	BinaryPath  string
	Args        []string
	Env         []string
	DataDir     string
	LogPath     string
	IdleTimeout time.Duration
}

// Spawner launches a detached weft daemon process. It is injectable for unit tests.
type Spawner func(ctx context.Context, req SpawnRequest) error

// DefaultSpawner launches req.BinaryPath detached from the caller's process
// group/session (setsid on Unix) with stdout/stderr redirected to req.LogPath.
// The child daemon binds its own UDS/loopback listener and writes weftd.json
// atomically (avoiding :0 port handoff TOCTOU races).
func DefaultSpawner(_ context.Context, req SpawnRequest) error {
	bin := strings.TrimSpace(req.BinaryPath)
	if bin == "" {
		resolved, err := resolveWeftBinary()
		if err != nil {
			return err
		}
		bin = resolved
	}

	args := req.Args
	if len(args) == 0 {
		idle := req.IdleTimeout
		if idle <= 0 {
			idle = DefaultIdleTimeout
		}
		args = []string{"serve", "--detach", "--idle-timeout=" + idle.String()}
	}

	var logFile *os.File
	if logPath := strings.TrimSpace(req.LogPath); logPath != "" {
		if err := os.MkdirAll(filepath.Dir(logPath), 0o700); err != nil {
			return fmt.Errorf("create daemon log dir: %w", err)
		}
		f, err := os.OpenFile(logPath, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
		if err != nil {
			return fmt.Errorf("open daemon log file: %w", err)
		}
		logFile = f
		defer func() { _ = logFile.Close() }()
	}

	cmd := exec.Command(bin, args...)
	cmd.Stdin = nil
	if logFile != nil {
		cmd.Stdout = logFile
		cmd.Stderr = logFile
	}
	cmd.Env = mergeEnv(os.Environ(), req.Env)
	configureDetachedProc(cmd)

	if err := cmd.Start(); err != nil {
		return fmt.Errorf("start detached weft daemon: %w", err)
	}
	// Release so the daemon outlives the spawning client/desktop process.
	_ = cmd.Process.Release()
	return nil
}

func resolveWeftBinary() (string, error) {
	if envBin := strings.TrimSpace(os.Getenv("WEFT_BIN")); envBin != "" {
		if info, err := os.Stat(envBin); err == nil && !info.IsDir() {
			return envBin, nil
		}
	}
	if exe, err := os.Executable(); err == nil && exe != "" {
		base := strings.ToLower(filepath.Base(exe))
		if base == "weft" || base == "weft.exe" {
			return exe, nil
		}
	}
	p, err := exec.LookPath("weft")
	if err != nil {
		return "", fmt.Errorf("locate weft binary: %w", err)
	}
	return p, nil
}

func mergeEnv(base, overrides []string) []string {
	if len(overrides) == 0 {
		return base
	}
	out := append([]string(nil), base...)
	for _, kv := range overrides {
		k, _, ok := strings.Cut(kv, "=")
		if !ok || k == "" {
			continue
		}
		prefix := k + "="
		replaced := false
		for i, existing := range out {
			if strings.HasPrefix(existing, prefix) {
				out[i] = kv
				replaced = true
				break
			}
		}
		if !replaced {
			out = append(out, kv)
		}
	}
	return out
}
