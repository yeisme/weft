package ingest

import (
	"context"
	"image"
	"io"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/format"
)

type ClientFacts struct {
	Width     int   `json:"width"`
	Height    int   `json:"height"`
	Duration  int64 `json:"duration_ms"`
	Pages     int   `json:"pages"`
	Glyphs    int   `json:"glyphs"`
	Triangles int   `json:"triangles"`
}

func (s *Service) AcceptPreview(ctx context.Context, id string, r io.ReadSeeker, in ClientFacts) error {
	if s.readOnly {
		return domain.NewError(domain.ErrDaemonRequired, "read-only vault")
	}
	a, err := s.GetAsset(ctx, id)
	if err != nil {
		return err
	}
	if a.Blob == nil || a.Blob.Preview != domain.PreviewClient && a.Blob.Preview != domain.PreviewNone {
		return domain.NewError(domain.ErrRepoBusy, "preview already made or pending")
	}
	lock := s.previewLock(a.BlobSHA256)
	lock.Lock()
	defer lock.Unlock()
	b, err := s.store.GetBlob(ctx, a.BlobSHA256)
	if err != nil {
		return err
	}
	if b.Preview != domain.PreviewClient && b.Preview != domain.PreviewNone {
		return domain.NewError(domain.ErrRepoBusy, "preview already made or pending")
	}
	cfg, kind, err := image.DecodeConfig(r)
	if err != nil || kind != "png" && kind != "jpeg" && kind != "webp" || cfg.Height <= 0 || cfg.Width <= 0 {
		return domain.NewError(domain.ErrInvalidArgument, "preview requires PNG, JPEG or WebP")
	}
	if cfg.Width > 40_000_000/cfg.Height {
		return domain.NewError(domain.ErrPayloadTooLarge, "preview exceeds 40 million pixels")
	}
	if _, err = r.Seek(0, 0); err != nil {
		return err
	}
	img, _, err := image.Decode(r)
	if err != nil {
		return domain.NewError(domain.ErrInvalidArgument, "invalid preview")
	}
	if b.Facts == nil {
		b.Facts = &domain.BlobFacts{}
	}
	fill := func(dst *int, n int) {
		if *dst == 0 && n > 0 {
			*dst = n
		}
	}
	fill(&b.Width, in.Width)
	fill(&b.Height, in.Height)
	fill(&b.Facts.Pages, in.Pages)
	fill(&b.Facts.Glyphs, in.Glyphs)
	fill(&b.Facts.Triangles, in.Triangles)
	if b.DurationMS == 0 && in.Duration > 0 {
		b.DurationMS = in.Duration
	}
	f, _ := format.ByID(b.Format)
	if err = s.picture(&b, f, img); err != nil {
		return err
	}
	b.Preview, b.PreviewNote = domain.PreviewReady, ""
	if err = s.store.SavePreview(ctx, b, "client", "", b.Format, true); err != nil {
		return err
	}
	s.notifyMutate("analyzed", id)
	s.publishAssetEvent(ctx, "analyzed", id, a.Revision)
	return nil
}
