package pack

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/gitx"
	"github.com/yeisme/weft/internal/vault/cas"
)

const defaultS101Timeout = 2 * time.Minute

var safeRemoteBinRe = regexp.MustCompile(`^[A-Za-z0-9._/-]+$`)

// SSHRunner abstracts SSH command execution with optional stdin streaming so
// PushS101 can be deterministically unit-tested without opening network sockets.
type SSHRunner interface {
	Run(ctx context.Context, args []string, stdin io.Reader) (stdout []byte, stderr []byte, err error)
}

// SSHRunnerFunc adapts a plain function to SSHRunner.
type SSHRunnerFunc func(ctx context.Context, args []string, stdin io.Reader) ([]byte, []byte, error)

// Run invokes f.
func (f SSHRunnerFunc) Run(ctx context.Context, args []string, stdin io.Reader) ([]byte, []byte, error) {
	return f(ctx, args, stdin)
}

// ExecSSHRunner executes the local OpenSSH client with BatchMode enforced and
// hard context deadlines.
type ExecSSHRunner struct {
	SSHBinary string
	Timeout   time.Duration
}

// Run executes ssh with args and streams stdin cleanly.
func (r ExecSSHRunner) Run(ctx context.Context, args []string, stdin io.Reader) ([]byte, []byte, error) {
	bin := strings.TrimSpace(r.SSHBinary)
	if bin == "" {
		bin = "ssh"
	}
	timeout := r.Timeout
	if timeout <= 0 {
		timeout = defaultS101Timeout
	}
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	cmd := exec.CommandContext(runCtx, bin, args...)
	cmd.Stdin = stdin
	cmd.WaitDelay = 500 * time.Millisecond

	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	err := cmd.Run()
	if err != nil {
		if errors.Is(runCtx.Err(), context.DeadlineExceeded) {
			return stdout.Bytes(), stderr.Bytes(), domain.WrapError(domain.ErrRepoBusy, "ssh vault push timed out", context.DeadlineExceeded).WithRetryable(true)
		}
		if errors.Is(runCtx.Err(), context.Canceled) {
			return stdout.Bytes(), stderr.Bytes(), domain.WrapError(domain.ErrInternal, "ssh vault push cancelled", context.Canceled)
		}
		return stdout.Bytes(), stderr.Bytes(), err
	}
	return stdout.Bytes(), stderr.Bytes(), nil
}

// PushOptions configures differential .weftpack push over SSH (e.g. `weft vault push s101`).
type PushOptions struct {
	RemoteHost     string
	RemotePath     string
	RemoteWeftBin  string
	Kit            string
	IncludePrivate bool
	DryRun         bool
	Timeout        time.Duration
	Runner         SSHRunner
}

// PushResult summarizes a differential SSH vault push (strictly path-free).
type PushResult struct {
	RemoteHost         string        `json:"remote_host"`
	Kit                string        `json:"kit,omitempty"`
	DryRun             bool          `json:"dry_run"`
	RemoteKnownBlobs   int           `json:"remote_known_blobs"`
	ExportedAssets     int           `json:"exported_assets"`
	BlobsSent          int           `json:"blobs_sent"`
	BlobsSkippedRemote int           `json:"blobs_skipped_remote"`
	BytesSent          int64         `json:"bytes_sent"`
	RemoteImport       *ImportResult `json:"remote_import,omitempty"`
}

// BuildS101ListBlobsSSHArgs constructs hardened ssh argv for querying the
// remote Vault's existing SHA-256 digest set.
func BuildS101ListBlobsSSHArgs(host, remotePath, remoteBin string) ([]string, error) {
	bin, err := validatePushTargets(host, remotePath, remoteBin)
	if err != nil {
		return nil, err
	}
	return []string{
		"-o", "BatchMode=yes",
		"-o", "ConnectTimeout=5",
		"--", host,
		bin, "vault", "blobs", "--data-dir", remotePath, "--json",
	}, nil
}

// BuildS101ImportSSHArgs constructs hardened ssh argv for streaming a
// differential .weftpack into remote `weft vault import` over stdin.
func BuildS101ImportSSHArgs(host, remotePath, remoteBin string, dryRun bool) ([]string, error) {
	bin, err := validatePushTargets(host, remotePath, remoteBin)
	if err != nil {
		return nil, err
	}
	args := []string{
		"-o", "BatchMode=yes",
		"-o", "ConnectTimeout=5",
		"--", host,
		bin, "vault", "import", "--data-dir", remotePath, "--stdin", "--json",
	}
	if dryRun {
		args = append(args, "--dry-run")
	}
	return args, nil
}

