package gitx

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

func TestRemotePathRejectsMetachar(t *testing.T) {
	bad := []string{
		"",
		"/",
		"-oProxyCommand=id",
		"/tmp; id",
		"/tmp|cat /etc/passwd",
		"/tmp&whoami",
		"/tmp/$(id)",
		"/tmp/`id`",
		"/tmp/'quoted'",
		`/tmp/"quoted"`,
		"/tmp/with space",
		"/tmp/with\nnewline",
		"/tmp/with\rreturn",
		"/tmp/with\x00nul",
		"/tmp/../etc/passwd",
		"../escape",
		`/tmp\windows`,
		"/tmp/glob*",
		"/tmp/sub(shell)",
		"/tmp/redir>out",
		"/tmp/tilde~user",
	}
	for _, p := range bad {
		if err := ValidateRemotePath(p); err == nil {
			t.Errorf("ValidateRemotePath(%q) = nil, want error", p)
		} else if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrInvalidArgument {
			t.Errorf("ValidateRemotePath(%q) error = %v, want INVALID_ARGUMENT", p, err)
		}
	}

	good := []string{
		"/srv/repos/weft",
		"/home/alice/yeisme-prompt-templates",
		"workspace/repo_v1.2+beta",
	}
	for _, p := range good {
		if err := ValidateRemotePath(p); err != nil {
			t.Errorf("ValidateRemotePath(%q) unexpected error: %v", p, err)
		}
	}
}

func TestSSHHostRejectsLeadingDash(t *testing.T) {
	bad := []string{
		"",
		"-oProxyCommand=touch /tmp/pwn",
		"-oProxyCommand=id",
		"--",
		"-v",
		"user@host",
		"host name",
		"host;id",
		"host..name",
		"host/path",
		"host\nname",
	}
	for _, h := range bad {
		if err := ValidateSSHHost(h); err == nil {
			t.Errorf("ValidateSSHHost(%q) = nil, want error", h)
		}
		if _, err := BuildSSHArgs(h, "/srv/repo", "status", "--porcelain=v1"); err == nil {
			t.Errorf("BuildSSHArgs(%q, ...) = nil, want error", h)
		}
	}

	args, err := BuildSSHArgs("build-box_01.internal", "/srv/repos/prompts", "status", "--porcelain=v1")
	if err != nil {
		t.Fatalf("BuildSSHArgs valid failed: %v", err)
	}
	joined := strings.Join(args, " ")
	if !strings.Contains(joined, "-o BatchMode=yes -o ConnectTimeout=5 -- build-box_01.internal git -C /srv/repos/prompts status --porcelain=v1") {
		t.Fatalf("unexpected ssh argv: %q", joined)
	}
}

func TestExecTimeout(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("sleep helper test uses unix sleep")
	}
	start := time.Now()
	_, _, err := ExecBounded(context.Background(), 120*time.Millisecond, "", "sleep", "5")
	elapsed := time.Since(start)
	if err == nil {
		t.Fatal("expected timeout error from slow subprocess, got nil")
	}
	if elapsed > 2*time.Second {
		t.Fatalf("ExecBounded took %v, expected prompt termination near 120ms", elapsed)
	}
	apiErr, ok := domain.AsAPIError(err)
	if !ok {
		t.Fatalf("expected *domain.APIError, got %T (%v)", err, err)
	}
	if !apiErr.Retryable {
		t.Errorf("timeout error should be retryable: %+v", apiErr)
	}
}

func TestGitStatusAndLastCommitUnix(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not installed")
	}
	dir := t.TempDir()
	ctx := context.Background()
	if err := Init(ctx, dir); err != nil {
		t.Fatalf("Init: %v", err)
	}
	runGit := func(args ...string) {
		t.Helper()
		_, stderr, err := ExecBounded(ctx, DefaultTimeout, dir, "git", args...)
		if err != nil {
			t.Fatalf("git %v failed: %v (%s)", args, err, string(stderr))
		}
	}
	runGit("config", "user.email", "test@example.com")
	runGit("config", "user.name", "Weft Test")

	rel := "solutions/demo/hello-beta/prompts/main.en.md"
	full := filepath.Join(dir, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(full, []byte("hello {{name}}\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	dirty, files, err := HasDirtyChanges(ctx, dir, "solutions/demo/hello-beta")
	if err != nil {
		t.Fatalf("HasDirtyChanges: %v", err)
	}
	if !dirty || len(files) != 1 || files[0] != rel {
		t.Fatalf("expected dirty file %q, got dirty=%v files=%v", rel, dirty, files)
	}

	runGit("add", ".")
	runGit("commit", "-m", "initial")

	st, err := Status(ctx, dir)
	if err != nil {
		t.Fatalf("Status: %v", err)
	}
	if st.Dirty || st.Head == "" || st.Branch == "" {
		t.Fatalf("expected clean repo with head and branch, got %+v", st)
	}

	ts, found, err := LastCommitUnix(ctx, dir, rel)
	if err != nil {
		t.Fatalf("LastCommitUnix: %v", err)
	}
	if !found || ts <= 0 {
		t.Fatalf("expected commit timestamp > 0, got found=%v ts=%d", found, ts)
	}

	_, foundMissing, err := LastCommitUnix(ctx, dir, "solutions/demo/hello-beta/docs/template-zh-CN.md")
	if err != nil {
		t.Fatalf("LastCommitUnix missing: %v", err)
	}
	if foundMissing {
		t.Fatal("expected found=false for untracked file")
	}
}
