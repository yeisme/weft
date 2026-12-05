package phash

import (
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/ingest"
)

const defaultWatchPollInterval = 2 * time.Second

// sensitivePathPatterns mirrors lares/desktop/localbridge.go:95-167 to
// hard-block credential, key, and secret files from watch-folder or MCP ingest.
var sensitivePathPatterns = []string{
	".ssh/",
	".env*",
	"*.pem",
	"*.key",
	".gnupg/",
	".aws/credentials",
	".kube/config",
	"Keychains/",
	"id_rsa",
	"id_rsa.*",
	"id_ed25519",
	"id_ed25519.*",
}

var allowedMediaExts = map[string]struct{}{
	".png":  {},
	".jpg":  {},
	".jpeg": {},
	".webp": {},
	".gif":  {},
}

// IsSensitivePath checks whether a relative or absolute path matches the
// hard-enforced sensitive denylist (.ssh/, .env*, *.pem, *.key, .gnupg/,
// .aws/credentials, .kube/config, Keychains/, id_rsa, id_ed25519).
func IsSensitivePath(raw string) bool {
	normalized := strings.TrimSpace(strings.ReplaceAll(raw, "\\", "/"))
	normalized = strings.TrimLeft(normalized, "/")
	if normalized == "" {
		return false
	}
	lowerPath := strings.ToLower(normalized)
	rawSegments := strings.Split(normalized, "/")
	segments := make([]string, 0, len(rawSegments))
	for _, seg := range rawSegments {
		if seg != "" {
			segments = append(segments, strings.ToLower(seg))
		}
	}
	for _, pat := range sensitivePathPatterns {
		lp := strings.ToLower(pat)
		switch {
		case strings.HasSuffix(lp, "/"):
			dirName := strings.TrimSuffix(lp, "/")
			for _, seg := range segments {
				if seg == dirName {
					return true
				}
			}
		case strings.Contains(lp, "/"):
			if lowerPath == lp || strings.HasSuffix(lowerPath, "/"+lp) || strings.Contains(lowerPath, "/"+lp+"/") {
				return true
			}
		case strings.HasPrefix(lp, "*") && strings.HasSuffix(lp, "*") && len(lp) > 2:
			mid := lp[1 : len(lp)-1]
			for _, seg := range segments {
				if strings.Contains(seg, mid) {
					return true
				}
			}
		case strings.HasPrefix(lp, "*"):
			suffix := strings.TrimPrefix(lp, "*")
			for _, seg := range segments {
				if strings.HasSuffix(seg, suffix) {
					return true
				}
			}
		case strings.HasSuffix(lp, "*"):
			prefix := strings.TrimSuffix(lp, "*")
			for _, seg := range segments {
				if strings.HasPrefix(seg, prefix) {
					return true
				}
			}
		default:
			for _, seg := range segments {
				if seg == lp {
					return true
				}
			}
		}
	}
	return false
}

// IsAllowedMediaExt reports whether path has an allowlisted image extension
// (.png, .jpg, .jpeg, .webp, .gif).
func IsAllowedMediaExt(p string) bool {
	ext := strings.ToLower(filepath.Ext(strings.TrimSpace(p)))
	_, ok := allowedMediaExts[ext]
	return ok
}

// CanonicalizeAllowedDirs validates and symlink-resolves a list of explicitly
// configured allowlisted directories, rejecting filesystem roots and sensitive paths.
func CanonicalizeAllowedDirs(dirs []string) ([]string, error) {
	if len(dirs) == 0 {
		return nil, nil
	}
	seen := make(map[string]struct{}, len(dirs))
	out := make([]string, 0, len(dirs))
	for _, raw := range dirs {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		if IsSensitivePath(trimmed) {
			return nil, domain.NewError(domain.ErrPathDenied, "sensitive directory cannot be allowlisted")
		}
		absDir, err := filepath.Abs(trimmed)
		if err != nil {
			return nil, domain.WrapError(domain.ErrInvalidArgument, "failed to resolve allowlisted directory", err)
		}
		realDir, err := filepath.EvalSymlinks(absDir)
		if err != nil {
			return nil, domain.WrapError(domain.ErrPathDenied, "allowlisted directory is not accessible", err)
		}
		cleaned := filepath.Clean(realDir)
		if cleaned == filepath.Dir(cleaned) {
			return nil, domain.NewError(domain.ErrPathDenied, "filesystem root cannot be allowlisted")
		}
		if IsSensitivePath(cleaned) {
			return nil, domain.NewError(domain.ErrPathDenied, "resolved sensitive directory cannot be allowlisted")
		}
		info, err := os.Stat(cleaned)
		if err != nil || !info.IsDir() {
			return nil, domain.NewError(domain.ErrPathDenied, "allowlisted path must be an existing directory")
		}
		if _, dup := seen[cleaned]; dup {
			continue
		}
		seen[cleaned] = struct{}{}
		out = append(out, cleaned)
	}
	return out, nil
}

