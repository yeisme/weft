package ingest

import (
	"context"
	"image"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/format"
)

// SetCover makes img the preview of an asset that has none of its own, such as a saved link. It never replaces a preview
// that was made from the file itself.
func (s *Service) SetCover(ctx context.Context, id string, img image.Image) error {
	if img == nil {
		return nil
	}
	if s.readOnly {
		return domain.NewError(domain.ErrDaemonRequired, "read-only vault")
	}
	a, err := s.store.GetAsset(ctx, id)
	if err != nil || a.Blob == nil {
		return err
	}
	// The file is looked at first. That is where its text for search comes from, and a later look would put "no preview"
	// over the cover.
	s.runAnalysisTask(analyzeTask{blob: cas.BlobInfo{SHA256: a.BlobSHA256}})
	lock := s.previewLock(a.BlobSHA256)
	lock.Lock()
	defer lock.Unlock()
	b, err := s.store.GetBlob(ctx, a.BlobSHA256)
	if err != nil || b.Preview == domain.PreviewReady {
		return err
	}
	f, ok := format.ByID(b.Format)
	if !ok {
		f = format.Unknown
	}
	if err := s.picture(&b, f, img); err != nil {
		return err
	}
	b.Preview, b.PreviewNote = domain.PreviewReady, ""
	if b.Facts == nil {
		b.Facts = &domain.BlobFacts{}
	}
	// The last argument keeps the stored text as it is.
	if err := s.store.SavePreview(ctx, b, "web-cover", "", b.Format, true); err != nil {
		return err
	}
	s.notifyMutate("analyzed", a.ID)
	s.publishAssetEvent(ctx, "analyzed", a.ID, a.Revision)
	return nil
}
