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
	"unicode/utf8"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/store"
)

var _ kernel.VaultStore = (*Service)(nil)

type Config struct {
	Maker          PreviewMaker
	VaultDir       string
	EventHub       kernel.EventHub
	Workers        int
	ReadOnly       bool
	MaxBlobBytes   int64
	MaxImagePixels int64
	OnAnalyzed     func(ctx context.Context, casStore *cas.Store, sqlStore *store.Store, sha256Hex string)
	OnMutate       func(op, assetID string)
}

type ContentMeta struct {
	OriginalName, Format                     string
	AssetID, BlobSHA256, Variant, MIME, ETag string
	Size                                     int64
	ModTime                                  time.Time
	Immutable                                bool
}

type analyzeTask struct {
	blob     cas.BlobInfo
	assetID  string
	revision int64
}

type Service struct {
	maker        PreviewMaker
	extra        []analyzeTask
	previewLocks [64]sync.Mutex
	cas          *cas.Store
	store        *store.Store
	events       kernel.EventHub
	readOnly     bool
	workers      int
	onAnalyzed   func(ctx context.Context, casStore *cas.Store, sqlStore *store.Store, sha256Hex string)
	onMutate     func(op, assetID string)
	unheard      [][2]string // changes nobody was told about yet: operation and asset
	mutateMu     sync.Mutex
	logf         func(format string, args ...any) // hears one line when the trash changed; the standard log unless SetLogf
	// contentLock: an import (Put + insert) takes the read side, deleting for good the write side, so an import can
	// never find and reuse a file that is about to go.
	contentLock sync.RWMutex
	ctx         context.Context
	cancel      context.CancelFunc
	wg          sync.WaitGroup
	queueMu     sync.Mutex
	closed      bool
	pending     []analyzeTask
	inFlight    map[string]chan struct{}
	refresh     map[string]analyzeTask
	active      int
	cond        *sync.Cond
}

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
		if err == nil {
			sqlStore, err = store.OpenReadOnly(ctx, dbPath)
		}
	} else {
		casStore, err = cas.NewWithLimits(vaultDir, cfg.MaxBlobBytes, cfg.MaxImagePixels)
		if err == nil {
			sqlStore, err = store.Open(ctx, dbPath)
		}
	}
	if err != nil {
		return nil, err
	}
	workers := cfg.Workers
	if workers <= 0 {
		workers = max(1, runtime.NumCPU()/2)
	}
	svcCtx, cancel := context.WithCancel(context.Background())
	s := &Service{
		cas: casStore, store: sqlStore, events: cfg.EventHub, readOnly: cfg.ReadOnly, workers: workers,
		onAnalyzed: cfg.OnAnalyzed, onMutate: cfg.OnMutate, ctx: svcCtx, cancel: cancel, inFlight: map[string]chan struct{}{}, refresh: map[string]analyzeTask{},
	}
	s.cond = sync.NewCond(&s.queueMu)
	if !cfg.ReadOnly {
		s.startPreviews(cfg.Maker)
		for i := 0; i < workers; i++ {
			s.wg.Add(1)
			go s.workerLoop(false)
		}
	}
	return s, nil
}

func (s *Service) CAS() *cas.Store     { return s.cas }
func (s *Service) Store() *store.Store { return s.store }
func (s *Service) Workers() int        { return s.workers }
func (s *Service) ReadOnly() bool      { return s.readOnly }

// SetOnMutate names who hears about changes. Work left over from before a restart begins with the service, and the index
// is filled only after that, so what changed in between is told again here.
func (s *Service) SetOnMutate(fn func(op, assetID string)) {
	s.mutateMu.Lock()
	early := s.unheard
	s.onMutate, s.unheard = fn, nil
	s.mutateMu.Unlock()
	if fn != nil {
		for _, m := range early {
			fn(m[0], m[1])
		}
	}
}

// SetLogf names who hears one line when something went, or could not go, in the trash.
func (s *Service) SetLogf(fn func(format string, args ...any)) {
	s.mutateMu.Lock()
	s.logf = fn
	s.mutateMu.Unlock()
}

