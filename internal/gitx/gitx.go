// Package gitx provides bounded, non-interactive git and SSH helpers with
// strict host and remote path validation to prevent argument and shell injection.
package gitx

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

const (
	// DefaultTimeout bounds local git commands so handlers never hang indefinitely.
	DefaultTimeout = 15 * time.Second
	// NetworkTimeout bounds git pull/push and SSH probes.
	NetworkTimeout = 30 * time.Second
)

var (
	// sshHostRe allows safe hostnames/IPs/SSH aliases and explicitly forbids leading '-'.
	sshHostRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,252}$`)
	// remotePathSegRe strictly allows safe path segments without shell metacharacters or spaces.
	remotePathSegRe = regexp.MustCompile(`^[A-Za-z0-9._+-]+$`)
	// gitRefRe validates branch/remote names while forbidding leading '-' and metacharacters.
	gitRefRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/-]{0,254}$`)
	// allowedRemoteGitSubcmds restricts SSH remote git execution to known safe read/ff-pull verbs.
	allowedRemoteGitSubcmds = map[string]struct{}{
		"status":    {},
		"rev-parse": {},
		"pull":      {},
	}
	safeRemoteArgRe = regexp.MustCompile(`^[A-Za-z0-9._/@=+-]+$`)
)

// RepoStatus summarizes local or remote git working tree state using repo-relative paths only.
type RepoStatus struct {
	Branch       string   `json:"branch,omitempty"`
	Head         string   `json:"head,omitempty"`
	Dirty        bool     `json:"dirty"`
	ChangedFiles []string `json:"changed_files,omitempty"`
}

// SyncOptions configures git pull/push without hardcoding remotes or branches.
type SyncOptions struct {
	Remote  string
	Branch  string
	Timeout time.Duration
}

// SyncResult captures the sanitized outcome of a git pull/push operation.
type SyncResult struct {
	OK     bool   `json:"ok"`
	Branch string `json:"branch,omitempty"`
	Head   string `json:"head,omitempty"`
	Note   string `json:"note,omitempty"`
}

// ValidateSSHHost strictly validates an SSH host or Host alias against option injection.
func ValidateSSHHost(host string) error {
	if host == "" {
		return domain.NewError(domain.ErrInvalidArgument, "ssh host must not be empty")
	}
	if strings.HasPrefix(host, "-") {
		return domain.NewError(domain.ErrInvalidArgument, "ssh host must not start with '-'")
	}
	if strings.Contains(host, "..") {
		return domain.NewError(domain.ErrInvalidArgument, "ssh host must not contain '..'")
	}
	if !sshHostRe.MatchString(host) {
		return domain.NewError(domain.ErrInvalidArgument, "ssh host contains disallowed characters")
	}
	return nil
}

// ValidateRemotePath strictly validates a remote repository path against shell metacharacters,
// whitespace, quotes, control bytes, leading '-', and parent traversal ('..').
func ValidateRemotePath(p string) error {
	if p == "" || len(p) > 4096 {
		return domain.NewError(domain.ErrInvalidArgument, "remote path length is invalid")
	}
	if strings.HasPrefix(p, "-") {
		return domain.NewError(domain.ErrInvalidArgument, "remote path must not start with '-'")
	}
	if strings.ContainsAny(p, "\x00\r\n\t \\;|&$`'\"()<>?*[]{}!#~=") {
		return domain.NewError(domain.ErrInvalidArgument, "remote path contains disallowed characters")
	}
	trimmed := strings.TrimPrefix(p, "/")
	trimmed = strings.TrimSuffix(trimmed, "/")
	if trimmed == "" {
		return domain.NewError(domain.ErrInvalidArgument, "remote path must not be root or empty")
	}
	for _, seg := range strings.Split(trimmed, "/") {
		if seg == "" || seg == "." || seg == ".." {
			return domain.NewError(domain.ErrInvalidArgument, "remote path contains invalid segment")
		}
		if !remotePathSegRe.MatchString(seg) {
			return domain.NewError(domain.ErrInvalidArgument, "remote path segment contains disallowed characters")
		}
	}
	return nil
}

