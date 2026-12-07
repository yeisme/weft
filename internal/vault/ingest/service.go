// Package ingest wires CAS blob storage, SQLite WAL metadata persistence,
// and a bounded pure-Go async analysis worker pool (max(1, NumCPU/2)) behind
// a concrete *Service implementing kernel.VaultStore.
package ingest

import (
	"context"
	"fmt"
	"io"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/analyze"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/store"
)

// Compile-time assertion that *Service implements kernel.VaultStore.
var _ kernel.VaultStore = (*Service)(nil)

// Config configures the Asset Vault ingest & query service.
type Config struct {
	// VaultDir is the vault storage directory (typically ${WEFT_DATA}/vault).
	VaultDir string
	// EventHub optionally receives domain.EventVaultAsset updates.
	EventHub kernel.EventHub
	// Workers caps async media analysis concurrency (defaults to max(1, NumCPU/2)).
	Workers int
	// ReadOnly opens SQLite in mode=ro and rejects all writes with DAEMON_REQUIRED.
	ReadOnly bool
	// MaxBlobBytes overrides cas.DefaultMaxBlobBytes (512 MiB) when > 0.
	MaxBlobBytes int64
	// MaxImagePixels overrides cas.DefaultMaxImagePixels (120 MP) when > 0.
	MaxImagePixels int64
	// OnAnalyzed is an optional post-analysis hook invoked on each analyzed blob
	// (e.g. computing and persisting a 64-bit DCT pHash without cyclic imports).
	OnAnalyzed func(ctx context.Context, casStore *cas.Store, sqlStore *store.Store, sha256Hex string)
}

// ContentMeta carries HTTP-safe streaming metadata for an opened asset variant.
type ContentMeta struct {
	AssetID    string
	BlobSHA256 string
	Variant    string
	MIME       string
	Size       int64
	ModTime    time.Time
	ETag       string
	Immutable  bool
}

type analyzeTask struct {
	blob     cas.BlobInfo
	assetID  string
	revision int64
}

// Service implements kernel.VaultStore with content-addressed storage, SQLite
// WAL persistence, and decoupled async media analysis.
type Service struct {
	kernel.StudioStore
	cas        *cas.Store
	store      *store.Store
	events     kernel.EventHub
	readOnly   bool
	workers    int
	onAnalyzed func(ctx context.Context, casStore *cas.Store, sqlStore *store.Store, sha256Hex string)

	ctx    context.Context
	cancel context.CancelFunc
	wg     sync.WaitGroup

	queueMu  sync.Mutex
	closed   bool
	pending  []analyzeTask
	inFlight map[string]chan struct{}
	active   int
	cond     *sync.Cond
}

// NewService opens CAS + SQLite under cfg.VaultDir and starts the bounded async
// media analysis worker pool (capped at max(1, runtime.NumCPU()/2)).
func NewService(ctx context.Context, cfg Config) (*Service, error) {
	vaultDir := strings.TrimSpace(cfg.VaultDir)
	if vaultDir == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "vault directory is required")
	}

	dbPath := filepath.Join(vaultDir, "weft.db")
	var (
		casStore *cas.Store
		sqlStore *store.Store
		err      error
	)
	if cfg.ReadOnly {
		casStore, err = cas.OpenReadOnly(vaultDir)
		if err != nil {
			return nil, err
		}
		sqlStore, err = store.OpenReadOnly(ctx, dbPath)
		if err != nil {
			return nil, err
		}
	} else {
		casStore, err = cas.NewWithLimits(vaultDir, cfg.MaxBlobBytes, cfg.MaxImagePixels)
		if err != nil {
			return nil, err
		}
		sqlStore, err = store.Open(ctx, dbPath)
		if err != nil {
			return nil, err
		}
	}

	workers := cfg.Workers
	if workers <= 0 {
		workers = max(1, runtime.NumCPU()/2)
	}

	svcCtx, cancel := context.WithCancel(context.Background())
	s := &Service{
		StudioStore: sqlStore,
		cas:         casStore,
		store:       sqlStore,
		events:      cfg.EventHub,
		readOnly:    cfg.ReadOnly,
		workers:     workers,
		onAnalyzed:  cfg.OnAnalyzed,
		ctx:         svcCtx,
		cancel:      cancel,
		inFlight:    make(map[string]chan struct{}),
	}
	s.cond = sync.NewCond(&s.queueMu)

	if !cfg.ReadOnly {
		for i := 0; i < workers; i++ {
			s.wg.Add(1)
			go s.workerLoop()
		}
	}

	return s, nil
}

