// Package fsx provides atomic file writes, strict symlink-aware root jails,
// human-file write allowlisting (prompts/*.md and docs/*.md only), If-Match
// optimistic locking, and dirty-tree-guarded solution trashing.
package fsx

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/gitx"
	"github.com/yeisme/weft/internal/platform"
)

const (
	// EmptyFileSHA256 is the SHA-256 hex digest of an empty byte slice.
	EmptyFileSHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
	// MaxHumanFileBytes caps directly edited markdown files at 2 MiB (matching promptrepo).
	MaxHumanFileBytes = 2 << 20
)

var (
	// safeIdentRe matches valid package_id and solution id directory names.
	safeIdentRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]*$`)
	// safeMarkdownFileRe matches direct markdown filenames inside prompts/ or docs/.
	safeMarkdownFileRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]*\.md$`)
)

// FormatETag formats a hex sha256 digest into the canonical quoted HTTP ETag.
func FormatETag(shaHex string) string {
	shaHex = strings.TrimPrefix(shaHex, "sha256:")
	return fmt.Sprintf(`"sha256:%s"`, shaHex)
}

// HashBytes returns ("sha256:<hex>", `"sha256:<hex>"`) for data.
func HashBytes(data []byte) (digest string, etag string) {
	sum := sha256.Sum256(data)
	hexStr := hex.EncodeToString(sum[:])
	return "sha256:" + hexStr, FormatETag(hexStr)
}

// WriteAtomic writes data verbatim to path via a temp file in the same directory,
// setting perm, fsyncing, closing, and atomically renaming into place.
func WriteAtomic(path string, data []byte, perm os.FileMode) error {
	if path == "" {
		return domain.NewError(domain.ErrInvalidArgument, "target path is empty")
	}
	dir := filepath.Dir(path)
	tmp, err := os.CreateTemp(dir, ".weft-tmp-*")
	if err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to create temp file", err)
	}
	tmpPath := tmp.Name()
	committed := false
	defer func() {
		if !committed {
			_ = tmp.Close()
			_ = os.Remove(tmpPath)
		}
	}()

	if perm == 0 {
		perm = 0o644
	}
	if err := tmp.Chmod(perm); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to set file permissions", err)
	}
	if len(data) > 0 {
		n, err := tmp.Write(data)
		if err != nil {
			return domain.WrapError(domain.ErrInternal, "failed to write temp file", err)
		}
		if n != len(data) {
			return domain.WrapError(domain.ErrInternal, "short write on temp file", io.ErrShortWrite)
		}
	}
	if err := tmp.Sync(); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to sync temp file", err)
	}
	if err := tmp.Close(); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to close temp file", err)
	}
	if err := os.Rename(tmpPath, path); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to rename temp file", err)
	}
	committed = true
	return nil
}

// ResolveInRoot validates rel as a strictly repo-relative path inside root,
// rejecting absolute paths, "..", backslashes, NUL bytes, and symlink escapes
// by evaluating symlinks on both root and the longest existing ancestor (plus
// refusing any dangling symlink leaf or intermediate symlink outside root).
func ResolveInRoot(root, rel string) (string, error) {
	if strings.TrimSpace(root) == "" {
		return "", domain.NewError(domain.ErrPathDenied, "repository root is empty")
	}
	cleanRel, err := validateRelPathSyntax(rel)
	if err != nil {
		return "", err
	}

	absRoot, err := filepath.Abs(root)
	if err != nil {
		return "", domain.WrapError(domain.ErrPathDenied, "failed to resolve repository root", err)
	}
	evalRoot, err := filepath.EvalSymlinks(absRoot)
	if err != nil {
		return "", domain.WrapError(domain.ErrPathDenied, "repository root is not accessible", err)
	}
	rootInfo, err := os.Stat(evalRoot)
	if err != nil || !rootInfo.IsDir() {
		return "", domain.NewError(domain.ErrPathDenied, "repository root is not a directory")
	}

	parts := strings.Split(cleanRel, "/")
	cur := evalRoot
	var remaining []string

	for i, part := range parts {
		next := filepath.Join(cur, part)
		info, err := os.Lstat(next)
		if err != nil {
			if errors.Is(err, os.ErrNotExist) {
				remaining = parts[i:]
				break
			}
			return "", domain.WrapError(domain.ErrPathDenied, "path is not accessible", err)
		}

		// If this existing component is a symlink (including a dangling symlink),
		// resolve it and enforce that it stays strictly inside evalRoot.
		if info.Mode()&os.ModeSymlink != 0 {
			resolved, evalErr := filepath.EvalSymlinks(next)
			if evalErr != nil {
				// Dangling or unreadable symlink inside root: fail closed.
				return "", domain.NewError(domain.ErrPathDenied, "symlink target escapes or does not exist")
			}
			if !isWithinRoot(evalRoot, resolved) {
				return "", domain.NewError(domain.ErrPathDenied, "path escapes repository root via symlink")
			}
			cur = resolved
			continue
		}

		resolved, evalErr := filepath.EvalSymlinks(next)
		if evalErr != nil || !isWithinRoot(evalRoot, resolved) {
			return "", domain.NewError(domain.ErrPathDenied, "path escapes repository root")
		}
		cur = resolved
	}

	if !isWithinRoot(evalRoot, cur) {
		return "", domain.NewError(domain.ErrPathDenied, "path escapes repository root")
	}

	finalPath := cur
	for _, part := range remaining {
		finalPath = filepath.Join(finalPath, part)
	}
	if !isWithinRoot(evalRoot, finalPath) {
		return "", domain.NewError(domain.ErrPathDenied, "resolved path escapes repository root")
	}
	return finalPath, nil
}