// PushS101 pushes Vault assets and metadata to a remote host over SSH by:
//  1. Validating RemoteHost (gitx.ValidateSSHHost) and RemotePath (gitx.ValidateRemotePath),
//  2. Querying the remote host's existing SHA-256 blob set with BatchMode=yes and `--`,
//  3. Building a differential store-mode .weftpack containing ONLY missing blobs + metadata,
//  4. Streaming that pack over SSH stdin into remote `weft vault import` (NEVER rsyncing live SQLite WAL files).
func (p *Packer) PushS101(ctx context.Context, opts PushOptions) (PushResult, error) {
	if p == nil || p.cas == nil || p.store == nil {
		return PushResult{}, domain.NewError(domain.ErrDaemonRequired, "vault packer is not initialized")
	}

	listArgs, err := BuildS101ListBlobsSSHArgs(opts.RemoteHost, opts.RemotePath, opts.RemoteWeftBin)
	if err != nil {
		return PushResult{}, err
	}
	importArgs, err := BuildS101ImportSSHArgs(opts.RemoteHost, opts.RemotePath, opts.RemoteWeftBin, opts.DryRun)
	if err != nil {
		return PushResult{}, err
	}

	runner := opts.Runner
	if runner == nil {
		runner = ExecSSHRunner{Timeout: opts.Timeout}
	}

	// Step 1: Query remote existing SHA-256 digests.
	listOut, _, err := runner.Run(ctx, listArgs, nil)
	if err != nil {
		if apiErr, ok := domain.AsAPIError(err); ok {
			return PushResult{}, apiErr
		}
		return PushResult{}, domain.WrapError(domain.ErrInternal, "failed to query remote vault blob digests over SSH", err)
	}
	remoteSHAs, err := parseRemoteSHA256Set(listOut)
	if err != nil {
		return PushResult{}, err
	}

	// Step 2: Build differential .weftpack containing ONLY blobs absent on remote.
	tmpDir := os.TempDir()
	if candidate := p.cas.Root(); candidate != "" {
		t := candidate + string(os.PathSeparator) + "tmp"
		if info, statErr := os.Stat(t); statErr == nil && info.IsDir() {
			tmpDir = t
		}
	}
	tmpPack, err := os.CreateTemp(tmpDir, "weftpack-push-*.zip")
	if err != nil {
		return PushResult{}, domain.WrapError(domain.ErrInternal, "failed to create staging diff weftpack", err)
	}
	tmpPath := tmpPack.Name()
	defer func() {
		_ = tmpPack.Close()
		_ = os.Remove(tmpPath)
	}()

	expRes, err := p.ExportToWriter(ctx, tmpPack, ExportOptions{
		Kit:            opts.Kit,
		IncludePrivate: opts.IncludePrivate,
		ExcludeBlobs:   remoteSHAs,
	})
	if err != nil {
		return PushResult{}, err
	}
	if _, err := tmpPack.Seek(0, io.SeekStart); err != nil {
		return PushResult{}, domain.WrapError(domain.ErrInternal, "failed to rewind staging diff weftpack", err)
	}

	// Step 3: Stream diff .weftpack into remote `weft vault import --stdin`.
	importOut, _, err := runner.Run(ctx, importArgs, tmpPack)
	if err != nil {
		if apiErr, ok := domain.AsAPIError(err); ok {
			return PushResult{}, apiErr
		}
		return PushResult{}, domain.WrapError(domain.ErrInternal, "remote vault import over SSH failed", err)
	}

	var remoteImport *ImportResult
	if trimmed := bytes.TrimSpace(importOut); len(trimmed) > 0 && trimmed[0] == '{' {
		var parsed ImportResult
		if json.Unmarshal(trimmed, &parsed) == nil {
			remoteImport = &parsed
		}
	}

	return PushResult{
		RemoteHost:         opts.RemoteHost,
		Kit:                expRes.Kit,
		DryRun:             opts.DryRun,
		RemoteKnownBlobs:   len(remoteSHAs),
		ExportedAssets:     expRes.AssetCount,
		BlobsSent:          expRes.BlobCount,
		BlobsSkippedRemote: expRes.SkippedBlobs,
		BytesSent:          expRes.BytesWritten,
		RemoteImport:       remoteImport,
	}, nil
}

func validatePushTargets(host, remotePath, remoteBin string) (string, error) {
	if err := gitx.ValidateSSHHost(host); err != nil {
		return "", err
	}
	if err := gitx.ValidateRemotePath(remotePath); err != nil {
		return "", err
	}
	bin := strings.TrimSpace(remoteBin)
	if bin == "" {
		bin = "weft"
	}
	if strings.HasPrefix(bin, "-") || strings.Contains(bin, "..") || !safeRemoteBinRe.MatchString(bin) {
		return "", domain.NewError(domain.ErrInvalidArgument, "remote weft binary path contains disallowed characters")
	}
	return bin, nil
}

func parseRemoteSHA256Set(raw []byte) (map[string]struct{}, error) {
	out := make(map[string]struct{})
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return out, nil
	}

	switch trimmed[0] {
	case '[':
		var list []string
		if err := json.Unmarshal(trimmed, &list); err != nil {
			return nil, domain.WrapError(domain.ErrInvalidArgument, "invalid remote blob digest JSON array", err)
		}
		for _, s := range list {
			s = strings.ToLower(strings.TrimSpace(s))
			if cas.IsValidSHA256(s) {
				out[s] = struct{}{}
			}
		}
		return out, nil
	case '{':
		var env struct {
			Blobs  []string `json:"blobs"`
			SHA256 []string `json:"sha256"`
			Items  []string `json:"items"`
		}
		if err := json.Unmarshal(trimmed, &env); err != nil {
			return nil, domain.WrapError(domain.ErrInvalidArgument, "invalid remote blob digest JSON object", err)
		}
		for _, slice := range [][]string{env.Blobs, env.SHA256, env.Items} {
			for _, s := range slice {
				s = strings.ToLower(strings.TrimSpace(s))
				if cas.IsValidSHA256(s) {
					out[s] = struct{}{}
				}
			}
		}
		return out, nil
	default:
		sc := bufio.NewScanner(bytes.NewReader(trimmed))
		for sc.Scan() {
			line := strings.ToLower(strings.TrimSpace(sc.Text()))
			if line == "" {
				continue
			}
			if !cas.IsValidSHA256(line) {
				return nil, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("invalid sha256 digest from remote host: %q", line))
			}
			out[line] = struct{}{}
		}
		return out, nil
	}
}