// CAS returns the underlying CAS blob store.
func (s *Service) CAS() *cas.Store { return s.cas }

// Store returns the underlying SQLite metadata store.
func (s *Service) Store() *store.Store { return s.store }

// Workers returns the configured async analysis concurrency cap.
func (s *Service) Workers() int { return s.workers }

// ReadOnly reports whether this Vault service is operating in read-only mode.
func (s *Service) ReadOnly() bool { return s.readOnly }

// Close gracefully stops background analysis workers and closes SQLite.
func (s *Service) Close() error {
	s.queueMu.Lock()
	if !s.closed {
		s.closed = true
		s.pending = nil
		s.cancel()
		s.cond.Broadcast()
	}
	s.queueMu.Unlock()

	s.wg.Wait()
	return s.store.Close()
}

// WaitIdle blocks until all queued and active async analysis jobs finish or ctx expires.
func (s *Service) WaitIdle(ctx context.Context) error {
	done := make(chan struct{})
	go func() {
		s.queueMu.Lock()
		for !s.closed && (len(s.pending) > 0 || s.active > 0) {
			s.cond.Wait()
		}
		s.queueMu.Unlock()
		close(done)
	}()

	select {
	case <-done:
		return nil
	case <-ctx.Done():
		s.queueMu.Lock()
		s.cond.Broadcast()
		s.queueMu.Unlock()
		return ctx.Err()
	}
}

func (s *Service) enqueueAnalysis(task analyzeTask) {
	if s.readOnly || !cas.IsRaster(task.blob.MIME) {
		return
	}
	s.queueMu.Lock()
	defer s.queueMu.Unlock()
	if s.closed {
		return
	}
	if _, already := s.inFlight[task.blob.SHA256]; already {
		return
	}
	s.inFlight[task.blob.SHA256] = make(chan struct{})
	s.pending = append(s.pending, task)
	s.cond.Signal()
}

func (s *Service) workerLoop() {
	defer s.wg.Done()
	for {
		s.queueMu.Lock()
		for !s.closed && len(s.pending) == 0 {
			s.cond.Wait()
		}
		if s.closed {
			s.queueMu.Unlock()
			return
		}
		task := s.pending[0]
		s.pending = s.pending[1:]
		s.active++
		s.queueMu.Unlock()

		s.runAnalysisTask(task)

		s.queueMu.Lock()
		if ch, ok := s.inFlight[task.blob.SHA256]; ok {
			close(ch)
			delete(s.inFlight, task.blob.SHA256)
		}
		s.active--
		s.cond.Broadcast()
		s.queueMu.Unlock()
	}
}

func (s *Service) runAnalysisTask(task analyzeTask) {
	if s.ctx.Err() != nil {
		return
	}
	res, err := analyze.AnalyzeAndPersist(s.cas, task.blob)
	if err != nil {
		return
	}

	hasAlpha := res.HasAlpha
	alphaCov := res.AlphaCoverage
	fringe := res.EdgeFringeRatio
	fakeAlpha := res.FakeAlphaSuspect
	_ = s.store.UpdateBlobAnalysis(s.ctx, domain.BlobMeta{
		SHA256:           task.blob.SHA256,
		Width:            res.Width,
		Height:           res.Height,
		HasAlpha:         &hasAlpha,
		AlphaCoverage:    &alphaCov,
		EdgeFringeRatio:  &fringe,
		FakeAlphaSuspect: &fakeAlpha,
		Palette:          res.Palette,
		AnalysisVersion:  res.AnalysisVersion,
	})

	if s.onAnalyzed != nil && !s.readOnly && s.ctx.Err() == nil {
		s.onAnalyzed(s.ctx, s.cas, s.store, task.blob.SHA256)
	}

	if task.assetID != "" {
		s.publishAssetEvent(s.ctx, "analyzed", task.assetID, task.revision)
	}
}

