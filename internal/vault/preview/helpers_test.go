package preview

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/vault/format"
)

func writeZip(t *testing.T, entries map[string][]byte) string {
	t.Helper()
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	for name, data := range entries {
		f, err := w.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.Write(data); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	p := filepath.Join(t.TempDir(), "object")
	if err := os.WriteFile(p, buf.Bytes(), 0o444); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestBagStopsAtItsAllowance(t *testing.T) {
	b, err := openBag(writeZip(t, map[string][]byte{"a.xml": []byte("hello"), "bomb": make([]byte, 5<<20), "dir/": nil}))
	if err != nil {
		t.Fatal(err)
	}
	defer b.close()
	if got, err := b.read("a.xml", 100); err != nil || string(got) != "hello" {
		t.Fatalf("read = %q, %v", got, err)
	}
	if got, err := b.read("missing", 100); err != nil || got != nil {
		t.Fatalf("missing = %q, %v", got, err)
	}
	if _, err := b.read("bomb", 1<<20); !errors.Is(err, errTooMuch) {
		t.Fatalf("entry above its limit = %v", err)
	}
	b.left = 3
	if _, err := b.read("a.xml", 100); !errors.Is(err, errTooMuch) {
		t.Fatalf("empty allowance = %v", err)
	}
	if len(b.names) != 2 {
		t.Fatalf("names = %q", b.names)
	}
}

func TestToolGetsItsOwnFolderAndATimeLimit(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses sh")
	}
	obj := filepath.Join(t.TempDir(), "object")
	if err := os.WriteFile(obj, []byte("content"), 0o444); err != nil {
		t.Fatal(err)
	}
	png, _ := format.ByID("png")
	src := Source{Path: obj, Name: "../../evil name;rm.PNG", Format: png}
	m := New(Options{TempDir: t.TempDir(), Timeout: 300 * time.Millisecond})
	var seen bench
	err := m.withTool(context.Background(), "sh", src,
		func(b bench) []string { return []string{"-c", `cat "$1" > out; env`, "sh", b.In} },
		func(b bench, said []byte) error {
			seen = b
			got, _ := os.ReadFile(filepath.Join(b.Dir, "out"))
			if string(got) != "content" || filepath.Base(b.In) != "file.png" {
				t.Errorf("tool saw %q as %q", got, b.In)
			}
			if strings.Contains(string(said), "WEFT") || !strings.Contains(string(said), "TMPDIR="+b.Dir) {
				t.Errorf("environment: %s", said)
			}
			return nil
		})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(seen.Dir); !os.IsNotExist(err) {
		t.Fatalf("folder left behind: %v", err)
	}
	started := time.Now()
	err = m.withTool(context.Background(), "sh", src, func(bench) []string { return []string{"-c", "sleep 30 & sleep 30"} }, nil)
	if !errors.Is(err, errToolTimeout) || time.Since(started) > 5*time.Second {
		t.Fatalf("slow tool = %v after %v", err, time.Since(started))
	}
	m.opt.NoTools = true
	if err := m.withTool(context.Background(), "sh", src, nil, nil); !errors.Is(err, errNoTool) {
		t.Fatalf("tools switched off = %v", err)
	}
}

func TestQuickLookHoldsUpNobody(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses sh")
	}
	dir := t.TempDir()
	stuck := filepath.Join(dir, "stuck")
	if err := os.WriteFile(stuck, []byte("#!/bin/sh\nsleep 30\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	obj := filepath.Join(dir, "object")
	if err := os.WriteFile(obj, []byte("content"), 0o444); err != nil {
		t.Fatal(err)
	}
	m := New(Options{TempDir: t.TempDir(), Timeout: 700 * time.Millisecond, Look: func(name string) (string, error) {
		if name == quickLook {
			return stuck, nil
		}
		return "/bin/sh", nil
	}})
	png, _ := format.ByID("png")
	src := Source{Path: obj, Name: "a.png", Format: png}
	results := make(chan error, 2)
	for range 2 {
		go func() {
			results <- m.withTool(context.Background(), quickLook, src, func(bench) []string { return nil }, nil)
		}()
	}
	time.Sleep(100 * time.Millisecond)
	started := time.Now()
	if err := m.withTool(context.Background(), "sips", src, func(bench) []string { return []string{"-c", "true"} }, func(bench, []byte) error { return nil }); err != nil {
		t.Fatal(err)
	}
	if waited := time.Since(started); waited > 400*time.Millisecond {
		t.Errorf("another tool waited %v for Quick Look", waited)
	}
	for range 2 {
		if err := <-results; !errors.Is(err, errToolTimeout) {
			t.Errorf("stuck Quick Look = %v", err)
		}
	}
}