// IsAllowedHumanFile reports whether a repo-relative path matches strictly:
//   - solutions/<pkg>/<id>/prompts/<name>.md
//   - solutions/<pkg>/<id>/docs/<name>.md
func IsAllowedHumanFile(repoRel string) bool {
	clean, err := validateRelPathSyntax(repoRel)
	if err != nil {
		return false
	}
	parts := strings.Split(clean, "/")
	if len(parts) != 5 {
		return false
	}
	if parts[0] != "solutions" {
		return false
	}
	if !safeIdentRe.MatchString(parts[1]) || !safeIdentRe.MatchString(parts[2]) {
		return false
	}
	if parts[3] != "prompts" && parts[3] != "docs" {
		return false
	}
	return safeMarkdownFileRe.MatchString(parts[4])
}

// IsAllowedSolutionHumanRelPath reports whether a solution-relative path matches
// prompts/<name>.md or docs/<name>.md.
func IsAllowedSolutionHumanRelPath(solRel string) bool {
	clean, err := validateRelPathSyntax(solRel)
	if err != nil {
		return false
	}
	parts := strings.Split(clean, "/")
	if len(parts) != 2 {
		return false
	}
	if parts[0] != "prompts" && parts[0] != "docs" {
		return false
	}
	return safeMarkdownFileRe.MatchString(parts[1])
}

