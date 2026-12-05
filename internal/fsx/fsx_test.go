package fsx

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/gitx"
)

func TestAtomicWrite(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "sample.md")

	// Preserve CRLF and exact trailing spaces/bytes without alteration.
	payload := []byte("# Title\r\nLine with trailing spaces  \r\n{{var}}\r\n")
	if err := WriteAtomic(target, payload, 0o600); err != nil {
		t.Fatalf("WriteAtomic failed: %v", err)
	}

	got, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}
	if !bytes.Equal(got, payload) {
		t.Fatalf("bytes mismatch: got %q, want %q", got, payload)
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(target)
		if err != nil {
			t.Fatal(err)
		}
		if info.Mode().Perm() != 0o600 {
			t.Errorf("perm = %o, want 0600", info.Mode().Perm())
		}
	}

	// Ensure no stray .weft-tmp-* files left behind.
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".weft-tmp-") {
			t.Errorf("leftover temp file %q", e.Name())
		}
	}
}

func TestRootJailSymlinkEscape(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("symlink creation requires elevated privileges on Windows")
	}
	root := t.TempDir()
	outside := t.TempDir()

	secretPath := filepath.Join(outside, "secret.txt")
	if err := os.WriteFile(secretPath, []byte("top-secret"), 0o600); err != nil {
		t.Fatal(err)
	}

	// 1. Direct path traversal and syntax attacks.
	syntaxBad := []string{
		"",
		"/etc/passwd",
		"../outside/secret.txt",
		"solutions/../../etc/passwd",
		`solutions\pkg\id\prompts\main.en.md`,
		"solutions/pkg/id/prompts/main.en.md\x00.txt",
		"C:solutions/pkg/id/prompts/main.en.md",
	}
	for _, p := range syntaxBad {
		if _, err := ResolveInRoot(root, p); err == nil {
			t.Errorf("ResolveInRoot(%q) = nil, want PATH_DENIED", p)
		} else if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrPathDenied {
			t.Errorf("ResolveInRoot(%q) err = %v, want PATH_DENIED", p, err)
		}
	}

	// 2. Directory symlink escaping root (non-existent leaf under symlinked dir).
	solDir := filepath.Join(root, "solutions", "image", "escape-beta")
	if err := os.MkdirAll(solDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(solDir, "prompts")); err != nil {
		t.Fatal(err)
	}
	if _, err := ResolveInRoot(root, "solutions/image/escape-beta/prompts/new.md"); err == nil {
		t.Fatal("expected PATH_DENIED for non-existent file inside symlinked escaping directory")
	} else if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrPathDenied {
		t.Fatalf("got %v, want PATH_DENIED", err)
	}

	// 3. Leaf file symlink escaping root.
	docsDir := filepath.Join(solDir, "docs")
	if err := os.MkdirAll(docsDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(secretPath, filepath.Join(docsDir, "leak.md")); err != nil {
		t.Fatal(err)
	}
	if _, err := ResolveInRoot(root, "solutions/image/escape-beta/docs/leak.md"); err == nil {
		t.Fatal("expected PATH_DENIED for symlink leaf pointing outside root")
	} else if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrPathDenied {
		t.Fatalf("got %v, want PATH_DENIED", err)
	}

	// 4. Dangling symlink leaf pointing outside root.
	if err := os.Symlink(filepath.Join(outside, "does-not-exist.md"), filepath.Join(docsDir, "dangling.md")); err != nil {
		t.Fatal(err)
	}
	if _, err := ResolveInRoot(root, "solutions/image/escape-beta/docs/dangling.md"); err == nil {
		t.Fatal("expected PATH_DENIED for dangling symlink leaf")
	} else if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrPathDenied {
		t.Fatalf("got %v, want PATH_DENIED", err)
	}

	// 5. Error message must never leak host root or outside path.
	_, err := ResolveInRoot(root, "solutions/image/escape-beta/docs/leak.md")
	if strings.Contains(err.Error(), root) || strings.Contains(err.Error(), outside) {
		t.Fatalf("error leaked host path: %q", err.Error())
	}
}

