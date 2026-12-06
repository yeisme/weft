package gitx

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/domain"
)

type DiffResult = domain.DiffResult
type CommitEntry = domain.CommitEntry
type CommitResult = domain.CommitResult

const defaultDiffBytes = 262144
const metadataLimit = 16 << 20

// Drain stdout after reaching the cap so git can exit normally on large diffs.
type cappedOutput struct {
	buf       bytes.Buffer
	limit     int
	truncated bool
}

func (w *cappedOutput) Write(p []byte) (int, error) {
	n := min(len(p), w.limit-w.buf.Len())
	w.buf.Write(p[:n])
	if n < len(p) {
		w.truncated = true
	}
	return len(p), nil
}

func localGit(ctx context.Context, root string, limit int, args ...string) (*cappedOutput, error) {
	out := &cappedOutput{limit: limit}
	// Use literal pathspecs, even for filenames containing glob syntax. Local API
	// operations must not launch repository-configured hooks or diff viewers.
	argv := []string{"--literal-pathspecs", "--no-optional-locks", "-c", "core.hooksPath=" + os.DevNull, "-c", "core.fsmonitor=false"}
	cmd := exec.CommandContext(ctx, "git", append(argv, args...)...)
	cmd.Dir = root
	cmd.Env = nonInteractiveGitEnv(os.Environ())
	cmd.Stdout = out
	cmd.WaitDelay = 500 * time.Millisecond
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, domain.WrapError(domain.ErrInvalidArgument, "local git "+args[0]+" failed", err)
	}
	return out, nil
}

func gitMetadata(ctx context.Context, root string, args ...string) (string, error) {
	out, err := localGit(ctx, root, metadataLimit, args...)
	if err != nil {
		return "", err
	}
	if out.truncated {
		return "", domain.NewError(domain.ErrPayloadTooLarge, "git metadata exceeds the supported size")
	}
	return out.buf.String(), nil
}

// A registered directory inside a larger worktree must never expose its parent.
func localHead(ctx context.Context, root string) (branch, head string, err error) {
	if root == "" {
		return "", "", domain.NewError(domain.ErrInvalidArgument, "repository root is required")
	}
	prefix, err := gitMetadata(ctx, root, "rev-parse", "--show-prefix")
	if err != nil {
		return "", "", err
	}
	if prefix != "\n" {
		return "", "", domain.NewError(domain.ErrPathDenied, "registered directory must be a git worktree root")
	}
	head, err = gitMetadata(ctx, root, "rev-parse", "--verify", "-q", "HEAD^{commit}")
	if err != nil {
		var exit *exec.ExitError
		if !errors.As(err, &exit) || exit.ExitCode() != 1 {
			return "", "", err
		}
	}
	branch, err = gitMetadata(ctx, root, "symbolic-ref", "-q", "--short", "HEAD")
	if err != nil {
		var exit *exec.ExitError
		if !errors.As(err, &exit) || exit.ExitCode() != 1 {
			return "", "", err
		}
		branch = "HEAD"
	}
	return strings.TrimSpace(branch), strings.TrimSpace(head), nil
}

// --no-renames represents both sides of a move explicitly, including when only
// one side was requested. NUL termination preserves spaces, tabs and quotes.
func workingFiles(ctx context.Context, root string, paths []string) ([]domain.DiffFile, error) {
	args := []string{"status", "--porcelain=v1", "--no-renames", "-z", "-uall", "--"}
	raw, err := gitMetadata(ctx, root, append(args, paths...)...)
	if err != nil {
		return nil, err
	}
	files := []domain.DiffFile{}
	for record := range strings.SplitSeq(strings.TrimSuffix(raw, "\x00"), "\x00") {
		if len(record) < 4 {
			continue
		}
		files = append(files, domain.DiffFile{RelPath: record[3:], Status: record[:2]})
	}
	return files, nil
}

func Diff(ctx context.Context, repoRoot, relPath string, maxBytes int) (DiffResult, error) {
	var paths []string
	if relPath != "" {
		if err := ValidateRelPath(relPath); err != nil {
			return DiffResult{}, err
		}
		paths = []string{relPath}
	}
	ctx, cancel := context.WithTimeout(ctx, DefaultTimeout)
	defer cancel()
	branch, head, err := localHead(ctx, repoRoot)
	if err != nil {
		return DiffResult{}, err
	}
	files, err := workingFiles(ctx, repoRoot, paths)
	if err != nil {
		return DiffResult{}, err
	}
	args := []string{"diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames"}
	base := head
	if base == "" { // Compare both the index and working tree against an empty tree.
		empty, err := gitMetadata(ctx, repoRoot, "hash-object", "-t", "tree", "--stdin")
		if err != nil {
			return DiffResult{}, err
		}
		base = strings.TrimSpace(empty)
	}
	suffix := append([]string{base, "--"}, paths...)
	numstat, err := gitMetadata(ctx, repoRoot, append(append(args, "--numstat", "-z"), suffix...)...)
	if err != nil {
		return DiffResult{}, err
	}
	byPath := make(map[string]int, len(files))
	for i, f := range files {
		byPath[f.RelPath] = i
	}
	for line := range strings.SplitSeq(numstat, "\x00") {
		fields := strings.SplitN(line, "\t", 3)
		if len(fields) != 3 {
			continue
		}
		if i, ok := byPath[fields[2]]; ok {
			files[i].Additions, _ = strconv.Atoi(fields[0])
			files[i].Deletions, _ = strconv.Atoi(fields[1])
		}
	}
	if maxBytes <= 0 {
		maxBytes = defaultDiffBytes
	}
	out, err := localGit(ctx, repoRoot, maxBytes, append(args, suffix...)...)
	if err != nil {
		return DiffResult{}, err
	}
	return DiffResult{Branch: branch, Head: head, Files: files, Diff: out.buf.String(), Truncated: out.truncated}, nil
}

