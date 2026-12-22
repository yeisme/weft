package watch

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
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/phash"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	DefaultPollInterval   = 5 * time.Second
	DefaultDebounceWindow = 1500 * time.Millisecond
)

var allowedWatchExts = map[string]struct{}{
	".png": {}, ".jpg": {}, ".jpeg": {}, ".webp": {}, ".gif": {}, ".svg": {},
	".mp4": {}, ".webm": {}, ".mov": {},
	".mp3": {}, ".wav": {}, ".ogg": {}, ".m4a": {},
	".pdf": {}, ".md": {}, ".markdown": {}, ".txt": {}, ".html": {}, ".json": {},
}

var ignoredTempExts = map[string]struct{}{
	".tmp": {}, ".part": {}, ".crdownload": {}, ".download": {}, ".partial": {}, ".swp": {},
}

// Options configures background polling and debounce timing for watch.Service.
type Options struct {
	PollInterval   time.Duration
	DebounceWindow time.Duration
	MaxFileBytes   int64
	Now            func() time.Time
}

type fileState struct {
	size      int64
	modNano   int64
	firstSeen time.Time
	ingested  bool
}

// Service manages host-local watch folder rules and executes safe, debounced,
// CAS-deduplicated auto-ingestion into the local Vault.
type Service struct {
	store        *ConfigStore
	vault        *ingest.Service
	index        *index.Engine
	hub          kernel.EventHub
	pollInterval time.Duration
	debounce     time.Duration
	maxFileBytes int64
	now          func() time.Time

	mu   sync.Mutex
	seen map[string]fileState
}

// NewService constructs a watch folder service backed by ${WEFT_DATA}/watch_folders.json.
func NewService(dataDir string, vault *ingest.Service, idx *index.Engine, hub kernel.EventHub, opts Options) *Service {
	poll := opts.PollInterval
	if poll <= 0 {
		poll = DefaultPollInterval
	}
	debounce := opts.DebounceWindow
	if debounce == 0 {
		debounce = DefaultDebounceWindow
	} else if debounce < 0 {
		debounce = 0
	}
	maxBytes := opts.MaxFileBytes
	if maxBytes <= 0 {
		maxBytes = cas.DefaultMaxBlobBytes
	}
	nowFn := opts.Now
	if nowFn == nil {
		nowFn = func() time.Time { return time.Now().UTC() }
	}
	return &Service{
		store:        NewConfigStore(dataDir),
		vault:        vault,
		index:        idx,
		hub:          hub,
		pollInterval: poll,
		debounce:     debounce,
		maxFileBytes: maxBytes,
		now:          nowFn,
		seen:         make(map[string]fileState),
	}
}

// Config returns the underlying host-local ConfigStore.
func (s *Service) Config() *ConfigStore { return s.store }

// Run continuously scans enabled watch folders until ctx is cancelled.
func (s *Service) Run(ctx context.Context) error {
	if s == nil {
		return nil
	}
	if _, err := s.ScanAll(ctx, false); err != nil && ctx.Err() != nil {
		return ctx.Err()
	}
	ticker := time.NewTicker(s.pollInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
			_, _ = s.ScanAll(ctx, false)
		}
	}
}

// ScanAll scans every enabled watch folder rule. When immediate is true, stable-file
// debounce is bypassed (used for explicit --once CLI scans).
func (s *Service) ScanAll(ctx context.Context, immediate bool) (apitypes.WatchScanResultDTO, error) {
	if s == nil || s.vault == nil {
		return apitypes.WatchScanResultDTO{}, domain.NewError(domain.ErrDaemonRequired, "watch service unavailable")
	}
	if s.vault.ReadOnly() {
		return apitypes.WatchScanResultDTO{}, domain.NewError(domain.ErrDaemonRequired, "vault is read-only")
	}
	rules, err := s.store.List()
	if err != nil {
		return apitypes.WatchScanResultDTO{}, err
	}
	var total apitypes.WatchScanResultDTO
	for _, r := range rules {
		if ctx.Err() != nil {
			return total, ctx.Err()
		}
		if !r.Enabled {
			continue
		}
		res, scanErr := s.scanRule(ctx, r, immediate, true)
		total.Scanned += res.Scanned
		total.Ingested += res.Ingested
		total.Deduplicated += res.Deduplicated
		total.Skipped += res.Skipped
		total.Rejected += res.Rejected
		total.Errors += res.Errors
		total.AssetIDs = append(total.AssetIDs, res.AssetIDs...)
		if scanErr != nil && ctx.Err() != nil {
			return total, ctx.Err()
		}
	}
	return total, nil
}

