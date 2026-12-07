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

const DefaultIdleTimeout = 15 * time.Minute

type SpawnRequest struct {
	BinaryPath, DataDir, LogPath string
	Args, Env                    []string
	IdleTimeout                  time.Duration
}

type Spawner func(ctx context.Context, req SpawnRequest) error

func DefaultSpawner(_ context.Context, req SpawnRequest) error {
	bin := strings.TrimSpace(req.BinaryPath)
	if bin == "" {
		var err error
		if bin, err = resolveWeftBinary(); err != nil {
			return err
		}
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
	if logFile != nil {
		cmd.Stdout, cmd.Stderr = logFile, logFile
	}
	cmd.Env = mergeEnv(os.Environ(), req.Env)
	configureDetachedProc(cmd)
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("start detached weft daemon: %w", err)
	}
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
		if base := strings.ToLower(filepath.Base(exe)); base == "weft" || base == "weft.exe" {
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
		prefix, replaced := k+"=", false
		for i, existing := range out {
			if strings.HasPrefix(existing, prefix) {
				out[i], replaced = kv, true
				break
			}
		}
		if !replaced {
			out = append(out, kv)
		}
	}
	return out
}