func Log(ctx context.Context, repoRoot, relPath string, limit int) ([]CommitEntry, error) {
	if relPath != "" {
		if err := ValidateRelPath(relPath); err != nil {
			return nil, err
		}
	}
	ctx, cancel := context.WithTimeout(ctx, DefaultTimeout)
	defer cancel()
	_, head, err := localHead(ctx, repoRoot)
	if err != nil {
		return nil, err
	}
	entries := []CommitEntry{}
	if head == "" {
		return entries, nil
	}
	if limit == 0 {
		limit = 20
	}
	limit = max(1, min(50, limit))
	args := []string{"log", "-n", strconv.Itoa(limit), "--no-show-signature", "--name-only", "--no-renames", "-z", "--format=%x00%H%x00%h%x00%an%x00%aI%x00%s", head, "--"}
	if relPath != "" {
		args = append(args, relPath)
	}
	raw, err := gitMetadata(ctx, repoRoot, args...)
	if err != nil {
		return nil, err
	}
	fields := strings.Split(strings.TrimSuffix(raw, "\x00"), "\x00")
	for i := 0; i < len(fields) && raw != ""; {
		if fields[i] != "" || len(fields)-i < 6 {
			return nil, domain.NewError(domain.ErrInternal, "invalid git log record")
		}
		date, err := time.Parse(time.RFC3339, fields[i+4])
		if err != nil {
			return nil, domain.NewError(domain.ErrInternal, "invalid commit timestamp")
		}
		entry := CommitEntry{Hash: fields[i+1], ShortHash: fields[i+2], Author: fields[i+3], AuthoredAt: date, Subject: fields[i+5], Files: []string{}}
		i += 6
		for i < len(fields) && fields[i] != "" {
			name := fields[i]
			if len(entry.Files) == 0 {
				name = strings.TrimPrefix(name, "\n")
			}
			entry.Files = append(entry.Files, name)
			i++
		}
		entries = append(entries, entry)
	}
	return entries, nil
}

func CommitLocal(ctx context.Context, repoRoot, message string, relPaths []string) (CommitResult, error) {
	message = strings.TrimSpace(message)
	if message == "" || utf8.RuneCountInString(message) > 500 || strings.ContainsRune(message, 0) {
		return CommitResult{}, domain.NewError(domain.ErrInvalidArgument, "commit message must contain 1 to 500 characters and no NUL")
	}
	for _, p := range relPaths {
		if err := ValidateRelPath(p); err != nil {
			return CommitResult{}, err
		}
	}
	ctx, cancel := context.WithTimeout(ctx, DefaultTimeout)
	defer cancel()
	branch, _, err := localHead(ctx, repoRoot)
	if err != nil {
		return CommitResult{}, err
	}
	files, err := workingFiles(ctx, repoRoot, relPaths)
	if err != nil {
		return CommitResult{}, err
	}
	if len(files) == 0 {
		return CommitResult{}, domain.NewError(domain.ErrInvalidArgument, "nothing to commit")
	}
	paths := make([]string, 0, len(files))
	stage := make([]string, 0, len(files))
	for _, f := range files {
		if err := ValidateRelPath(f.RelPath); err != nil {
			return CommitResult{}, err
		}
		paths = append(paths, f.RelPath)
		if f.Status != "D " {
			stage = append(stage, f.RelPath)
		}
	}
	if len(stage) > 0 {
		if _, err := gitMetadata(ctx, repoRoot, append([]string{"add", "--"}, stage...)...); err != nil {
			return CommitResult{}, err
		}
	}
	if _, err := gitMetadata(ctx, repoRoot, append([]string{"commit", "--quiet", "-m", message, "--"}, paths...)...); err != nil {
		return CommitResult{}, err
	}
	entries, err := Log(ctx, repoRoot, "", 1)
	if err != nil {
		return CommitResult{}, err
	}
	if len(entries) != 1 {
		return CommitResult{}, domain.NewError(domain.ErrInternal, "unable to read local commit")
	}
	e := entries[0]
	return CommitResult{Branch: branch, CommitHash: e.Hash, ShortHash: e.ShortHash, CommittedFiles: e.Files}, nil
}