// ScanRule scans a single configured watch folder by ID immediately.
func (s *Service) ScanRule(ctx context.Context, id string) (apitypes.WatchScanResultDTO, error) {
	if s == nil || s.vault == nil {
		return apitypes.WatchScanResultDTO{}, domain.NewError(domain.ErrDaemonRequired, "watch service unavailable")
	}
	if s.vault.ReadOnly() {
		return apitypes.WatchScanResultDTO{}, domain.NewError(domain.ErrDaemonRequired, "vault is read-only")
	}
	rule, err := s.store.Get(id)
	if err != nil {
		return apitypes.WatchScanResultDTO{}, err
	}
	return s.scanRule(ctx, rule, true, true)
}

// ScanAdHoc scans a single ad-hoc rule without persisting it to watch_folders.json.
func (s *Service) ScanAdHoc(ctx context.Context, rule FolderRule, immediate bool) (apitypes.WatchScanResultDTO, error) {
	if s == nil || s.vault == nil {
		return apitypes.WatchScanResultDTO{}, domain.NewError(domain.ErrDaemonRequired, "watch service unavailable")
	}
	if s.vault.ReadOnly() {
		return apitypes.WatchScanResultDTO{}, domain.NewError(domain.ErrDaemonRequired, "vault is read-only")
	}
	canon, err := ValidateWatchDir(rule.Path, s.store.DataDir())
	if err != nil {
		return apitypes.WatchScanResultDTO{}, err
	}
	rule.Path = canon
	return s.scanRule(ctx, rule, immediate, false)
}