func (s *Service) publishAssetEvent(ctx context.Context, op, assetID string, revision int64) {
	if s.events == nil {
		return
	}
	_, _ = s.events.Publish(ctx, domain.EventVaultAsset, domain.VaultAssetPayload{
		Op:       op,
		AssetID:  assetID,
		Revision: revision,
	})
}

// IngestAsset streams in.Reader into immutable CAS storage, persists metadata
// idempotently (reusing an existing active asset on exact same SHA-256), and
// dispatches decoupled async analysis onto the bounded worker pool.
func (s *Service) IngestAsset(ctx context.Context, in kernel.IngestAssetInput) (domain.Asset, bool, error) {
	if s.readOnly {
		return domain.Asset{}, false, domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode; leader daemon required for ingest")
	}
	if in.Reader == nil {
		return domain.Asset{}, false, domain.NewError(domain.ErrInvalidArgument, "asset reader is required")
	}

	blobInfo, err := s.cas.PutMedia(in.Reader, in.FilenameHint)
	if err != nil {
		return domain.Asset{}, false, err
	}

	// If an active asset already exists for this exact SHA-256, return idempotently.
	if blobInfo.DedupeHit {
		existing, found, findErr := s.store.FindActiveAssetByBlobSHA(ctx, blobInfo.SHA256)
		if findErr != nil {
			return domain.Asset{}, false, findErr
		}
		if found {
			if existing.Blob == nil || existing.Blob.AnalysisVersion < analyze.AnalysisVersion {
				s.enqueueAnalysis(analyzeTask{
					blob:     blobInfo,
					assetID:  existing.ID,
					revision: existing.Revision,
				})
			}
			return existing, true, nil
		}
	}

	now := time.Now().UTC()
	asset, err := s.store.CreateAsset(ctx, domain.Asset{
		Kind:        in.Kind,
		Slot:        in.Slot,
		ViewID:      in.ViewID,
		Title:       strings.TrimSpace(in.Title),
		Note:        strings.TrimSpace(in.Note),
		Rights:      in.Rights,
		Sensitivity: in.Sensitivity,
		QAStatus:    domain.QAPending,
		SourceLabel: store.SanitizeSourceLabel(in.SourceLabel),
		Tags:        in.Tags,
		CreatedAt:   now,
		UpdatedAt:   now,
	}, domain.BlobMeta{
		SHA256: blobInfo.SHA256,
		Size:   blobInfo.Size,
		MIME:   blobInfo.MIME, MediaKind: blobInfo.MediaKind, DurationMS: blobInfo.DurationMS,
		Width:           blobInfo.Width,
		Height:          blobInfo.Height,
		AnalysisVersion: 0,
		CreatedAt:       now,
	})
	if err != nil {
		return domain.Asset{}, false, err
	}

	s.publishAssetEvent(ctx, "created", asset.ID, asset.Revision)

	if asset.Blob == nil || asset.Blob.AnalysisVersion < analyze.AnalysisVersion {
		s.enqueueAnalysis(analyzeTask{
			blob:     blobInfo,
			assetID:  asset.ID,
			revision: asset.Revision,
		})
	}
	return asset, blobInfo.DedupeHit, nil
}

// GetAsset returns an active asset with its BlobMeta and tags.
func (s *Service) GetAsset(ctx context.Context, id string) (domain.Asset, error) {
	return s.store.GetAsset(ctx, id)
}

// ListAssets queries active assets via FTS5 trigram or <3 rune LIKE fallback.
func (s *Service) ListAssets(ctx context.Context, q kernel.ListAssetsQuery) (kernel.AssetPage, error) {
	return s.store.ListAssets(ctx, q)
}

// UpdateAsset applies a patched metadata update with optimistic revision check.
func (s *Service) UpdateAsset(ctx context.Context, id string, expectedRev int64, patch kernel.UpdateAssetPatch) (domain.Asset, error) {
	updated, err := s.store.UpdateAsset(ctx, id, expectedRev, patch)
	if err != nil {
		return domain.Asset{}, err
	}
	s.publishAssetEvent(ctx, "updated", updated.ID, updated.Revision)
	return updated, nil
}