func (s *Service) notifyMutate(op, assetID string) {
	s.mutateMu.Lock()
	fn := s.onMutate
	if fn == nil {
		s.unheard = append(s.unheard, [2]string{op, assetID})
	}
	s.mutateMu.Unlock()
	if fn != nil {
		fn(op, assetID)
	}
}

func (s *Service) Close() error {
	s.queueMu.Lock()
	if !s.closed {
		s.closed, s.pending, s.extra = true, nil, nil
		for sha, ch := range s.inFlight {
			close(ch)
			delete(s.inFlight, sha)
		}
		s.cancel()
		s.cond.Broadcast()
	}
	s.queueMu.Unlock()
	s.wg.Wait()
	return s.store.Close()
}

func (s *Service) WaitIdle(ctx context.Context) error {
	stop := context.AfterFunc(ctx, func() {
		s.queueMu.Lock()
		s.cond.Broadcast()
		s.queueMu.Unlock()
	})
	defer stop()
	s.queueMu.Lock()
	defer s.queueMu.Unlock()
	for ctx.Err() == nil && !s.closed && (len(s.pending)+len(s.extra) > 0 || s.active > 0) {
		s.cond.Wait()
	}
	return ctx.Err()
}

func (s *Service) enqueueAnalysis(task analyzeTask) {
	if s.readOnly {
		return
	}
	s.queueMu.Lock()
	defer s.queueMu.Unlock()
	if s.closed {
		return
	}
	if _, already := s.inFlight[task.blob.SHA256]; already {
		s.refresh[task.blob.SHA256] = task
		return
	}
	s.inFlight[task.blob.SHA256] = make(chan struct{})
	if cas.IsRaster(task.blob.MIME) || task.blob.MediaKind == domain.MediaAudio {
		s.pending = append(s.pending, task)
	} else {
		s.extra = append(s.extra, task)
	}
	s.cond.Broadcast()
}

func (s *Service) workerLoop(extra bool) {
	queue := &s.pending
	if extra {
		queue = &s.extra
		s.catchUp()
	}
	defer s.wg.Done()
	for {
		s.queueMu.Lock()
		for !s.closed && len(*queue) == 0 {
			s.cond.Wait()
		}
		if s.closed {
			s.queueMu.Unlock()
			return
		}
		task := (*queue)[0]
		*queue = (*queue)[1:]
		s.active++
		s.queueMu.Unlock()

		s.runAnalysisTask(task)

		s.queueMu.Lock()
		if again, ok := s.refresh[task.blob.SHA256]; ok && !s.closed {
			delete(s.refresh, task.blob.SHA256)
			*queue = append(*queue, again)
		} else if ch, ok := s.inFlight[task.blob.SHA256]; ok {
			close(ch)
			delete(s.inFlight, task.blob.SHA256)
		}
		s.active--
		s.cond.Broadcast()
		s.queueMu.Unlock()
	}
}

func (s *Service) publishAssetEvent(ctx context.Context, op, assetID string, revision int64) {
	if s.events != nil {
		_, _ = s.events.Publish(ctx, domain.EventVaultAsset, domain.VaultAssetPayload{Op: op, AssetID: assetID, Revision: revision})
	}
}

