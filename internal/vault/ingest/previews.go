package ingest

import (
	"bytes"
	"context"
	"image"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/analyze"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/format"
	"github.com/yeisme/weft/internal/vault/phash/dct"
	"github.com/yeisme/weft/internal/vault/preview"
	"github.com/yeisme/weft/internal/vault/store"
)

type PreviewMaker interface {
	Make(context.Context, preview.Source) (preview.Result, error)
}

func (s *Service) startPreviews(m PreviewMaker) {
	tmp := filepath.Join(s.cas.Root(), "tmp")
	entries, _ := os.ReadDir(tmp)
	cutoff := time.Now().Add(-24 * time.Hour)
	for _, entry := range entries {
		if !entry.IsDir() || !strings.HasPrefix(entry.Name(), "open-") {
			continue
		}
		if info, err := entry.Info(); err == nil && info.ModTime().Before(cutoff) {
			_ = os.RemoveAll(filepath.Join(tmp, entry.Name()))
		}
	}
	if m == nil {
		m = preview.New(preview.Options{TempDir: tmp, MaxPixels: s.cas.MaxPixels()})
	}
	s.maker = m
	s.store.OnCreate = s.queueAsset
	s.active++
	s.wg.Add(1)
	go s.workerLoop(true)
}

func (s *Service) queueAsset(a domain.Asset) {
	if a.Blob == nil {
		return
	}
	s.enqueueAnalysis(analyzeTask{assetID: a.ID, revision: a.Revision, blob: cas.BlobInfo{SHA256: a.BlobSHA256, MIME: a.Blob.MIME, MediaKind: a.Blob.MediaKind}})
}

func (s *Service) catchUp() {
	defer func() { s.queueMu.Lock(); s.active--; s.cond.Broadcast(); s.queueMu.Unlock() }()
	// Close each page before opening any files. A damaged object cannot stall the next page.
	var date, sha string
	for s.ctx.Err() == nil {
		rows, err := s.store.DB().QueryContext(s.ctx, `SELECT b.created_at,b.sha256 FROM blobs b LEFT JOIN blob_facts f ON f.blob_sha256=b.sha256
 WHERE (f.version IS NULL OR f.version<? OR f.preview='pending') AND (?='' OR (b.created_at,b.sha256)<(?,?))
 ORDER BY b.created_at DESC,b.sha256 DESC LIMIT 64`, store.PreviewVersion, date, date, sha)
		if err != nil {
			return
		}
		var page []string
		for rows.Next() {
			if rows.Scan(&date, &sha) != nil {
				break
			}
			page = append(page, sha)
		}
		rows.Close()
		for _, key := range page {
			if s.ctx.Err() != nil {
				return
			}
			s.runAnalysisTask(analyzeTask{blob: cas.BlobInfo{SHA256: key}})
		}
		if len(page) < 64 {
			return
		}
	}
}

func (s *Service) previewLock(sha string) *sync.Mutex {
	return &s.previewLocks[(int(sha[0])*17+int(sha[1]))%len(s.previewLocks)]
}

func (s *Service) refine(ctx context.Context, a *domain.Asset, b cas.BlobInfo, name string) error {
	if a.Blob == nil || a.Blob.Format == b.Format || b.Format == "other" {
		return nil
	}
	hint, _ := format.ForName(name)
	if a.Blob.Format != "" && a.Blob.Format != "other" && (hint.ID != b.Format || b.Format == "txt") {
		return nil
	}
	f, _ := format.ByID(b.Format)
	if err := s.store.RefineFormat(ctx, *a, name, f); err != nil {
		return err
	}
	fresh, err := s.store.GetAsset(ctx, a.ID)
	if err != nil {
		return err
	}
	*a = fresh
	s.queueAsset(fresh)
	s.notifyMutate("updated", fresh.ID)
	return nil
}