// WriteHumanFile atomically writes content (byte-for-byte lossless) to a whitelisted
// human-authored file under root (`solutions/<pkg>/<id>/prompts/*.md` or
// `solutions/<pkg>/<id>/docs/*.md`).
//
// Security and concurrency invariants:
//   - Rejects path traversal / symlink escapes with PATH_DENIED (403).
//   - Rejects any non-whitelisted path (solution.json, contracts/*, catalog.json, etc.)
//     with METADATA_FILE_READONLY (403).
//   - Requires non-empty ifMatchETag -> PRECONDITION_REQUIRED (428).
//   - Rejects stale ETag -> REVISION_CONFLICT (412) with details.current.
func WriteHumanFile(root, rel string, content []byte, ifMatchETag string) (domain.FileContent, error) {
	if len(content) > MaxHumanFileBytes {
		return domain.FileContent{}, domain.NewError(domain.ErrPayloadTooLarge, "file exceeds 2 MiB limit")
	}

	// Enforce root jail first so traversal/symlink attacks always return PATH_DENIED.
	resolvedPath, err := ResolveInRoot(root, rel)
	if err != nil {
		return domain.FileContent{}, err
	}
	cleanRel, _ := validateRelPathSyntax(rel)

	// Enforce strict human-file write allowlist.
	if !IsAllowedHumanFile(cleanRel) {
		return domain.FileContent{}, domain.NewError(
			domain.ErrMetadataFileReadonly,
			"direct writes are restricted to prompts/*.md and docs/*.md; use template-registry for metadata",
		)
	}

	wantETag := normalizeIfMatch(ifMatchETag)
	if wantETag == "" {
		return domain.FileContent{}, domain.NewError(domain.ErrPreconditionRequired, "If-Match header is required for file writes")
	}

	// Ensure the solution directory exists.
	parts := strings.Split(cleanRel, "/")
	solRelDir := strings.Join(parts[:3], "/")
	solAbsDir, err := ResolveInRoot(root, solRelDir)
	if err != nil {
		return domain.FileContent{}, err
	}
	if st, err := os.Stat(solAbsDir); err != nil || !st.IsDir() {
		return domain.FileContent{}, domain.NewError(domain.ErrNotFound, "solution directory not found")
	}

	var currentETag string
	var perm os.FileMode = 0o644

	info, statErr := os.Lstat(resolvedPath)
	switch {
	case statErr == nil:
		if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
			return domain.FileContent{}, domain.NewError(domain.ErrPathDenied, "target must be a regular file")
		}
		perm = info.Mode().Perm()
		if perm == 0 {
			perm = 0o644
		}
		existing, readErr := os.ReadFile(resolvedPath)
		if readErr != nil {
			return domain.FileContent{}, domain.WrapError(domain.ErrInternal, "failed to read existing file", readErr)
		}
		_, currentETag = HashBytes(existing)
		if wantETag != currentETag {
			return domain.FileContent{}, domain.NewError(domain.ErrRevisionConflict, "file has changed since last read").
				WithDetails(map[string]any{"current": currentETag})
		}
	case errors.Is(statErr, os.ErrNotExist):
		// Allow creating a new file inside prompts/ or docs/ only when caller explicitly
		// asserts the empty-file precondition ETag.
		emptyETag := FormatETag(EmptyFileSHA256)
		if wantETag != emptyETag {
			return domain.FileContent{}, domain.NewError(domain.ErrRevisionConflict, "file does not exist on disk").
				WithDetails(map[string]any{"current": ""})
		}
		parentDir := filepath.Dir(resolvedPath)
		if err := os.MkdirAll(parentDir, 0o755); err != nil {
			return domain.FileContent{}, domain.WrapError(domain.ErrInternal, "failed to create target directory", err)
		}
		// Re-verify parent inside root after MkdirAll.
		if _, err := ResolveInRoot(root, cleanRel); err != nil {
			return domain.FileContent{}, err
		}
	default:
		return domain.FileContent{}, domain.WrapError(domain.ErrInternal, "failed to inspect target file", statErr)
	}

	if err := WriteAtomic(resolvedPath, content, perm); err != nil {
		return domain.FileContent{}, err
	}

	digest, etag := HashBytes(content)
	return domain.FileContent{
		RelPath:  cleanRel,
		Content:  string(content),
		SHA256:   digest,
		ETag:     etag,
		ReadOnly: false,
	}, nil
}

// ReadSolutionFile reads a bounded, root-jailed file inside root and marks ReadOnly
// based on whether it is in the human-editable allowlist.
func ReadSolutionFile(root, rel string) (domain.FileContent, error) {
	resolvedPath, err := ResolveInRoot(root, rel)
	if err != nil {
		return domain.FileContent{}, err
	}
	cleanRel, _ := validateRelPathSyntax(rel)

	info, err := os.Lstat(resolvedPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return domain.FileContent{}, domain.NewError(domain.ErrNotFound, "file not found")
		}
		return domain.FileContent{}, domain.WrapError(domain.ErrInternal, "failed to stat file", err)
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return domain.FileContent{}, domain.NewError(domain.ErrPathDenied, "target must be a regular file")
	}
	if info.Size() > MaxHumanFileBytes {
		return domain.FileContent{}, domain.NewError(domain.ErrPayloadTooLarge, "file exceeds 2 MiB limit")
	}
	data, err := os.ReadFile(resolvedPath)
	if err != nil {
		return domain.FileContent{}, domain.WrapError(domain.ErrInternal, "failed to read file", err)
	}
	digest, etag := HashBytes(data)
	return domain.FileContent{
		RelPath:  cleanRel,
		Content:  string(data),
		SHA256:   digest,
		ETag:     etag,
		ReadOnly: !IsAllowedHumanFile(cleanRel),
	}, nil
}