// ValidateGitRef validates a git remote name or branch name.
func ValidateGitRef(ref string) error {
	if ref == "" {
		return domain.NewError(domain.ErrInvalidArgument, "git ref must not be empty")
	}
	if strings.HasPrefix(ref, "-") || strings.Contains(ref, "..") || strings.Contains(ref, "@{") || strings.HasSuffix(ref, ".lock") {
		return domain.NewError(domain.ErrInvalidArgument, "git ref is invalid")
	}
	if !gitRefRe.MatchString(ref) {
		return domain.NewError(domain.ErrInvalidArgument, "git ref contains disallowed characters")
	}
	return nil
}

// ValidateRelPath validates a repo-relative path passed to git.
func ValidateRelPath(rel string) error {
	if rel == "" {
		return domain.NewError(domain.ErrInvalidArgument, "relative path must not be empty")
	}
	drivePath := len(rel) >= 2 && rel[1] == ':' && (('A' <= rel[0] && rel[0] <= 'Z') || ('a' <= rel[0] && rel[0] <= 'z'))
	if drivePath || strings.HasPrefix(rel, "-") || strings.HasPrefix(rel, "/") || strings.ContainsAny(rel, "\x00\r\n\\") {
		return domain.NewError(domain.ErrPathDenied, "relative path is invalid")
	}
	for _, seg := range strings.Split(rel, "/") {
		if seg == "" || seg == "." || seg == ".." {
			return domain.NewError(domain.ErrPathDenied, "relative path contains disallowed segment")
		}
	}
	return nil
}

// BuildSSHArgs validates host, remotePath, and gitArgs and builds a safe argv slice for ssh.
// It always includes -o BatchMode=yes -o ConnectTimeout=5 -- <host> and never interpolates
// unvalidated strings into a remote shell command.
func BuildSSHArgs(host, remotePath string, gitArgs ...string) ([]string, error) {
	if err := ValidateSSHHost(host); err != nil {
		return nil, err
	}
	if err := ValidateRemotePath(remotePath); err != nil {
		return nil, err
	}
	if len(gitArgs) == 0 {
		return nil, domain.NewError(domain.ErrInvalidArgument, "remote git subcommand is required")
	}
	if _, ok := allowedRemoteGitSubcmds[gitArgs[0]]; !ok {
		return nil, domain.NewError(domain.ErrInvalidArgument, "remote git subcommand is not allowed")
	}
	for _, a := range gitArgs {
		if !safeRemoteArgRe.MatchString(a) {
			return nil, domain.NewError(domain.ErrInvalidArgument, "remote git argument contains disallowed characters")
		}
	}
	args := []string{
		"-o", "BatchMode=yes",
		"-o", "ConnectTimeout=5",
		"--", host,
		"git", "-C", remotePath,
	}
	args = append(args, gitArgs...)
	return args, nil
}

// ExecBounded executes an external binary with a hard context timeout and non-interactive git env.
func ExecBounded(ctx context.Context, timeout time.Duration, dir, name string, args ...string) ([]byte, []byte, error) {
	if timeout <= 0 {
		timeout = DefaultTimeout
	}
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	cmd := exec.CommandContext(runCtx, name, args...)
	if dir != "" {
		cmd.Dir = dir
	}
	cmd.Env = nonInteractiveGitEnv(os.Environ())
	cmd.WaitDelay = 500 * time.Millisecond

	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	err := cmd.Run()
	if err != nil {
		if errors.Is(runCtx.Err(), context.DeadlineExceeded) {
			return stdout.Bytes(), stderr.Bytes(), domain.WrapError(
				domain.ErrRepoBusy,
				fmt.Sprintf("%s command timed out", filepath.Base(name)),
				context.DeadlineExceeded,
			).WithRetryable(true)
		}
		if errors.Is(runCtx.Err(), context.Canceled) {
			return stdout.Bytes(), stderr.Bytes(), domain.WrapError(
				domain.ErrInternal,
				fmt.Sprintf("%s command cancelled", filepath.Base(name)),
				context.Canceled,
			)
		}
		return stdout.Bytes(), stderr.Bytes(), err
	}
	return stdout.Bytes(), stderr.Bytes(), nil
}