// ValidateAllowedFile verifies that rawPath:
//  1. Does not match IsSensitivePath (both before and after EvalSymlinks),
//  2. Resolves via EvalSymlinks to a regular file strictly inside one of canonicalRoots,
//  3. Has an allowlisted media extension (.png, .jpg, .jpeg, .webp, .gif).
//
// Error messages intentionally omit host filesystem paths.
func ValidateAllowedFile(rawPath string, canonicalRoots []string) (string, error) {
	trimmed := strings.TrimSpace(rawPath)
	if trimmed == "" {
		return "", domain.NewError(domain.ErrInvalidArgument, "file path is required")
	}
	if len(canonicalRoots) == 0 {
		return "", domain.NewError(domain.ErrPathDenied, "no allowlisted directories are configured")
	}
	if strings.ContainsRune(trimmed, '\x00') {
		return "", domain.NewError(domain.ErrPathDenied, "invalid file path")
	}
	if IsSensitivePath(trimmed) {
		return "", domain.NewError(domain.ErrPathDenied, "sensitive path is denied")
	}

	absPath, err := filepath.Abs(trimmed)
	if err != nil {
		return "", domain.NewError(domain.ErrPathDenied, "file path cannot be resolved")
	}
	if IsSensitivePath(absPath) {
		return "", domain.NewError(domain.ErrPathDenied, "sensitive path is denied")
	}

	realPath, err := filepath.EvalSymlinks(absPath)
	if err != nil {
		return "", domain.NewError(domain.ErrPathDenied, "file path is not accessible or symlink cannot be resolved")
	}
	realPath = filepath.Clean(realPath)
	if IsSensitivePath(realPath) {
		return "", domain.NewError(domain.ErrPathDenied, "resolved sensitive path is denied")
	}

	inside := false
	for _, root := range canonicalRoots {
		if isPathWithinRoot(root, realPath) {
			inside = true
			break
		}
	}
	if !inside {
		return "", domain.NewError(domain.ErrPathDenied, "file path is outside allowlisted directories")
	}

	if !IsAllowedMediaExt(trimmed) || !IsAllowedMediaExt(realPath) {
		return "", domain.NewError(domain.ErrUnsupportedMedia, "file extension is not in the media allowlist (.png, .jpg, .jpeg, .webp, .gif)")
	}

	info, err := os.Stat(realPath)
	if err != nil {
		return "", domain.NewError(domain.ErrPathDenied, "file is not accessible")
	}
	if !info.Mode().IsRegular() {
		return "", domain.NewError(domain.ErrPathDenied, "path must point to a regular file")
	}
	return realPath, nil
}

func isPathWithinRoot(root, target string) bool {
	rel, err := filepath.Rel(root, target)
	if err != nil {
		return false
	}
	if rel == "." || rel == ".." {
		return false
	}
	if strings.HasPrefix(rel, ".."+string(os.PathSeparator)) || filepath.IsAbs(rel) {
		return false
	}
	return true
}

// WatchConfig configures an allowlisted WatchFolder ingester.
type WatchConfig struct {
	AllowedDirs        []string
	PollInterval       time.Duration
	DefaultKind        domain.AssetKind
	DefaultRights      domain.AssetRights
	DefaultSensitivity domain.AssetSensitivity
	ComputePHash       bool
	MaxFileBytes       int64
}

// ScanReport summarizes a single allowlisted WatchFolder scan pass (zero host paths).
type ScanReport struct {
	Scanned      int      `json:"scanned"`
	Ingested     int      `json:"ingested"`
	Deduplicated int      `json:"deduplicated"`
	Skipped      int      `json:"skipped"`
	Rejected     int      `json:"rejected"`
	Errors       int      `json:"errors"`
	AssetIDs     []string `json:"asset_ids,omitempty"`
}

type fileFingerprint struct {
	size    int64
	modNano int64
}

// WatchFolder scans ONLY explicitly allowlisted directories, verifies every
// candidate via EvalSymlinks + IsSensitivePath + media extension allowlist,
// deduplicates via Vault CAS, and optionally persists 64-bit DCT pHash.
type WatchFolder struct {
	vault        *ingest.Service
	roots        []string
	pollInterval time.Duration
	kind         domain.AssetKind
	rights       domain.AssetRights
	sensitivity  domain.AssetSensitivity
	computePHash bool
	maxFileBytes int64

	mu   sync.Mutex
	seen map[string]fileFingerprint
}

// NewWatchFolder constructs an allowlisted WatchFolder bound to vault.
func NewWatchFolder(vault *ingest.Service, cfg WatchConfig) (*WatchFolder, error) {
	if vault == nil {
		return nil, domain.NewError(domain.ErrInvalidArgument, "vault service is required")
	}
	roots, err := CanonicalizeAllowedDirs(cfg.AllowedDirs)
	if err != nil {
		return nil, err
	}
	interval := cfg.PollInterval
	if interval <= 0 {
		interval = defaultWatchPollInterval
	}
	kind := cfg.DefaultKind
	if kind == "" {
		kind = domain.AssetKindReference
	}
	rights := cfg.DefaultRights
	if rights == "" {
		rights = domain.RightsUserPrivate
	}
	sens := cfg.DefaultSensitivity
	if sens == "" {
		sens = domain.SensitivityNormal
	}
	maxBytes := cfg.MaxFileBytes
	if maxBytes <= 0 {
		maxBytes = cas.DefaultMaxBlobBytes
	}

	return &WatchFolder{
		vault:        vault,
		roots:        roots,
		pollInterval: interval,
		kind:         kind,
		rights:       rights,
		sensitivity:  sens,
		computePHash: cfg.ComputePHash,
		maxFileBytes: maxBytes,
		seen:         make(map[string]fileFingerprint),
	}, nil
}