func (s *Service) scanRule(ctx context.Context, rule FolderRule, immediate, persistStats bool) (apitypes.WatchScanResultDTO, error) {
	res := apitypes.WatchScanResultDTO{FolderID: rule.ID}
	root, err := ValidateWatchDir(rule.Path, s.store.DataDir())
	if err != nil {
		return res, err
	}

	tags := make([]domain.AssetTag, 0, len(rule.Tags))
	for _, rawTag := range rule.Tags {
		if t, tErr := domain.ParseTag(rawTag); tErr == nil {
			tags = append(tags, t)
		}
	}
	stage := domain.AssetStage(strings.TrimSpace(rule.Stage))
	if !stage.Valid() {
		stage = domain.StageSpark
	}

	now := s.now()
	walkErr := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil {
			res.Errors++
			return nil
		}
		if path == root {
			return nil
		}
		base := d.Name()
		if strings.HasPrefix(base, ".") || strings.HasPrefix(base, "~$") {
			if d.IsDir() {
				return filepath.SkipDir
			}
			res.Skipped++
			return nil
		}
		if phash.IsSensitivePath(path) {
			res.Rejected++
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if d.IsDir() {
			if !rule.Recursive {
				return filepath.SkipDir
			}
			if d.Type()&os.ModeSymlink != 0 {
				realDir, symErr := filepath.EvalSymlinks(path)
				if symErr != nil || phash.IsSensitivePath(realDir) || !isWithinRoot(root, filepath.Clean(realDir)) || checkDataDirOverlap(filepath.Clean(realDir), s.store.DataDir()) != nil {
					res.Rejected++
					return filepath.SkipDir
				}
			}
			return nil
		}

		// Symlinks pointing outside the watched root or to sensitive/data paths are strictly rejected.
		realPath := filepath.Clean(path)
		if d.Type()&os.ModeSymlink != 0 {
			resolved, symErr := filepath.EvalSymlinks(path)
			if symErr != nil {
				res.Rejected++
				return nil
			}
			realPath = filepath.Clean(resolved)
			if !isWithinRoot(root, realPath) || phash.IsSensitivePath(realPath) || checkDataDirOverlap(realPath, s.store.DataDir()) != nil {
				res.Rejected++
				return nil
			}
		} else {
			// Verify parent components don't escape via symlink.
			if resolved, symErr := filepath.EvalSymlinks(path); symErr == nil {
				realPath = filepath.Clean(resolved)
				if !isWithinRoot(root, realPath) || phash.IsSensitivePath(realPath) || checkDataDirOverlap(realPath, s.store.DataDir()) != nil {
					res.Rejected++
					return nil
				}
			}
		}

		res.Scanned++
		ext := strings.ToLower(filepath.Ext(realPath))
		if _, tempExt := ignoredTempExts[ext]; tempExt {
			res.Skipped++
			return nil
		}
		if _, ok := allowedWatchExts[ext]; !ok {
			res.Skipped++
			return nil
		}
		info, statErr := os.Stat(realPath)
		if statErr != nil || !info.Mode().IsRegular() || info.Size() <= 0 || info.Size() > s.maxFileBytes {
			res.Rejected++
			return nil
		}

		size, modNano := info.Size(), info.ModTime().UTC().UnixNano()
		if !s.readyToIngest(rule.ID+"|"+realPath, size, modNano, info.ModTime().UTC(), now, immediate) {
			res.Skipped++
			return nil
		}

		f, openErr := os.Open(realPath)
		if openErr != nil {
			res.Errors++
			return nil
		}
		asset, dedupeHit, ingErr := s.vault.IngestAsset(ctx, kernel.IngestAssetInput{
			FilenameHint: filepath.Base(realPath),
			Reader:       f,
			Title:        safeWatchTitle(filepath.Base(realPath)),
			Stage:        stage,
			SourceType:   domain.SourceLocal,
			SourceLabel:  "watch_folder",
			Rights:       domain.RightsUserPrivate,
			Sensitivity:  domain.SensitivityNormal,
			Tags:         tags,
			CollectionID: rule.CollectionID,
		})
		_ = f.Close()
		if ingErr != nil {
			res.Errors++
			return nil
		}
		s.markIngested(rule.ID+"|"+realPath, size, modNano, now)
		if dedupeHit {
			res.Deduplicated++
		} else {
			res.Ingested++
			res.AssetIDs = append(res.AssetIDs, asset.ID)
		}
		return nil
	})
	if walkErr != nil && ctx.Err() != nil {
		return res, ctx.Err()
	}

	if res.Ingested > 0 && rule.CollectionID != "" && s.index != nil && s.vault.Store() != nil {
		s.index.SyncCollections(ctx, s.vault.Store())
	}
	if persistStats && rule.ID != "" {
		_ = s.store.RecordScan(rule.ID, res.Ingested, now)
	}
	return res, nil
}

func (s *Service) readyToIngest(key string, size, modNano int64, modTime, now time.Time, immediate bool) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	prev, ok := s.seen[key]
	if ok && prev.size == size && prev.modNano == modNano {
		if prev.ingested {
			return false
		}
		if immediate || s.debounce <= 0 || now.Sub(prev.firstSeen) >= s.debounce || now.Sub(modTime) >= s.debounce {
			return true
		}
		return false
	}
	// First time observing this (size, modNano) tuple.
	s.seen[key] = fileState{size: size, modNano: modNano, firstSeen: now, ingested: false}
	if immediate || s.debounce <= 0 || now.Sub(modTime) >= s.debounce {
		return true
	}
	return false
}

func (s *Service) markIngested(key string, size, modNano int64, now time.Time) {
	s.mu.Lock()
	s.seen[key] = fileState{size: size, modNano: modNano, firstSeen: now, ingested: true}
	s.mu.Unlock()
}

func safeWatchTitle(base string) string {
	name := strings.TrimSpace(strings.TrimSuffix(base, filepath.Ext(base)))
	if name == "" || name == "." || name == ".." {
		return "watched_asset"
	}
	if len(name) > 80 {
		return name[:80]
	}
	return name
}