func nonInteractiveGitEnv(base []string) []string {
	out := make([]string, 0, len(base)+3)
	hasSSH := false
	for _, kv := range base {
		switch {
		case strings.HasPrefix(kv, "GIT_TERMINAL_PROMPT="):
			continue
		case strings.HasPrefix(kv, "LC_ALL="):
			continue
		case strings.HasPrefix(kv, "GIT_SSH_COMMAND="):
			hasSSH = true
			out = append(out, kv)
		default:
			out = append(out, kv)
		}
	}
	out = append(out, "GIT_TERMINAL_PROMPT=0", "LC_ALL=C")
	if !hasSSH {
		out = append(out, "GIT_SSH_COMMAND=ssh -o BatchMode=yes -o ConnectTimeout=5")
	}
	return out
}

// IsRepo reports whether repoRoot is inside a git working tree.
func IsRepo(ctx context.Context, repoRoot string) bool {
	if repoRoot == "" {
		return false
	}
	out, _, err := ExecBounded(ctx, 5*time.Second, repoRoot, "git", "rev-parse", "--is-inside-work-tree")
	return err == nil && strings.TrimSpace(string(out)) == "true"
}

// Init initializes a new git repository in repoRoot.
func Init(ctx context.Context, repoRoot string) error {
	_, _, err := ExecBounded(ctx, DefaultTimeout, repoRoot, "git", "init")
	if err != nil {
		if apiErr, ok := domain.AsAPIError(err); ok {
			return apiErr
		}
		return domain.WrapError(domain.ErrInternal, "failed to initialize git repository", err)
	}
	return nil
}

// Status returns the current branch, short HEAD, dirty flag, and changed repo-relative paths.
func Status(ctx context.Context, repoRoot string) (RepoStatus, error) {
	if !IsRepo(ctx, repoRoot) {
		return RepoStatus{}, nil
	}

	var st RepoStatus

	if out, _, err := ExecBounded(ctx, DefaultTimeout, repoRoot, "git", "rev-parse", "--abbrev-ref", "HEAD"); err == nil {
		st.Branch = strings.TrimSpace(string(out))
	} else if out, _, err := ExecBounded(ctx, DefaultTimeout, repoRoot, "git", "symbolic-ref", "--short", "HEAD"); err == nil {
		st.Branch = strings.TrimSpace(string(out))
	}

	if out, _, err := ExecBounded(ctx, DefaultTimeout, repoRoot, "git", "rev-parse", "--short", "HEAD"); err == nil {
		st.Head = strings.TrimSpace(string(out))
	}

	out, _, err := ExecBounded(ctx, DefaultTimeout, repoRoot, "git", "status", "--porcelain=v1", "-uall")
	if err != nil {
		if apiErr, ok := domain.AsAPIError(err); ok {
			return RepoStatus{}, apiErr
		}
		return RepoStatus{}, domain.WrapError(domain.ErrInternal, "failed to inspect git status", err)
	}

	st.ChangedFiles = parsePorcelainPaths(string(out))
	st.Dirty = len(st.ChangedFiles) > 0
	return st, nil
}

// HasDirtyChanges checks whether the git working tree has uncommitted or untracked changes
// under the given repo-relative prefix (e.g. "solutions/image/my-sol").
func HasDirtyChanges(ctx context.Context, repoRoot, relPrefix string) (bool, []string, error) {
	if err := ValidateRelPath(relPrefix); err != nil {
		return false, nil, err
	}
	if !IsRepo(ctx, repoRoot) {
		return false, nil, nil
	}
	out, _, err := ExecBounded(ctx, DefaultTimeout, repoRoot, "git", "status", "--porcelain=v1", "-uall", "--", relPrefix)
	if err != nil {
		if apiErr, ok := domain.AsAPIError(err); ok {
			return false, nil, apiErr
		}
		return false, nil, domain.WrapError(domain.ErrInternal, "failed to check git status for solution", err)
	}
	files := parsePorcelainPaths(string(out))
	return len(files) > 0, files, nil
}