// ScanOnce runs one bounded pass across all explicitly allowlisted directories.
func (w *WatchFolder) ScanOnce(ctx context.Context) (ScanReport, error) {
	if w == nil || w.vault == nil {
		return ScanReport{}, domain.NewError(domain.ErrDaemonRequired, "watch folder is not initialized")
	}
	if w.vault.ReadOnly() {
		return ScanReport{}, domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode")
	}

	var report ScanReport
	for _, root := range w.roots {
		if ctx.Err() != nil {
			return report, ctx.Err()
		}
		walkErr := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if err != nil {
				report.Errors++
				return nil
			}
			if path == root {
				return nil
			}

			// Always enforce sensitive path denylist on both directories and files.
			if IsSensitivePath(path) {
				report.Rejected++
				if d.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}

			if d.IsDir() {
				// Never descend into symlinked directories that escape the allowlisted root.
				if d.Type()&os.ModeSymlink != 0 {
					realDir, symErr := filepath.EvalSymlinks(path)
					if symErr != nil || IsSensitivePath(realDir) || !isPathWithinRoot(root, filepath.Clean(realDir)) {
						report.Rejected++
						return filepath.SkipDir
					}
				}
				return nil
			}

			report.Scanned++

			// Validate extension BEFORE resolving or opening non-media files.
			if !IsAllowedMediaExt(path) {
				if d.Type()&os.ModeSymlink != 0 {
					// Check if symlink points to a sensitive path or escapes root -> count as rejected.
					if realTarget, symErr := filepath.EvalSymlinks(path); symErr != nil || IsSensitivePath(realTarget) || !isPathWithinRoot(root, filepath.Clean(realTarget)) {
						report.Rejected++
						return nil
					}
				}
				report.Skipped++
				return nil
			}

			realPath, vErr := ValidateAllowedFile(path, []string{root})
			if vErr != nil {
				report.Rejected++
				return nil
			}

			info, statErr := os.Stat(realPath)
			if statErr != nil || !info.Mode().IsRegular() {
				report.Rejected++
				return nil
			}
			if info.Size() <= 0 || info.Size() > w.maxFileBytes {
				report.Rejected++
				return nil
			}

			fp := fileFingerprint{size: info.Size(), modNano: info.ModTime().UTC().UnixNano()}
			if w.alreadySeen(realPath, fp) {
				report.Skipped++
				return nil
			}

			f, openErr := os.Open(realPath)
			if openErr != nil {
				report.Errors++
				return nil
			}
			title := safeTitleFromBase(filepath.Base(realPath))
			asset, dedupeHit, ingErr := w.vault.IngestAsset(ctx, kernel.IngestAssetInput{
				Reader:      f,
				Kind:        w.kind,
				Title:       title,
				Rights:      w.rights,
				Sensitivity: w.sensitivity,
				SourceLabel: "watch_folder",
			})
			_ = f.Close()
			if ingErr != nil {
				report.Errors++
				return nil
			}

			w.markSeen(realPath, fp)
			if dedupeHit {
				report.Deduplicated++
			} else {
				report.Ingested++
				report.AssetIDs = append(report.AssetIDs, asset.ID)
			}

			if w.computePHash && w.vault.CAS() != nil && w.vault.Store() != nil {
				_, _ = ComputeAndPersist(ctx, w.vault.CAS(), w.vault.Store(), asset.BlobSHA256)
			}
			return nil
		})
		if walkErr != nil && ctx.Err() != nil {
			return report, ctx.Err()
		}
	}
	return report, nil
}

// Run performs an initial ScanOnce and then polls periodically until ctx is cancelled.
func (w *WatchFolder) Run(ctx context.Context) error {
	if _, err := w.ScanOnce(ctx); err != nil && ctx.Err() != nil {
		return ctx.Err()
	}
	ticker := time.NewTicker(w.pollInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
			_, _ = w.ScanOnce(ctx)
		}
	}
}

func (w *WatchFolder) alreadySeen(realPath string, fp fileFingerprint) bool {
	w.mu.Lock()
	defer w.mu.Unlock()
	prev, ok := w.seen[realPath]
	return ok && prev == fp
}

func (w *WatchFolder) markSeen(realPath string, fp fileFingerprint) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.seen[realPath] = fp
}

func safeTitleFromBase(base string) string {
	ext := filepath.Ext(base)
	name := strings.TrimSuffix(base, ext)
	name = strings.TrimSpace(name)
	if name == "" || name == "." || name == ".." {
		return "watched_asset"
	}
	if len(name) > 80 {
		name = name[:80]
	}
	return name
}