func (s *Service) runAnalysisTask(task analyzeTask) {
	sha := task.blob.SHA256
	if s.ctx.Err() != nil || !cas.IsValidSHA256(sha) {
		return
	}
	lock := s.previewLock(sha)
	lock.Lock()
	defer lock.Unlock()
	ctx := s.ctx
	var version int
	if s.store.DB().QueryRowContext(ctx, `SELECT version FROM blob_facts WHERE blob_sha256=? AND preview!='pending'`, sha).Scan(&version) == nil && version >= store.PreviewVersion {
		return
	}
	a, found, err := s.store.FindActiveAssetByBlobSHA(ctx, sha)
	if err != nil || !found || a.Blob == nil {
		return
	}
	task.assetID, task.revision = a.ID, a.Revision
	b := *a.Blob
	file, err := s.cas.OpenObject(sha)
	if err != nil {
		return
	}
	name := a.OriginalName
	if name == "" {
		for _, old := range format.All() {
			if old.MIME == b.MIME && len(old.Exts) > 0 {
				name = "file" + old.Exts[0]
				break
			}
		}
	}
	f := format.Detect(file, b.Size, name)
	src := preview.Source{Path: file.Name(), Name: name, Format: f, Size: b.Size}
	file.Close()
	b.Format, b.Family, b.MIME, b.MediaKind = f.ID, string(f.Family), f.MIME, f.Kind
	task.blob = cas.BlobInfo{SHA256: sha, MIME: f.MIME, MediaKind: f.Kind, Size: b.Size, Width: b.Width, Height: b.Height}
	reuse, ready := s.cachedAnalysis(b, f)
	maker := s.maker
	if reuse && f.Family == format.Audio && s.hasDerived(sha, preview.FilePlay) {
		// The sound reader should not transcode an existing playback copy.
		if _, ok := maker.(*preview.Maker); ok {
			maker = preview.New(preview.Options{NoTools: true})
		}
	}
	out, err := maker.Make(ctx, src)
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		out = preview.Result{Note: preview.NoteDamaged}
	}
	// EXIF may supply an upright replacement even when all older variants exist.
	reuse = reuse && out.Image == nil && len(out.Files) == 0
	if !reuse {
		b.PreviewWidth, b.PreviewHeight = 0, 0
		ready = f.ID == "svg"
	} else if ready && b.PreviewWidth == 0 && f.Family == format.Audio {
		if file, _, _, err := s.cas.OpenDerived(sha, "preview1024"); err == nil {
			cfg, _, _ := image.DecodeConfig(file)
			file.Close()
			b.PreviewWidth, b.PreviewHeight = cfg.Width, cfg.Height
		}
	}
	if !reuse && cas.IsRaster(f.MIME) {
		var result analyze.Result
		var e error
		if out.Image != nil {
			result, e = analyze.PersistImage(s.cas, task.blob, out.Image)
			b.PreviewWidth, b.PreviewHeight = result.Width, result.Height
			if out.Width > 0 && out.Height > 0 {
				result.Width, result.Height = out.Width, out.Height
			}
			hash := dct.ComputeDCT64(out.Image)
			b.PHash = &hash
		} else {
			result, e = analyze.AnalyzeAndPersist(s.cas, task.blob)
		}
		if e == nil {
			if s.store.UpdateBlobAnalysis(ctx, result.BlobAnalysis()) != nil {
				return
			}
			b.Width, b.Height = result.Width, result.Height
			b.Palette = result.Palette
			ready = true
			if !format.ShowsOriginal(f, result.Width, result.Height) && out.Image == nil {
				if p, _, _, e := s.cas.OpenDerived(sha, "preview1024"); e == nil {
					out.Image, _, _ = image.Decode(p)
					p.Close()
				}
			}
		} else if out.Image == nil {
			if b.Height > 0 && int64(b.Width) > s.cas.MaxPixels()/int64(b.Height) {
				out.Note = preview.NoteTooLarge
			} else if out.Note == "" || out.Note == preview.NoteUnsupported {
				out.Note = preview.NoteDamaged
			}
		}
	} else if !reuse && f.Family == format.Audio {
		if cover := s.analyzeSound(task); cover != nil {
			out.Image = cover
		}
	}
	if b.Width == 0 {
		b.Width = out.Width
	}
	if b.Height == 0 {
		b.Height = out.Height
	}
	if b.DurationMS == 0 {
		b.DurationMS = out.DurationMS
	}
	b.Facts = &out.Facts
	b.Preview, b.PreviewNote = domain.PreviewNone, out.Note
	if f.Family == format.Audio || f.Text && f.Browser == format.Yes && f.ID != "pdf" {
		b.PreviewNote = ""
	} else if b.PreviewNote == "" {
		b.PreviewNote = preview.NoteUnsupported
	}
	if out.Client {
		b.Preview = domain.PreviewClient
	}
	for file, data := range out.Files {
		switch file {
		case preview.FilePlay, preview.FileSheet, preview.FileTurntable, preview.FileStrip:
			if s.cas.WriteDerivedAtomic(sha, file, data) != nil {
				return
			}
		}
	}
	out.Facts.Views = nil
	for _, view := range []string{"strip", "turntable", "sheet"} {
		if s.hasDerived(sha, view) {
			out.Facts.Views = append(out.Facts.Views, view)
		}
	}
	if out.Text != "" && s.cas.WriteDerivedAtomic(sha, preview.FileText, []byte(out.Text)) != nil {
		return
	}
	if out.Image != nil && (!ready || !format.ShowsOriginal(f, b.Width, b.Height)) {
		if s.picture(&b, f, out.Image) != nil {
			return
		}
		ready = true
	}
	if ready {
		if b.PreviewWidth == 0 {
			b.PreviewWidth, b.PreviewHeight = b.Width, b.Height
		}
		b.Preview, b.PreviewNote = domain.PreviewReady, ""
	}
	if s.store.SavePreview(ctx, b, out.By, out.Text, a.Blob.Format, false) != nil {
		return
	}
	if !reuse && s.onAnalyzed != nil && cas.IsRaster(f.MIME) && ready {
		s.onAnalyzed(ctx, s.cas, s.store, sha)
	}
	s.notifyMutate("analyzed", a.ID)
	// Catching up on a large library must not make every open window load it again for facts it does not show.
	if reuse && b.MIME == a.Blob.MIME && b.MediaKind == a.Blob.MediaKind && (a.Blob.Preview == "" || a.Blob.Preview == b.Preview) {
		return
	}
	s.publishAssetEvent(ctx, "analyzed", a.ID, a.Revision)
}