// LastCommitUnix returns the Unix timestamp (seconds) of the last git commit touching relPath.
// Returns (0, false, nil) if the repository is not a git repo or the file has no commit history.
func LastCommitUnix(ctx context.Context, repoRoot, relPath string) (int64, bool, error) {
	if err := ValidateRelPath(relPath); err != nil {
		return 0, false, err
	}
	if !IsRepo(ctx, repoRoot) {
		return 0, false, nil
	}
	out, _, err := ExecBounded(ctx, DefaultTimeout, repoRoot, "git", "log", "-1", "--format=%ct", "--", relPath)
	if err != nil {
		if apiErr, ok := domain.AsAPIError(err); ok {
			return 0, false, apiErr
		}
		// Fresh repos with zero commits return exit 128 on git log.
		return 0, false, nil
	}
	raw := strings.TrimSpace(string(out))
	if raw == "" {
		return 0, false, nil
	}
	ts, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return 0, false, domain.WrapError(domain.ErrInternal, "invalid git commit timestamp", err)
	}
	return ts, true, nil
}

// LastCommitUnixMap scans git history once under relPrefix and returns a map of
// repo-relative slash path -> latest commit Unix timestamp (seconds).
// Returns an empty map cleanly when repoRoot is not a git repo or has no commits.
func LastCommitUnixMap(ctx context.Context, repoRoot, relPrefix string) (map[string]int64, error) {
	result := make(map[string]int64)
	if relPrefix != "" {
		if err := ValidateRelPath(relPrefix); err != nil {
			return nil, err
		}
	}
	if !IsRepo(ctx, repoRoot) {
		return result, nil
	}
	args := []string{"log", "--format=COMMIT:%ct", "--name-only"}
	if relPrefix != "" {
		args = append(args, "--", relPrefix)
	}
	out, _, err := ExecBounded(ctx, DefaultTimeout, repoRoot, "git", args...)
	if err != nil {
		if apiErr, ok := domain.AsAPIError(err); ok {
			return nil, apiErr
		}
		// Fresh repos with zero commits return exit 128 on git log.
		return result, nil
	}
	var curTS int64
	for _, line := range strings.Split(string(out), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "COMMIT:") {
			ts, parseErr := strconv.ParseInt(strings.TrimPrefix(line, "COMMIT:"), 10, 64)
			if parseErr == nil {
				curTS = ts
			}
			continue
		}
		if curTS > 0 {
			rel := filepath.ToSlash(line)
			if _, exists := result[rel]; !exists {
				result[rel] = curTS
			}
		}
	}
	return result, nil
}

// Pull performs a fast-forward-only git pull using the configured upstream or validated remote/branch.
func Pull(ctx context.Context, repoRoot string, opts SyncOptions) (SyncResult, error) {
	args := []string{"pull", "--ff-only"}
	if opts.Remote != "" {
		if err := ValidateGitRef(opts.Remote); err != nil {
			return SyncResult{}, err
		}
		args = append(args, "--", opts.Remote)
		if opts.Branch != "" {
			if err := ValidateGitRef(opts.Branch); err != nil {
				return SyncResult{}, err
			}
			args = append(args, opts.Branch)
		}
	} else if opts.Branch != "" {
		return SyncResult{}, domain.NewError(domain.ErrInvalidArgument, "git branch requires explicit remote")
	}

	timeout := opts.Timeout
	if timeout <= 0 {
		timeout = NetworkTimeout
	}
	_, stderr, err := ExecBounded(ctx, timeout, repoRoot, "git", args...)
	if err != nil {
		if apiErr, ok := domain.AsAPIError(err); ok {
			return SyncResult{}, apiErr
		}
		return SyncResult{}, domain.WrapError(domain.ErrInternal, sanitizeGitError("git pull failed", string(stderr), repoRoot), err)
	}
	st, _ := Status(ctx, repoRoot)
	return SyncResult{OK: true, Branch: st.Branch, Head: st.Head, Note: "pull completed"}, nil
}