func TestHumanFileAllowlist(t *testing.T) {
	root := t.TempDir()
	solDir := filepath.Join(root, "solutions", "image", "demo-beta")
	if err := os.MkdirAll(filepath.Join(solDir, "prompts"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(solDir, "docs"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(solDir, "contracts"), 0o755); err != nil {
		t.Fatal(err)
	}

	promptRel := "solutions/image/demo-beta/prompts/main.en.md"
	orig := []byte("Line 1\r\n* keep bullet\r\n{{subject}}\r\n")
	if err := os.WriteFile(filepath.Join(root, filepath.FromSlash(promptRel)), orig, 0o644); err != nil {
		t.Fatal(err)
	}
	_, origETag := HashBytes(orig)

	// Disallowed metadata files must all fail with METADATA_FILE_READONLY (403).
	readonlyPaths := []string{
		"catalog.json",
		"repository.json",
		"solutions/image/demo-beta/solution.json",
		"solutions/image/demo-beta/contracts/main.en.json",
		"solutions/image/demo-beta/contracts/fixtures/main.en.fixtures.json",
		"solutions/image/demo-beta/tutorials/main.en.json",
		"solutions/image/demo-beta/prompts/main.en.yaml",
		"solutions/image/demo-beta/prompts/sub/nested.md",
		"solutions/image/demo-beta/docs/notes.txt",
		"solutions/image/demo-beta/assets/data.json",
	}
	for _, rel := range readonlyPaths {
		_, err := WriteHumanFile(root, rel, []byte("hack"), origETag)
		if err == nil {
			t.Errorf("WriteHumanFile(%q) succeeded, want METADATA_FILE_READONLY", rel)
			continue
		}
		apiErr, ok := domain.AsAPIError(err)
		if !ok || apiErr.Code != domain.ErrMetadataFileReadonly || apiErr.HTTPStatus() != 403 {
			t.Errorf("WriteHumanFile(%q) = %v, want METADATA_FILE_READONLY (403)", rel, err)
		}
	}

	// Missing If-Match -> 428 PRECONDITION_REQUIRED.
	if _, err := WriteHumanFile(root, promptRel, orig, ""); err == nil {
		t.Fatal("expected 428 PRECONDITION_REQUIRED for empty If-Match")
	} else if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrPreconditionRequired || apiErr.HTTPStatus() != 428 {
		t.Fatalf("got %v, want PRECONDITION_REQUIRED (428)", err)
	}

	// Mismatched If-Match -> 412 REVISION_CONFLICT with details.current.
	if _, err := WriteHumanFile(root, promptRel, orig, `"sha256:0000"`); err == nil {
		t.Fatal("expected 412 REVISION_CONFLICT for mismatched If-Match")
	} else if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrRevisionConflict || apiErr.HTTPStatus() != 412 {
		t.Fatalf("got %v, want REVISION_CONFLICT (412)", err)
	} else if apiErr.Details["current"] != origETag {
		t.Fatalf("details.current = %v, want %q", apiErr.Details["current"], origETag)
	}

	// Matching If-Match writes byte-for-byte losslessly (preserving CRLF & exact bytes).
	updated := []byte("Line 1\r\n* keep bullet\r\n{{subject}} + {{mood}}\r\n")
	fc, err := WriteHumanFile(root, promptRel, updated, origETag)
	if err != nil {
		t.Fatalf("WriteHumanFile valid failed: %v", err)
	}
	diskBytes, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(promptRel)))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(diskBytes, updated) {
		t.Fatalf("disk bytes mismatch: got %q, want %q", diskBytes, updated)
	}
	if fc.ReadOnly {
		t.Error("expected ReadOnly=false for prompt file")
	}

	// Creating docs/template-zh-CN.md with empty-file ETag succeeds.
	docRel := "solutions/image/demo-beta/docs/template-zh-CN.md"
	docBytes := []byte("# 中文审阅稿\n")
	if _, err := WriteHumanFile(root, docRel, docBytes, FormatETag(EmptyFileSHA256)); err != nil {
		t.Fatalf("WriteHumanFile new doc failed: %v", err)
	}
	gotDoc, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(docRel)))
	if err != nil || !bytes.Equal(gotDoc, docBytes) {
		t.Fatalf("doc read mismatch: err=%v got=%q", err, gotDoc)
	}
}

func TestTrashSolutionRefusesDirtyGitAndMovesClean(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not installed")
	}
	ctx := context.Background()
	root := t.TempDir()
	trashDir := filepath.Join(t.TempDir(), "trash")

	if err := gitx.Init(ctx, root); err != nil {
		t.Fatal(err)
	}
	runGit := func(args ...string) {
		t.Helper()
		_, stderr, err := gitx.ExecBounded(ctx, gitx.DefaultTimeout, root, "git", args...)
		if err != nil {
			t.Fatalf("git %v: %v (%s)", args, err, string(stderr))
		}
	}
	runGit("config", "user.email", "test@example.com")
	runGit("config", "user.name", "Weft Test")

	solDir := filepath.Join(root, "solutions", "image", "trash-me-beta")
	if err := os.MkdirAll(filepath.Join(solDir, "prompts"), 0o755); err != nil {
		t.Fatal(err)
	}
	promptPath := filepath.Join(solDir, "prompts", "main.en.md")
	if err := os.WriteFile(promptPath, []byte("clean content\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Untracked/dirty -> MUST refuse!
	if _, err := TrashSolution(ctx, root, "image", "trash-me-beta", trashDir); err == nil {
		t.Fatal("expected TrashSolution to refuse untracked dirty solution")
	} else if apiErr, ok := domain.AsAPIError(err); !ok || apiErr.Code != domain.ErrRevisionConflict {
		t.Fatalf("got %v, want REVISION_CONFLICT", err)
	}

	// Commit it so working tree is clean.
	runGit("add", ".")
	runGit("commit", "-m", "add solution")

	// Modify file -> dirty -> MUST refuse!
	if err := os.WriteFile(promptPath, []byte("modified\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := TrashSolution(ctx, root, "image", "trash-me-beta", trashDir); err == nil {
		t.Fatal("expected TrashSolution to refuse modified dirty solution")
	}

	// Revert to clean -> MUST move to trash!
	runGit("checkout", "--", ".")
	trashName, err := TrashSolution(ctx, root, "image", "trash-me-beta", trashDir)
	if err != nil {
		t.Fatalf("TrashSolution clean failed: %v", err)
	}
	if _, err := os.Stat(solDir); !os.IsNotExist(err) {
		t.Fatalf("expected solution dir removed from repo, stat err=%v", err)
	}
	trashedPrompt := filepath.Join(trashDir, trashName, "prompts", "main.en.md")
	if _, err := os.Stat(trashedPrompt); err != nil {
		t.Fatalf("expected prompt preserved in trash at %s: %v", trashedPrompt, err)
	}
}