func (s *Service) IngestAsset(ctx context.Context, in kernel.IngestAssetInput) (domain.Asset, bool, error) {
	if s.readOnly {
		return domain.Asset{}, false, domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode; leader daemon required for ingest")
	}
	if in.Reader == nil {
		return domain.Asset{}, false, domain.NewError(domain.ErrInvalidArgument, "asset reader is required")
	}
	// An import and deleting for good exclude each other through this lock: a file that is found here is not one
	// that is about to go.
	s.contentLock.RLock()
	defer s.contentLock.RUnlock()
	blobInfo, err := s.cas.PutMedia(in.Reader, in.FilenameHint)
	if err != nil {
		return domain.Asset{}, false, err
	}
	if blobInfo.DedupeHit {
		existing, found, findErr := s.store.FindActiveAssetByBlobSHA(ctx, blobInfo.SHA256)
		if findErr != nil {
			return domain.Asset{}, false, findErr
		}
		if found {
			if err := s.refine(ctx, &existing, blobInfo, in.FilenameHint); err != nil {
				return domain.Asset{}, false, err
			}
			return existing, true, nil
		}
	}
	excerpt, lang := strings.TrimSpace(in.Excerpt), strings.TrimSpace(in.Language)
	if lang == "" && in.FilenameHint != "" {
		lang = cas.LanguageForFilename(in.FilenameHint)
	}
	if excerpt == "" && (blobInfo.MIME == "text/plain" || blobInfo.MIME == "text/markdown" || blobInfo.MIME == "application/json" || blobInfo.MIME == "text/html") {
		excerpt = s.extractTextExcerpt(blobInfo.SHA256, 320)
	}
	title := strings.TrimSpace(in.Title)
	if title == "" && in.FilenameHint != "" {
		base := filepath.Base(strings.ReplaceAll(in.FilenameHint, "\\", "/"))
		title = strings.TrimSuffix(base, filepath.Ext(base))
	}
	if title == "" {
		title = "Untitled Spark"
	}
	tags := append([]domain.AssetTag(nil), in.Tags...)
	if lang != "" && lang != "text" {
		if t, err := domain.ParseTag("lang:" + lang); err == nil {
			tags = append(tags, t)
		}
	}
	now := time.Now().UTC()
	asset, err := s.store.CreateAsset(ctx, domain.Asset{
		OriginalName: in.FilenameHint, Title: title, Note: strings.TrimSpace(in.Note), Summary: strings.TrimSpace(in.Summary), Excerpt: excerpt, Language: lang,
		Stage: in.Stage, Rating: in.Rating, SourceType: in.SourceType, SourceURL: strings.TrimSpace(in.SourceURL),
		SourceLabel: store.SanitizeSourceLabel(in.SourceLabel), Rights: in.Rights, Sensitivity: in.Sensitivity,
		QAStatus: in.QAStatus, Tags: tags, CreatedAt: now, UpdatedAt: now,
	}, domain.BlobMeta{
		Format: blobInfo.Format, Family: blobInfo.Family, SHA256: blobInfo.SHA256, Size: blobInfo.Size, MIME: blobInfo.MIME, MediaKind: blobInfo.MediaKind,
		DurationMS: blobInfo.DurationMS, Width: blobInfo.Width, Height: blobInfo.Height, CreatedAt: now,
	})
	if err != nil {
		return domain.Asset{}, false, err
	}
	if in.CollectionID != "" {
		_ = s.store.UpsertCollectionItem(ctx, domain.CollectionItem{CollectionID: in.CollectionID, AssetID: asset.ID})
		if refreshed, rErr := s.store.GetAsset(ctx, asset.ID); rErr == nil {
			asset = refreshed
		}
	}
	s.notifyMutate("created", asset.ID)
	s.publishAssetEvent(ctx, "created", asset.ID, asset.Revision)

	return asset, blobInfo.DedupeHit, nil
}

// ReplaceFile gives an asset the file, title, summary and excerpt of in, as when the text of a page arrives after its link
// was saved. What the person did with the asset stays: its tags, folders and note.
func (s *Service) ReplaceFile(ctx context.Context, id string, in kernel.IngestAssetInput) (domain.Asset, error) {
	if s.readOnly {
		return domain.Asset{}, domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode; leader daemon required for ingest")
	}
	s.contentLock.RLock() // as in IngestAsset
	defer s.contentLock.RUnlock()
	file, err := s.cas.PutMedia(in.Reader, in.FilenameHint)
	if err != nil {
		return domain.Asset{}, err
	}
	if err := s.store.PutAssetFile(ctx, id, domain.BlobMeta{
		Format: file.Format, Family: file.Family, SHA256: file.SHA256, Size: file.Size, MIME: file.MIME, MediaKind: file.MediaKind,
		DurationMS: file.DurationMS, Width: file.Width, Height: file.Height, CreatedAt: time.Now().UTC(),
	}); err != nil {
		return domain.Asset{}, err
	}
	title, summary, excerpt := strings.TrimSpace(in.Title), strings.TrimSpace(in.Summary), strings.TrimSpace(in.Excerpt)
	return s.UpdateAsset(ctx, id, 0, kernel.UpdateAssetPatch{Title: &title, Summary: &summary, Excerpt: &excerpt})
}

