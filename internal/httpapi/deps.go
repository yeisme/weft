package httpapi

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// DefaultDependencyCheck inspects local toolchain binaries and returns ONLY
// sanitized version and availability metadata. Binary filesystem paths are
// NEVER included in the result (S8).
func DefaultDependencyCheck(ctx context.Context) []DependencyStatus {
	return []DependencyStatus{
		probeRegistryDependency(ctx),
		probePathBinary(ctx, "git", "--version"),
		probePathBinary(ctx, "ssh", "-V"),
	}
}

func probeRegistryDependency(ctx context.Context) DependencyStatus {
	binPath, source := findRegistryBinary()
	if binPath == "" {
		return DependencyStatus{
			Name:   "template-registry",
			Found:  false,
			Source: "missing",
			Detail: "template-registry binary not found",
		}
	}
	ver := runVersionProbe(ctx, binPath, "version")
	if ver == "" {
		ver = runVersionProbe(ctx, binPath, "--version")
	}
	return DependencyStatus{
		Name:    "template-registry",
		Found:   true,
		Version: SanitizeString(ver),
		Source:  source,
	}
}

func findRegistryBinary() (string, string) {
	if exe, err := os.Executable(); err == nil {
		exeDir := filepath.Dir(exe)
		for _, candidate := range []string{
			filepath.Join(exeDir, "..", "Resources", "bin", "template-registry"),
			filepath.Join(exeDir, "template-registry"),
		} {
			if isExecutableFile(candidate) {
				return candidate, "bundled"
			}
		}
	}
	if envBin := strings.TrimSpace(os.Getenv("WEFT_REGISTRY_BIN")); envBin != "" {
		if isExecutableFile(envBin) {
			return envBin, "env"
		}
	}
	if p, err := exec.LookPath("template-registry"); err == nil && p != "" {
		return p, "path"
	}
	return "", "missing"
}

func probePathBinary(ctx context.Context, name string, versionArg string) DependencyStatus {
	binPath, err := exec.LookPath(name)
	if err != nil || binPath == "" {
		return DependencyStatus{
			Name:   name,
			Found:  false,
			Source: "missing",
		}
	}
	ver := runVersionProbe(ctx, binPath, versionArg)
	return DependencyStatus{
		Name:    name,
		Found:   true,
		Version: SanitizeString(ver),
		Source:  "path",
	}
}

func runVersionProbe(ctx context.Context, binPath string, arg string) string {
	probeCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()

	cmd := exec.CommandContext(probeCtx, binPath, arg)
	cmd.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0")
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	if err := cmd.Run(); err != nil && out.Len() == 0 {
		return ""
	}
	line := strings.TrimSpace(out.String())
	if idx := strings.IndexByte(line, '\n'); idx >= 0 {
		line = strings.TrimSpace(line[:idx])
	}
	if len(line) > 160 {
		line = line[:160]
	}
	return line
}

func isExecutableFile(path string) bool {
	info, err := os.Stat(path)
	if err != nil || info.IsDir() {
		return false
	}
	return info.Mode()&0o111 != 0
}
