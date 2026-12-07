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

var sensitivePathPatterns = []string{
	".ssh/", ".env*", "*.pem", "*.key", ".gnupg/", ".aws/credentials", ".kube/config",
	"Keychains/", "id_rsa", "id_rsa.*", "id_ed25519", "id_ed25519.*",
}

var allowedMediaExts = map[string]struct{}{".png": {}, ".jpg": {}, ".jpeg": {}, ".webp": {}, ".gif": {}}

func IsSensitivePath(raw string) bool {
	norm := strings.TrimLeft(strings.TrimSpace(strings.ReplaceAll(raw, "\\", "/")), "/")
	if norm == "" {
		return false
	}
	lowerPath := strings.ToLower(norm)
	var segments []string
	for _, seg := range strings.Split(norm, "/") {
		if seg != "" {
			segments = append(segments, strings.ToLower(seg))
		}
	}
	anySeg := func(fn func(string) bool) bool {
		for _, s := range segments {
			if fn(s) {
				return true
			}
		}
		return false
	}
	for _, pat := range sensitivePathPatterns {
		lp := strings.ToLower(pat)
		switch {
		case strings.HasSuffix(lp, "/"):
			d := strings.TrimSuffix(lp, "/")
			if anySeg(func(s string) bool { return s == d }) {
				return true
			}
		case strings.Contains(lp, "/"):
			if lowerPath == lp || strings.HasSuffix(lowerPath, "/"+lp) || strings.Contains(lowerPath, "/"+lp+"/") {
				return true
			}
		case strings.HasPrefix(lp, "*") && strings.HasSuffix(lp, "*") && len(lp) > 2:
			mid := lp[1 : len(lp)-1]
			if anySeg(func(s string) bool { return strings.Contains(s, mid) }) {
				return true
			}
		case strings.HasPrefix(lp, "*"):
			suf := strings.TrimPrefix(lp, "*")
			if anySeg(func(s string) bool { return strings.HasSuffix(s, suf) }) {
				return true
			}
		case strings.HasSuffix(lp, "*"):
			pre := strings.TrimSuffix(lp, "*")
			if anySeg(func(s string) bool { return strings.HasPrefix(s, pre) }) {
				return true
			}
		default:
			if anySeg(func(s string) bool { return s == lp }) {
				return true
			}
		}
	}
	return false
}

func IsAllowedMediaExt(p string) bool {
	_, ok := allowedMediaExts[strings.ToLower(filepath.Ext(strings.TrimSpace(p)))]
	return ok
}

func CanonicalizeAllowedDirs(dirs []string) ([]string, error) {
	if len(dirs) == 0 {
		return nil, nil
	}
	seen, out := map[string]struct{}{}, make([]string, 0, len(dirs))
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
		if info, err := os.Stat(cleaned); err != nil || !info.IsDir() {
			return nil, domain.NewError(domain.ErrPathDenied, "allowlisted path must be an existing directory")
		}
		if _, dup := seen[cleaned]; !dup {
			seen[cleaned] = struct{}{}
			out = append(out, cleaned)
		}
	}
	return out, nil
}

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
	return err == nil && rel != "." && rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator)) && !filepath.IsAbs(rel)
}

type WatchConfig struct {
	AllowedDirs        []string
	PollInterval       time.Duration
	DefaultStage       domain.AssetStage
	DefaultRights      domain.AssetRights
	DefaultSensitivity domain.AssetSensitivity
	ComputePHash       bool
	MaxFileBytes       int64
}

type ScanReport struct {
	Scanned      int      `json:"scanned"`
	Ingested     int      `json:"ingested"`
	Deduplicated int      `json:"deduplicated"`
	Skipped      int      `json:"skipped"`
	Rejected     int      `json:"rejected"`
	Errors       int      `json:"errors"`
	AssetIDs     []string `json:"asset_ids,omitempty"`
}

type fileFingerprint struct{ size, modNano int64 }

type WatchFolder struct {
	vault        *ingest.Service
	roots        []string
	pollInterval time.Duration
	stage        domain.AssetStage
	rights       domain.AssetRights
	sensitivity  domain.AssetSensitivity
	computePHash bool
	maxFileBytes int64
	mu           sync.Mutex
	seen         map[string]fileFingerprint
}

func NewWatchFolder(vault *ingest.Service, cfg WatchConfig) (*WatchFolder, error) {
	if vault == nil {
		return nil, domain.NewError(domain.ErrInvalidArgument, "vault service is required")
	}
	roots, err := CanonicalizeAllowedDirs(cfg.AllowedDirs)
	if err != nil {
		return nil, err
	}
	w := &WatchFolder{
		vault: vault, roots: roots, pollInterval: cfg.PollInterval, stage: cfg.DefaultStage,
		rights: cfg.DefaultRights, sensitivity: cfg.DefaultSensitivity, computePHash: cfg.ComputePHash,
		maxFileBytes: cfg.MaxFileBytes, seen: map[string]fileFingerprint{},
	}
	if w.pollInterval <= 0 {
		w.pollInterval = defaultWatchPollInterval
	}
	if w.stage == "" {
		w.stage = domain.StageSpark
	}
	if w.rights == "" {
		w.rights = domain.RightsUserPrivate
	}
	if w.sensitivity == "" {
		w.sensitivity = domain.SensitivityNormal
	}
	if w.maxFileBytes <= 0 {
		w.maxFileBytes = cas.DefaultMaxBlobBytes
	}
	return w, nil
}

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
			if IsSensitivePath(path) {
				report.Rejected++
				if d.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
			if d.IsDir() {
				if d.Type()&os.ModeSymlink != 0 {
					if realDir, symErr := filepath.EvalSymlinks(path); symErr != nil || IsSensitivePath(realDir) || !isPathWithinRoot(root, filepath.Clean(realDir)) {
						report.Rejected++
						return filepath.SkipDir
					}
				}
				return nil
			}
			report.Scanned++
			if !IsAllowedMediaExt(path) {
				if d.Type()&os.ModeSymlink != 0 {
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
			if statErr != nil || !info.Mode().IsRegular() || info.Size() <= 0 || info.Size() > w.maxFileBytes {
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
			asset, dedupeHit, ingErr := w.vault.IngestAsset(ctx, kernel.IngestAssetInput{
				FilenameHint: filepath.Base(realPath), Reader: f, Stage: w.stage, Title: safeTitleFromBase(filepath.Base(realPath)),
				SourceType: domain.SourceLocal, Rights: w.rights, Sensitivity: w.sensitivity, SourceLabel: "watch_folder",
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
	w.seen[realPath] = fp
	w.mu.Unlock()
}

func safeTitleFromBase(base string) string {
	name := strings.TrimSpace(strings.TrimSuffix(base, filepath.Ext(base)))
	if name == "" || name == "." || name == ".." {
		return "watched_asset"
	}
	if len(name) > 80 {
		return name[:80]
	}
	return name
}