func (s *Service) cachedAnalysis(b domain.BlobMeta, f format.Format) (reuse, ready bool) {
	if b.AnalysisVersion < analyze.AnalysisVersion || !cas.IsRaster(f.MIME) && f.Family != format.Audio {
		return false, false
	}
	thumb, large := s.hasDerived(b.SHA256, "thumb256"), s.hasDerived(b.SHA256, "preview1024")
	if f.Family == format.Audio && !thumb && !large && b.Preview != domain.PreviewReady {
		return true, false
	}
	if !thumb || !large {
		return false, false
	}
	if cas.IsRaster(f.MIME) && !format.ShowsOriginal(f, b.Width, b.Height) && !s.hasDerived(b.SHA256, "display") {
		return false, false
	}
	return true, true
}

func (s *Service) hasDerived(sha, variant string) bool {
	f, _, size, err := s.cas.OpenDerived(sha, variant)
	if err != nil {
		return false
	}
	f.Close()
	return size > 0
}

func (s *Service) picture(b *domain.BlobMeta, f format.Format, img image.Image) error {
	b.PreviewWidth, b.PreviewHeight = img.Bounds().Dx(), img.Bounds().Dy()
	result := analyze.AnalyzeImage(img)
	thumb, large, ext, err := analyze.GenerateVariants(img, result.HasAlpha)
	if err != nil {
		return err
	}
	if err = s.cas.WriteDerivedAtomic(b.SHA256, "thumb256."+ext, thumb); err != nil {
		return err
	}
	if err = s.cas.WriteDerivedAtomic(b.SHA256, "preview1024."+ext, large); err != nil {
		return err
	}
	if !format.ShowsOriginal(f, b.Width, b.Height) && f.Family != format.Audio {
		var buf bytes.Buffer
		if result.HasAlpha {
			err = png.Encode(&buf, img)
		} else {
			err = jpeg.Encode(&buf, img, &jpeg.Options{Quality: 88})
		}
		if err != nil {
			return err
		}
		if err = s.cas.WriteDerivedAtomic(b.SHA256, "display."+ext, buf.Bytes()); err != nil {
			return err
		}
	}
	hash := dct.ComputeDCT64(img)
	b.PHash, b.Palette = &hash, result.Palette
	return nil
}

func (s *Service) analyzeSound(task analyzeTask) image.Image {
	res, err := analyze.AnalyzeAudioAndPersist(s.cas, task.blob)
	if err != nil {
		return nil
	}
	_ = s.store.UpsertAudioAnalysis(s.ctx, task.assetID, task.blob.SHA256, res.DurationMS, res.Palette, analyze.AnalysisVersion, domain.AudioTrack{
		AssetID:       task.assetID,
		Title:         res.Title,
		Artist:        res.Artist,
		Album:         res.Album,
		AlbumArtist:   res.AlbumArtist,
		Genre:         res.Genre,
		Codec:         res.Codec,
		AccentColor:   res.AccentColor,
		LyricsLRC:     res.LyricsLRC,
		TrackNum:      res.TrackNum,
		DiscNum:       res.DiscNum,
		ReleaseYear:   res.ReleaseYear,
		SampleRate:    res.SampleRate,
		BitDepth:      res.BitDepth,
		BitrateKbps:   res.BitrateKbps,
		Channels:      res.Channels,
		IsHiRes:       res.IsHiRes,
		DurationMS:    res.DurationMS,
		WaveformPeaks: res.WaveformPeaks,
	})

	if s.events != nil {
		_, _ = s.events.Publish(s.ctx, domain.EventAudioUpdated, map[string]string{"asset_id": task.assetID})
	}
	img, _, _ := image.Decode(bytes.NewReader(res.CoverBytes))
	return img
}