func (s *Service) extractTextExcerpt(sha string, maxRunes int) string {
	f, err := s.cas.OpenObject(sha)
	if err != nil {
		return ""
	}
	defer f.Close()
	buf := make([]byte, maxRunes*4)
	n, _ := io.ReadFull(f, buf)
	raw := string(buf[:n])
	if !utf8.ValidString(raw) {
		return ""
	}
	raw = domain.RedactSensitiveText(strings.TrimSpace(raw))
	if runes := []rune(raw); len(runes) > maxRunes {
		return strings.TrimSpace(string(runes[:maxRunes])) + "…"
	}
	return raw
}

func (s *Service) GetAsset(ctx context.Context, id string) (domain.Asset, error) {
	return s.store.GetAsset(ctx, id)
}

// GetTrashedAsset reads an asset that lies in the trash.
func (s *Service) GetTrashedAsset(ctx context.Context, id string) (domain.Asset, error) {
	return s.store.GetTrashedAsset(ctx, id)
}
func (s *Service) ListAssets(ctx context.Context, q kernel.ListAssetsQuery) (kernel.AssetPage, error) {
	return s.store.ListAssets(ctx, q)
}
func (s *Service) UpdateAsset(ctx context.Context, id string, expectedRev int64, patch kernel.UpdateAssetPatch) (domain.Asset, error) {
	updated, err := s.store.UpdateAsset(ctx, id, expectedRev, patch)
	if err != nil {
		return domain.Asset{}, err
	}
	s.notifyMutate("updated", updated.ID)
	s.publishAssetEvent(ctx, "updated", updated.ID, updated.Revision)
	return updated, nil
}
func (s *Service) DeleteAsset(ctx context.Context, id string, expectedRev int64) error {
	if err := s.store.DeleteAsset(ctx, id, expectedRev); err != nil {
		return err
	}
	s.notifyMutate("deleted", id)
	s.publishAssetEvent(ctx, "deleted", id, expectedRev+1)
	return nil
}

func (s *Service) OpenAssetContent(ctx context.Context, id, variant string) (io.ReadSeekCloser, string, int64, error) {
	rsc, meta, err := s.OpenContent(ctx, id, variant)
	if err != nil {
		return nil, "", 0, err
	}
	return rsc, meta.MIME, meta.Size, nil
}

func (s *Service) OpenContent(ctx context.Context, id, variant string) (io.ReadSeekCloser, ContentMeta, error) {
	return s.openContent(ctx, id, variant, false)
}

// OpenTrashedContent serves an asset that lies in the trash, for the addresses in the trash list that carry trashed=1.
func (s *Service) OpenTrashedContent(ctx context.Context, id, variant string) (io.ReadSeekCloser, ContentMeta, error) {
	return s.openContent(ctx, id, variant, true)
}

