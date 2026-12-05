package platform_test

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/yeisme/weft/internal/platform"
)

func TestResolveDataDirOverride(t *testing.T) {
	env := map[string]string{
		platform.EnvDataDir: "/tmp/custom-weft-data/",
	}
	got, err := platform.ResolveDataDir("darwin", func(k string) string { return env[k] }, func() (string, error) {
		return "/Users/tester", nil
	})
	if err != nil {
		t.Fatalf("ResolveDataDir returned error: %v", err)
	}
	want := filepath.Clean("/tmp/custom-weft-data")
	if got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestResolveDataDirPlatforms(t *testing.T) {
	home := func() (string, error) { return "/home/tester", nil }

	t.Run("darwin", func(t *testing.T) {
		got, err := platform.ResolveDataDir("darwin", func(string) string { return "" }, func() (string, error) {
			return "/Users/tester", nil
		})
		if err != nil {
			t.Fatalf("darwin error: %v", err)
		}
		want := filepath.Join("/Users/tester", "Library", "Application Support", "weft")
		if got != want {
			t.Fatalf("got %q, want %q", got, want)
		}
	})

	t.Run("linux xdg", func(t *testing.T) {
		env := map[string]string{"XDG_DATA_HOME": "/var/lib/xdg"}
		got, err := platform.ResolveDataDir("linux", func(k string) string { return env[k] }, home)
		if err != nil {
			t.Fatalf("linux xdg error: %v", err)
		}
		want := filepath.Join("/var/lib/xdg", "weft")
		if got != want {
			t.Fatalf("got %q, want %q", got, want)
		}
	})

	t.Run("linux default", func(t *testing.T) {
		got, err := platform.ResolveDataDir("linux", func(string) string { return "" }, home)
		if err != nil {
			t.Fatalf("linux default error: %v", err)
		}
		want := filepath.Join("/home/tester", ".local", "share", "weft")
		if got != want {
			t.Fatalf("got %q, want %q", got, want)
		}
	})

	t.Run("windows localappdata", func(t *testing.T) {
		env := map[string]string{"LOCALAPPDATA": `C:\Users\tester\AppData\Local`}
		got, err := platform.ResolveDataDir("windows", func(k string) string { return env[k] }, home)
		if err != nil {
			t.Fatalf("windows error: %v", err)
		}
		want := `C:\Users\tester\AppData\Local\weft`
		if got != want {
			t.Fatalf("got %q, want %q", got, want)
		}
	})

	t.Run("windows appdata fallback", func(t *testing.T) {
		env := map[string]string{"APPDATA": `C:\Users\tester\AppData\Roaming`}
		got, err := platform.ResolveDataDir("windows", func(k string) string { return env[k] }, home)
		if err != nil {
			t.Fatalf("windows appdata error: %v", err)
		}
		want := `C:\Users\tester\AppData\Roaming\weft`
		if got != want {
			t.Fatalf("got %q, want %q", got, want)
		}
	})
}

func TestEnsureDirsPermissions(t *testing.T) {
	tmp := t.TempDir()
	t.Setenv(platform.EnvDataDir, tmp)

	paths, err := platform.ResolvePaths()
	if err != nil {
		t.Fatalf("ResolvePaths: %v", err)
	}
	if err := platform.EnsureDirs(paths); err != nil {
		t.Fatalf("EnsureDirs: %v", err)
	}
	for _, dir := range []string{paths.VaultDir, paths.ObjectsDir, paths.DerivedDir, paths.TmpDir, paths.RunDir, paths.LogsDir} {
		info, err := os.Stat(dir)
		if err != nil {
			t.Fatalf("stat %s: %v", dir, err)
		}
		if !info.IsDir() {
			t.Fatalf("expected directory at %s", dir)
		}
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(paths.RunDir)
		if err != nil {
			t.Fatalf("stat run dir: %v", err)
		}
		if perm := info.Mode().Perm(); perm != 0o700 {
			t.Fatalf("run dir perm = %o, want 0700", perm)
		}
	}
}