// TrashSolution moves solutions/<pkg>/<id> into ${WEFT_DATA}/trash/... (or an explicit
// trashBaseDir if provided) instead of deleting with os.RemoveAll.
// It refuses if the git working tree contains uncommitted or untracked changes under
// that solution directory.
func TrashSolution(ctx context.Context, root, pkg, id string, trashBaseDir ...string) (string, error) {
	if !safeIdentRe.MatchString(pkg) || !safeIdentRe.MatchString(id) {
		return "", domain.NewError(domain.ErrInvalidArgument, "invalid solution package or id")
	}
	solRelDir := "solutions/" + pkg + "/" + id
	solAbsDir, err := ResolveInRoot(root, solRelDir)
	if err != nil {
		return "", err
	}
	info, err := os.Lstat(solAbsDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", domain.NewError(domain.ErrNotFound, "solution directory not found")
		}
		return "", domain.WrapError(domain.ErrInternal, "failed to inspect solution directory", err)
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
		return "", domain.NewError(domain.ErrPathDenied, "solution path must be a regular directory")
	}

	dirty, dirtyFiles, err := gitx.HasDirtyChanges(ctx, root, solRelDir)
	if err != nil {
		return "", err
	}
	if dirty {
		return "", domain.NewError(
			domain.ErrRevisionConflict,
			"solution has uncommitted git changes; commit or discard changes before deleting",
		).WithDetails(map[string]any{"dirty_files": dirtyFiles})
	}

	trashRoot := ""
	if len(trashBaseDir) > 0 && strings.TrimSpace(trashBaseDir[0]) != "" {
		trashRoot = filepath.Clean(trashBaseDir[0])
	} else {
		dataDir, err := platform.DataDir()
		if err != nil {
			return "", domain.WrapError(domain.ErrInternal, "failed to resolve weft data directory", err)
		}
		trashRoot = filepath.Join(dataDir, "trash")
	}

	stamp := time.Now().UTC().Format("20060102T150405.000000000Z")
	destDir := filepath.Join(trashRoot, stamp+"_"+pkg+"_"+id)
	if err := os.MkdirAll(trashRoot, 0o700); err != nil {
		return "", domain.WrapError(domain.ErrInternal, "failed to create trash directory", err)
	}

	if err := moveDir(solAbsDir, destDir); err != nil {
		return "", domain.WrapError(domain.ErrInternal, "failed to move solution to trash", err)
	}
	return filepath.Base(destDir), nil
}

// Writer implements kernel.FSWriter with configurable TrashDir (defaulting to ${WEFT_DATA}/trash).
type Writer struct {
	TrashDir string
}

// NewWriter constructs an fsx.Writer. If trashDir is empty, ${WEFT_DATA}/trash is resolved on demand.
func NewWriter(trashDir string) *Writer {
	return &Writer{TrashDir: trashDir}
}

// WriteHumanFile implements kernel.FSWriter.
func (w *Writer) WriteHumanFile(_ context.Context, repoRoot, solutionRelDir, relPath string, content []byte, expectedETag string) (domain.FileContent, error) {
	repoRel, solRel, err := normalizeSolutionFileRel(solutionRelDir, relPath)
	if err != nil {
		return domain.FileContent{}, err
	}
	fc, err := WriteHumanFile(repoRoot, repoRel, content, expectedETag)
	if err != nil {
		return domain.FileContent{}, err
	}
	fc.RelPath = solRel
	return fc, nil
}

// ReadHumanFile implements kernel.FSWriter (reads any root-jailed file inside solutionRelDir
// and accurately reports ReadOnly for non-whitelisted files).
func (w *Writer) ReadHumanFile(_ context.Context, repoRoot, solutionRelDir, relPath string) (domain.FileContent, error) {
	repoRel, solRel, err := normalizeSolutionFileRel(solutionRelDir, relPath)
	if err != nil {
		return domain.FileContent{}, err
	}
	fc, err := ReadSolutionFile(repoRoot, repoRel)
	if err != nil {
		return domain.FileContent{}, err
	}
	fc.RelPath = solRel
	return fc, nil
}