// DeleteAsset soft-deletes an asset with optimistic revision check.
func (s *Service) DeleteAsset(ctx context.Context, id string, expectedRev int64) error {
	if err := s.store.DeleteAsset(ctx, id, expectedRev); err != nil {
		return err
	}
	s.publishAssetEvent(ctx, "deleted", id, expectedRev+1)
	return nil
}

// OpenAssetContent satisfies kernel.VaultStore, opening "original", "thumb256",
// or "preview1024" as an io.ReadSeekCloser suitable for http.ServeContent.
func (s *Service) OpenAssetContent(ctx context.Context, id string, variant string) (io.ReadSeekCloser, string, int64, error) {
	rsc, meta, err := s.OpenContent(ctx, id, variant)
	if err != nil {
		return nil, "", 0, err
	}
	return rsc, meta.MIME, meta.Size, nil
}

// OpenContent opens an asset variant and returns streaming metadata (MIME,
// Size, ModTime, ETag, Immutable) for Vault HTTP endpoints and MediaServer.
func (s *Service) OpenContent(ctx context.Context, id string, variant string) (io.ReadSeekCloser, ContentMeta, error) {
	normVariant, err := normalizeVariant(variant)
	if err != nil {
		return nil, ContentMeta{}, err
	}

	asset, err := s.store.GetAsset(ctx, id)
	if err != nil {
		return nil, ContentMeta{}, err
	}
	if asset.Blob == nil {
		return nil, ContentMeta{}, domain.NewError(domain.ErrNotFound, "asset blob metadata not found")
	}

	if !cas.IsRaster(asset.Blob.MIME) {
		normVariant = "original"
	}
	if normVariant == "original" {
		f, err := s.cas.OpenObject(asset.BlobSHA256)
		if err != nil {
			return nil, ContentMeta{}, err
		}
		info, statErr := f.Stat()
		size := asset.Blob.Size
		modTime := asset.Blob.CreatedAt
		if statErr == nil {
			size = info.Size()
			if modTime.IsZero() {
				modTime = info.ModTime().UTC()
			}
		}
		return f, ContentMeta{
			AssetID:    asset.ID,
			BlobSHA256: asset.BlobSHA256,
			Variant:    normVariant,
			MIME:       asset.Blob.MIME,
			Size:       size,
			ModTime:    modTime,
			ETag:       fmt.Sprintf(`"sha256:%s:original"`, asset.BlobSHA256),
			Immutable:  false,
		}, nil
	}

	// Derived variant: thumb256 or preview1024.
	if f, mimeType, size, openErr := s.cas.OpenDerived(asset.BlobSHA256, normVariant); openErr == nil {
		modTime := asset.Blob.CreatedAt
		if info, statErr := f.Stat(); statErr == nil && modTime.IsZero() {
			modTime = info.ModTime().UTC()
		}
		return f, ContentMeta{
			AssetID:    asset.ID,
			BlobSHA256: asset.BlobSHA256,
			Variant:    normVariant,
			MIME:       mimeType,
			Size:       size,
			ModTime:    modTime,
			ETag:       fmt.Sprintf(`"sha256:%s:%s:v%d"`, asset.BlobSHA256, normVariant, analyze.AnalysisVersion),
			Immutable:  true,
		}, nil
	}

	// Wait for any in-flight async worker analyzing this blob, or analyze on demand.
	if waitCh := s.inFlightWait(asset.BlobSHA256); waitCh != nil {
		select {
		case <-waitCh:
		case <-ctx.Done():
			return nil, ContentMeta{}, ctx.Err()
		}
	} else if !s.readOnly {
		s.runAnalysisTask(analyzeTask{
			blob: cas.BlobInfo{
				SHA256: asset.BlobSHA256,
				Size:   asset.Blob.Size,
				MIME:   asset.Blob.MIME,
				Width:  asset.Blob.Width,
				Height: asset.Blob.Height,
			},
			assetID:  asset.ID,
			revision: asset.Revision,
		})
	}

	if f, mimeType, size, openErr := s.cas.OpenDerived(asset.BlobSHA256, normVariant); openErr == nil {
		modTime := asset.Blob.CreatedAt
		if info, statErr := f.Stat(); statErr == nil && modTime.IsZero() {
			modTime = info.ModTime().UTC()
		}
		return f, ContentMeta{
			AssetID:    asset.ID,
			BlobSHA256: asset.BlobSHA256,
			Variant:    normVariant,
			MIME:       mimeType,
			Size:       size,
			ModTime:    modTime,
			ETag:       fmt.Sprintf(`"sha256:%s:%s:v%d"`, asset.BlobSHA256, normVariant, analyze.AnalysisVersion),
			Immutable:  true,
		}, nil
	}

	// Read-only fallback if derived thumbnail has never been generated yet.
	if s.readOnly {
		return s.OpenContent(ctx, id, "original")
	}
	return nil, ContentMeta{}, domain.NewError(domain.ErrNotFound, "derived media variant not available")
}