func (s *Service) openContent(ctx context.Context, id, variant string, trashed bool) (io.ReadSeekCloser, ContentMeta, error) {
	normVariant, err := normalizeVariant(variant)
	if err != nil {
		return nil, ContentMeta{}, err
	}
	var asset domain.Asset
	if trashed {
		asset, err = s.store.GetTrashedAsset(ctx, id)
	} else {
		asset, err = s.store.GetAsset(ctx, id)
	}
	if err != nil {
		return nil, ContentMeta{}, err
	}
	if asset.Blob == nil {
		return nil, ContentMeta{}, domain.NewError(domain.ErrNotFound, "asset blob metadata not found")
	}
	if asset.Blob.MIME == "image/svg+xml" && (normVariant == "thumb256" || normVariant == "preview1024") {
		normVariant = "original"
	}
	if normVariant == "original" {
		f, err := s.cas.OpenObject(asset.BlobSHA256)
		if err != nil {
			return nil, ContentMeta{}, err
		}
		size, modTime := asset.Blob.Size, asset.Blob.CreatedAt
		if info, statErr := f.Stat(); statErr == nil {
			size = info.Size()
			if modTime.IsZero() {
				modTime = info.ModTime().UTC()
			}
		}
		return f, ContentMeta{
			OriginalName: asset.OriginalName, Format: asset.Blob.Format, AssetID: asset.ID, BlobSHA256: asset.BlobSHA256, Variant: normVariant, MIME: asset.Blob.MIME,
			Size: size, ModTime: modTime, ETag: fmt.Sprintf(`"sha256:%s:original"`, asset.BlobSHA256),
		}, nil
	}
	// Capture the signal first so completion between the file lookup and the wait cannot be missed.
	var waitCh <-chan struct{}
	if cas.IsRaster(asset.Blob.MIME) || asset.Blob.MediaKind == domain.MediaAudio {
		waitCh = s.inFlightWait(asset.BlobSHA256)
	}
	for {
		if f, mimeType, size, openErr := s.cas.OpenDerived(asset.BlobSHA256, normVariant); openErr == nil {
			return f, derivedMeta(asset, normVariant, mimeType, size), nil
		}
		if waitCh == nil {
			break
		}
		select {
		case <-waitCh:
		case <-time.After(3 * time.Second):
		case <-s.ctx.Done():
			return nil, ContentMeta{}, s.ctx.Err()
		case <-ctx.Done():
			return nil, ContentMeta{}, ctx.Err()
		}
		waitCh = nil
	}
	return nil, ContentMeta{}, domain.NewError(domain.ErrNotFound, "derived media variant not available")
}

func derivedMeta(asset domain.Asset, variant, mimeType string, size int64) ContentMeta {
	return ContentMeta{
		AssetID: asset.ID, BlobSHA256: asset.BlobSHA256, Variant: variant, MIME: mimeType, Size: size, ModTime: asset.Blob.CreatedAt,
		ETag: fmt.Sprintf(`"sha256:%s:%s:v%d"`, asset.BlobSHA256, variant, store.PreviewVersion), Immutable: true,
	}
}

func (s *Service) inFlightWait(sha string) <-chan struct{} {
	s.queueMu.Lock()
	defer s.queueMu.Unlock()
	return s.inFlight[sha]
}

func normalizeVariant(v string) (string, error) {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "", "original":
		return "original", nil
	case "thumb256", "preview1024", "display", "sheet", "text", "turntable", "strip":
		return strings.ToLower(strings.TrimSpace(v)), nil
	default:
		return "", domain.NewError(domain.ErrInvalidArgument, "unknown content variant")
	}
}

func (s *Service) ListCollections(ctx context.Context, kind domain.CollectionKind) ([]domain.Collection, error) {
	return s.store.ListCollections(ctx, kind)
}
func (s *Service) GetCollection(ctx context.Context, id string) (domain.Collection, error) {
	return s.store.GetCollection(ctx, id)
}
func (s *Service) CreateCollection(ctx context.Context, col domain.Collection) (domain.Collection, error) {
	return s.store.CreateCollection(ctx, col)
}
func (s *Service) UpdateCollection(ctx context.Context, id string, expectedRev int64, patch kernel.UpdateCollectionPatch) (domain.Collection, error) {
	return s.store.UpdateCollection(ctx, id, expectedRev, patch)
}
func (s *Service) DeleteCollection(ctx context.Context, id string, expectedRev int64) error {
	return s.store.DeleteCollection(ctx, id, expectedRev)
}
func (s *Service) UpsertCollectionItem(ctx context.Context, item domain.CollectionItem) error {
	return s.store.UpsertCollectionItem(ctx, item)
}
func (s *Service) RemoveCollectionItem(ctx context.Context, collectionID, assetID string) error {
	return s.store.RemoveCollectionItem(ctx, collectionID, assetID)
}
func (s *Service) SweepUnreferencedBlobs(ctx context.Context, retention time.Duration) ([]string, error) {
	s.contentLock.Lock()
	defer s.contentLock.Unlock()
	return s.store.SweepUnreferencedBlobs(ctx, time.Now().UTC(), retention, s.cas.DeleteBlob)
}