// TrashSolution implements kernel.FSWriter.
func (w *Writer) TrashSolution(ctx context.Context, repoRoot, solutionRelDir string) error {
	cleanDir, err := validateRelPathSyntax(solutionRelDir)
	if err != nil {
		return err
	}
	parts := strings.Split(cleanDir, "/")
	if len(parts) != 3 || parts[0] != "solutions" {
		return domain.NewError(domain.ErrPathDenied, "invalid solution directory path")
	}
	_, err = TrashSolution(ctx, repoRoot, parts[1], parts[2], w.TrashDir)
	return err
}

func normalizeSolutionFileRel(solutionRelDir, relPath string) (repoRel string, solRel string, err error) {
	cleanSolDir, err := validateRelPathSyntax(solutionRelDir)
	if err != nil {
		return "", "", err
	}
	cleanRel, err := validateRelPathSyntax(relPath)
	if err != nil {
		return "", "", err
	}
	prefix := cleanSolDir + "/"
	if strings.HasPrefix(cleanRel, prefix) {
		solRel = strings.TrimPrefix(cleanRel, prefix)
		return cleanRel, solRel, nil
	}
	if strings.HasPrefix(cleanRel, "solutions/") {
		// Caller targeted a different solution directory.
		return "", "", domain.NewError(domain.ErrPathDenied, "file path belongs to another solution")
	}
	return cleanSolDir + "/" + cleanRel, cleanRel, nil
}

func validateRelPathSyntax(rel string) (string, error) {
	if rel == "" {
		return "", domain.NewError(domain.ErrPathDenied, "path must not be empty")
	}
	if strings.ContainsAny(rel, "\x00\r\n\\") {
		return "", domain.NewError(domain.ErrPathDenied, "path contains forbidden characters")
	}
	if strings.HasPrefix(rel, "/") || filepath.IsAbs(rel) {
		return "", domain.NewError(domain.ErrPathDenied, "absolute paths are not allowed")
	}
	// Reject Windows drive prefix (e.g. C:foo) on all platforms.
	if len(rel) >= 2 && rel[1] == ':' && ((rel[0] >= 'A' && rel[0] <= 'Z') || (rel[0] >= 'a' && rel[0] <= 'z')) {
		return "", domain.NewError(domain.ErrPathDenied, "drive-qualified paths are not allowed")
	}
	parts := strings.Split(rel, "/")
	cleaned := make([]string, 0, len(parts))
	for _, p := range parts {
		if p == "" || p == "." || p == ".." {
			return "", domain.NewError(domain.ErrPathDenied, "path contains disallowed traversal or empty segment")
		}
		cleaned = append(cleaned, p)
	}
	return strings.Join(cleaned, "/"), nil
}

func isWithinRoot(evalRoot, candidate string) bool {
	rel, err := filepath.Rel(evalRoot, candidate)
	if err != nil {
		return false
	}
	if rel == "." {
		return true
	}
	if rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return false
	}
	return !filepath.IsAbs(rel)
}

func normalizeIfMatch(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	// Strip optional weak prefix W/ (not valid for strong file byte matching, reject mismatch naturally).
	if strings.HasPrefix(s, `"`) && strings.HasSuffix(s, `"`) && len(s) >= 2 {
		return s
	}
	if strings.HasPrefix(s, "sha256:") {
		return `"` + s + `"`
	}
	return s
}

// moveDir tries an atomic rename first, falling back to a copy-then-remove across filesystems.
func moveDir(src, dst string) error {
	if err := os.Rename(src, dst); err == nil {
		return nil
	}
	if err := copyDirRecursive(src, dst); err != nil {
		_ = os.RemoveAll(dst)
		return err
	}
	return os.RemoveAll(src)
}

func copyDirRecursive(src, dst string) error {
	return filepath.WalkDir(src, func(path string, d os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		target := filepath.Join(dst, rel)
		info, err := d.Info()
		if err != nil {
			return err
		}
		if d.Type()&os.ModeSymlink != 0 {
			return domain.NewError(domain.ErrPathDenied, "refusing to copy symlink into trash")
		}
		if d.IsDir() {
			return os.MkdirAll(target, info.Mode().Perm())
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		return WriteAtomic(target, data, info.Mode().Perm())
	})
}