func (s *Service) inFlightWait(sha256Hex string) <-chan struct{} {
	s.queueMu.Lock()
	defer s.queueMu.Unlock()
	return s.inFlight[sha256Hex]
}

func normalizeVariant(variant string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(variant)) {
	case "", "original":
		return "original", nil
	case "thumb256":
		return "thumb256", nil
	case "preview1024":
		return "preview1024", nil
	default:
		return "", domain.NewError(domain.ErrInvalidArgument, "variant must be one of original, thumb256, preview1024")
	}
}

// ListCollections delegates to store.ListCollections.
func (s *Service) ListCollections(ctx context.Context, kind domain.CollectionKind) ([]domain.Collection, error) {
	return s.store.ListCollections(ctx, kind)
}

// GetCollection delegates to store.GetCollection.
func (s *Service) GetCollection(ctx context.Context, id string) (domain.Collection, error) {
	return s.store.GetCollection(ctx, id)
}

// CreateCollection delegates to store.CreateCollection.
func (s *Service) CreateCollection(ctx context.Context, col domain.Collection) (domain.Collection, error) {
	return s.store.CreateCollection(ctx, col)
}

func (s *Service) UpdateCollection(ctx context.Context, id string, expectedRev int64, patch kernel.UpdateCollectionPatch) (domain.Collection, error) {
	return s.store.UpdateCollection(ctx, id, expectedRev, patch)
}

func (s *Service) DeleteCollection(ctx context.Context, id string, expectedRev int64) error {
	return s.store.DeleteCollection(ctx, id, expectedRev)
}

// UpsertCollectionItem delegates to store.UpsertCollectionItem.
func (s *Service) UpsertCollectionItem(ctx context.Context, item domain.CollectionItem) error {
	return s.store.UpsertCollectionItem(ctx, item)
}

// RemoveCollectionItem delegates to store.RemoveCollectionItem.
func (s *Service) RemoveCollectionItem(ctx context.Context, collectionID, assetID string) error {
	return s.store.RemoveCollectionItem(ctx, collectionID, assetID)
}

// CreateLink delegates to store.CreateLink.
func (s *Service) CreateLink(ctx context.Context, link domain.TemplateAssetLink) (domain.TemplateAssetLink, error) {
	return s.store.CreateLink(ctx, link)
}

// ListLinks delegates to store.ListLinks.
func (s *Service) ListLinks(ctx context.Context, solutionRef, role, locale string) ([]domain.TemplateAssetLink, error) {
	return s.store.ListLinks(ctx, solutionRef, role, locale)
}

// DeleteLink delegates to store.DeleteLink.
func (s *Service) DeleteLink(ctx context.Context, id string) error {
	return s.store.DeleteLink(ctx, id)
}

// SweepUnreferencedBlobs runs 30-day mark-and-sweep GC across SQLite and CAS.
func (s *Service) SweepUnreferencedBlobs(ctx context.Context, retention time.Duration) ([]string, error) {
	return s.store.SweepUnreferencedBlobs(ctx, time.Now().UTC(), retention, s.cas.DeleteBlob)
}

// EvaluateAssetSlotQA evaluates a stored asset's analysis metrics against its slot contract.
func (s *Service) EvaluateAssetSlotQA(ctx context.Context, id string) (analyze.SlotQAResult, error) {
	asset, err := s.store.GetAsset(ctx, id)
	if err != nil {
		return analyze.SlotQAResult{}, err
	}
	return analyze.EvaluateBlobSlotQA(asset.Slot, asset.Blob), nil
}
