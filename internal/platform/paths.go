// Package platform resolves cross-platform ${WEFT_DATA} storage paths and
// enforces directory permission invariants (such as 0700 on run/).
package platform

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

const (
	// EnvDataDir overrides the default platform data directory (primarily for test isolation).
	EnvDataDir = "WEFT_DATA"
	appDirName = "weft"
)

// Paths holds all resolved runtime and vault storage locations rooted under DataDir.
type Paths struct {
	DataDir       string
	VaultDir      string
	ObjectsDir    string
	DerivedDir    string
	TmpDir        string
	DBPath        string
	RunDir        string
	LockPath      string
	SocketPath    string
	DiscoveryPath string
	TokenPath     string
	LogsDir       string
}

// DataDir resolves the platform-appropriate ${WEFT_DATA} directory for the
// current host OS and environment.
func DataDir() (string, error) {
	return ResolveDataDir(runtime.GOOS, os.Getenv, os.UserHomeDir)
}

// ResolveDataDir resolves ${WEFT_DATA} using injectable OS, env, and home
// lookups for deterministic cross-platform testing.
//
// Resolution order:
//  1. WEFT_DATA env var (if non-empty after trimming)
//  2. macOS (darwin): ~/Library/Application Support/weft
//  3. Windows: %LOCALAPPDATA%\weft -> %APPDATA%\weft -> ~/AppData/Local/weft
//  4. Linux / other Unix: $XDG_DATA_HOME/weft -> ~/.local/share/weft
func ResolveDataDir(goos string, getenv func(string) string, userHomeDir func() (string, error)) (string, error) {
	if getenv != nil {
		if override := strings.TrimSpace(getenv(EnvDataDir)); override != "" {
			return filepath.Clean(override), nil
		}
	}

	switch goos {
	case "darwin":
		home, err := homeDir(userHomeDir)
		if err != nil {
			return "", err
		}
		return filepath.Join(home, "Library", "Application Support", appDirName), nil

	case "windows":
		if getenv != nil {
			if localAppData := strings.TrimSpace(getenv("LOCALAPPDATA")); localAppData != "" {
				return joinWindows(localAppData, appDirName), nil
			}
			if appData := strings.TrimSpace(getenv("APPDATA")); appData != "" {
				return joinWindows(appData, appDirName), nil
			}
		}
		home, err := homeDir(userHomeDir)
		if err != nil {
			return "", err
		}
		return joinWindows(home, "AppData", "Local", appDirName), nil

	default:
		if getenv != nil {
			if xdg := strings.TrimSpace(getenv("XDG_DATA_HOME")); xdg != "" {
				return filepath.Join(filepath.Clean(xdg), appDirName), nil
			}
		}
		home, err := homeDir(userHomeDir)
		if err != nil {
			return "", err
		}
		return filepath.Join(home, ".local", "share", appDirName), nil
	}
}

// ResolvePaths resolves ${WEFT_DATA} and all derived Vault/daemon subdirectories.
func ResolvePaths() (Paths, error) {
	dataDir, err := DataDir()
	if err != nil {
		return Paths{}, err
	}
	return ResolvePathsFor(dataDir), nil
}

// ResolvePathsFor constructs Paths rooted at the given dataDir.
func ResolvePathsFor(dataDir string) Paths {
	root := filepath.Clean(dataDir)
	vaultDir := filepath.Join(root, "vault")
	runDir := filepath.Join(root, "run")
	return Paths{
		DataDir:       root,
		VaultDir:      vaultDir,
		ObjectsDir:    filepath.Join(vaultDir, "objects"),
		DerivedDir:    filepath.Join(vaultDir, "derived"),
		TmpDir:        filepath.Join(vaultDir, "tmp"),
		DBPath:        filepath.Join(vaultDir, "weft.db"),
		RunDir:        runDir,
		LockPath:      filepath.Join(runDir, "weftd.lock"),
		SocketPath:    filepath.Join(runDir, "weftd.sock"),
		DiscoveryPath: filepath.Join(runDir, "weftd.json"),
		TokenPath:     filepath.Join(runDir, "token"),
		LogsDir:       filepath.Join(root, "logs"),
	}
}

// EnsureDirs creates all directories in p and enforces 0700 permissions on RunDir
// on Unix systems so UDS sockets, lock files, and session tokens stay user-private.
func EnsureDirs(p Paths) error {
	for _, dir := range []string{
		p.DataDir,
		p.VaultDir,
		p.ObjectsDir,
		p.DerivedDir,
		p.TmpDir,
		p.LogsDir,
	} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return fmt.Errorf("create data directory: %w", err)
		}
	}
	if err := os.MkdirAll(p.RunDir, 0o700); err != nil {
		return fmt.Errorf("create run directory: %w", err)
	}
	if runtime.GOOS != "windows" {
		if err := os.Chmod(p.RunDir, 0o700); err != nil {
			return fmt.Errorf("chmod run directory: %w", err)
		}
	}
	return nil
}

func homeDir(userHomeDir func() (string, error)) (string, error) {
	if userHomeDir == nil {
		return "", fmt.Errorf("home directory resolver is nil")
	}
	home, err := userHomeDir()
	if err != nil {
		return "", fmt.Errorf("resolve user home directory: %w", err)
	}
	home = strings.TrimSpace(home)
	if home == "" {
		return "", fmt.Errorf("user home directory is empty")
	}
	return home, nil
}

func joinWindows(parts ...string) string {
	cleaned := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimRight(p, `\/`)
		if p != "" {
			cleaned = append(cleaned, p)
		}
	}
	return strings.Join(cleaned, `\`)
}