// Push pushes the current or specified branch without hardcoding origin/main.
func Push(ctx context.Context, repoRoot string, opts SyncOptions) (SyncResult, error) {
	args := []string{"push"}
	if opts.Remote != "" {
		if err := ValidateGitRef(opts.Remote); err != nil {
			return SyncResult{}, err
		}
		args = append(args, "--", opts.Remote)
		if opts.Branch != "" {
			if err := ValidateGitRef(opts.Branch); err != nil {
				return SyncResult{}, err
			}
			args = append(args, opts.Branch)
		}
	} else if opts.Branch != "" {
		return SyncResult{}, domain.NewError(domain.ErrInvalidArgument, "git branch requires explicit remote")
	}

	timeout := opts.Timeout
	if timeout <= 0 {
		timeout = NetworkTimeout
	}
	_, stderr, err := ExecBounded(ctx, timeout, repoRoot, "git", args...)
	if err != nil {
		if apiErr, ok := domain.AsAPIError(err); ok {
			return SyncResult{}, apiErr
		}
		return SyncResult{}, domain.WrapError(domain.ErrInternal, sanitizeGitError("git push failed", string(stderr), repoRoot), err)
	}
	st, _ := Status(ctx, repoRoot)
	return SyncResult{OK: true, Branch: st.Branch, Head: st.Head, Note: "push completed"}, nil
}

// RemoteStatus queries git status on a validated SSH host and remote path.
func RemoteStatus(ctx context.Context, host, remotePath string) (RepoStatus, error) {
	args, err := BuildSSHArgs(host, remotePath, "status", "--porcelain=v1")
	if err != nil {
		return RepoStatus{}, err
	}
	out, _, err := ExecBounded(ctx, NetworkTimeout, "", "ssh", args...)
	if err != nil {
		if apiErr, ok := domain.AsAPIError(err); ok {
			return RepoStatus{}, apiErr
		}
		return RepoStatus{}, domain.WrapError(domain.ErrInternal, "remote git status failed", err)
	}
	changed := parsePorcelainPaths(string(out))
	return RepoStatus{
		Dirty:        len(changed) > 0,
		ChangedFiles: changed,
	}, nil
}

// RemotePull performs a fast-forward-only git pull on a validated SSH host and remote path.
func RemotePull(ctx context.Context, host, remotePath string) (SyncResult, error) {
	args, err := BuildSSHArgs(host, remotePath, "pull", "--ff-only")
	if err != nil {
		return SyncResult{}, err
	}
	_, _, err = ExecBounded(ctx, NetworkTimeout, "", "ssh", args...)
	if err != nil {
		if apiErr, ok := domain.AsAPIError(err); ok {
			return SyncResult{}, apiErr
		}
		return SyncResult{}, domain.WrapError(domain.ErrInternal, "remote git pull failed", err)
	}
	return SyncResult{OK: true, Note: "remote pull completed"}, nil
}

func parsePorcelainPaths(raw string) []string {
	var files []string
	for _, line := range strings.Split(raw, "\n") {
		if len(line) < 4 {
			continue
		}
		pathPart := strings.TrimSpace(line[3:])
		// Handle rename lines: "old -> new"
		if idx := strings.Index(pathPart, " -> "); idx >= 0 {
			pathPart = pathPart[idx+4:]
		}
		pathPart = strings.Trim(pathPart, `"`)
		if pathPart != "" {
			files = append(files, filepath.ToSlash(pathPart))
		}
	}
	return files
}

func sanitizeGitError(prefix, stderr, repoRoot string) string {
	msg := strings.TrimSpace(stderr)
	if msg == "" {
		return prefix
	}
	// Strip repo root and any resolved symlink root so host paths never leak.
	if repoRoot != "" {
		msg = strings.ReplaceAll(msg, repoRoot, "<repo>")
		if resolved, err := filepath.EvalSymlinks(repoRoot); err == nil && resolved != "" {
			msg = strings.ReplaceAll(msg, resolved, "<repo>")
		}
	}
	// Keep only the first line and cap length.
	if nl := strings.IndexByte(msg, '\n'); nl >= 0 {
		msg = msg[:nl]
	}
	if len(msg) > 200 {
		msg = msg[:200]
	}
	// If any absolute path fragment remains, return generic message.
	if strings.Contains(msg, "/Users/") || strings.Contains(msg, "/home/") || strings.Contains(msg, "/private/") || strings.Contains(msg, "/var/") {
		return prefix
	}
	return prefix + ": " + msg
}
