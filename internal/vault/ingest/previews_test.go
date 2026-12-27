package ingest_test

import (
	"bytes"
	"context"
	"image"
	"image/jpeg"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/preview"
	"github.com/yeisme/weft/internal/vault/store"
)

type fakeMaker struct{}

func (fakeMaker) Make(_ context.Context, src preview.Source) (preview.Result, error) {
	if src.Format.ID == "woff2" {
		return preview.Result{Client: true}, nil
	}
	return preview.Result{Image: image.NewNRGBA(image.Rect(0, 0, 60, 40)), Text: "暖色海报 sample", Width: 640, Height: 480, DurationMS: 123, Facts: domain.BlobFacts{Pages: 4}, Files: map[string][]byte{preview.FileSheet: []byte("{}")}}, nil
}

func TestPreviewLifecycle(t *testing.T) {
	ctx := context.Background()
	cfg := ingest.Config{VaultDir: t.TempDir(), Maker: fakeMaker{}}
	svc, err := ingest.NewService(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { svc.Close() }()
	a, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "dir\\bad\n.psd", Reader: strings.NewReader("8BPS\x00\x01")})
	if err != nil {
		t.Fatal(err)
	}
	if a.OriginalName != "bad.psd" || a.Blob.Preview != "pending" {
		t.Fatalf("%+v", a)
	}
	check := func() {
		if err := svc.WaitIdle(ctx); err != nil {
			t.Fatal(err)
		}
		got, err := svc.GetAsset(ctx, a.ID)
		if err != nil {
			t.Fatal(err)
		}
		b := got.Blob
		if b.PreviewWidth != 60 || b.PreviewHeight != 40 || b.MIME != "image/vnd.adobe.photoshop" || b.MediaKind != "image" || b.Preview != "ready" || b.Facts == nil || b.Facts.Pages != 4 || b.PHash == nil || b.Width != 640 || b.DurationMS != 123 || got.Excerpt != "暖色海报 sample" || !b.HasText {
			t.Fatalf("%+v %q", b, got.Excerpt)
		}
		idx := index.New()
		if err := idx.Hydrate(ctx, svc.Store()); err != nil {
			t.Fatal(err)
		}
		for _, q := range []string{"海报", "暖", "text:sam", `text:"暖色海报 sam"`, `text:"暖色海报 sample"`, "type:design format:psb has:text has:preview", "format:psd"} {
			if idx.EvalCount(q) != 1 {
				t.Error(q)
			}
		}
		if idx.EvalCount("text:bad") != 0 || idx.EvalCount("text:s") != 0 {
			t.Error("metadata matched inside file")
		}
		var n int
		if err := svc.Store().DB().QueryRow("SELECT count(*) FROM blob_text WHERE blob_text MATCH '海报'").Scan(&n); err != nil || n != 1 {
			t.Fatal(n, err)
		}
	}
	check()
	dir, _ := svc.CAS().DerivedDir(a.BlobSHA256)
	for _, file := range []string{"thumb256.png", "preview1024.png", "display.png", "text.txt", "sheet.json"} {
		if _, err := os.Stat(filepath.Join(dir, file)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err = svc.Store().DB().Exec("UPDATE blobs SET mime='video/mp4',media_kind='video';UPDATE blob_facts SET version=0"); err != nil {
		t.Fatal(err)
	}
	svc.Close()
	svc, err = ingest.NewService(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	check()
	if err = svc.DeleteAsset(ctx, a.ID, 0); err != nil {
		t.Fatal(err)
	}
	// A clean-up leaves what lies in the trash, with its text and its previews. Deleting it for good takes all of it.
	if swept, err := svc.SweepUnreferencedBlobs(ctx, time.Nanosecond); err != nil || len(swept) != 0 {
		t.Fatalf("clean-up with the asset in the trash: %v, %v", swept, err)
	}
	if _, err = os.Stat(dir); err != nil {
		t.Fatal(err)
	}
	if out, err := svc.PurgeTrash(ctx, store.PurgeSpec{AssetIDs: []string{a.ID}}); err != nil {
		t.Fatalf("delete for good: %+v, %v", out, err)
	}
	for _, table := range []string{"blob_text", "blob_facts"} {
		var n int
		if err = svc.Store().DB().QueryRow("SELECT count(*) FROM " + table).Scan(&n); err != nil || n != 0 {
			t.Fatal(table, n, err)
		}
	}
	if _, err = os.Stat(dir); !os.IsNotExist(err) {
		t.Fatal(err)
	}
}

type waitingMaker struct{ started chan struct{} }

func (m waitingMaker) Make(ctx context.Context, src preview.Source) (preview.Result, error) {
	close(m.started)
	<-ctx.Done()
	return preview.Result{}, ctx.Err()
}
func TestCloseCancelsPreview(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	maker := waitingMaker{make(chan struct{})}
	svc, err := ingest.NewService(ctx, ingest.Config{VaultDir: t.TempDir(), Maker: maker})
	if err != nil {
		t.Fatal(err)
	}
	a, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "a.pdf", Reader: strings.NewReader("%PDF-1.5")})
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-maker.started:
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	if _, err = svc.GetAsset(ctx, a.ID); err != nil {
		t.Fatal("database blocked while maker runs", err)
	}
	quick, cancelQuick := context.WithTimeout(ctx, 300*time.Millisecond)
	defer cancelQuick()
	if _, _, e := svc.OpenContent(quick, a.ID, "thumb256"); e == nil || quick.Err() != nil {
		t.Error("pending PDF waited for worker", e)
	}
	done := make(chan error, 1)
	go func() { done <- svc.Close() }()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
}

func TestBetterName(t *testing.T) {
	ctx := context.Background()
	svc, err := ingest.NewService(ctx, ingest.Config{VaultDir: t.TempDir(), Maker: fakeMaker{}})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	for _, name := range []string{"readme", "readme.md"} {
		a, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: name, Reader: strings.NewReader("# Heading")})
		if err != nil {
			t.Fatal(err)
		}
		if err = svc.WaitIdle(ctx); err != nil {
			t.Fatal(err)
		}
		got, err := svc.GetAsset(ctx, a.ID)
		if err != nil || got.OriginalName != name || got.Blob.Preview != "ready" || name == "readme.md" && got.Blob.Format != "md" {
			t.Fatal(got, err)
		}
	}
}

type delayedMaker struct{ started, release chan struct{} }

func (m delayedMaker) Make(ctx context.Context, src preview.Source) (preview.Result, error) {
	if src.Format.ID == "txt" {
		close(m.started)
		select {
		case <-m.release:
		case <-ctx.Done():
			return preview.Result{}, ctx.Err()
		}
	}
	return preview.Result{Text: src.Format.ID}, nil
}

func TestRefineWhileMakerRuns(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	maker := delayedMaker{make(chan struct{}), make(chan struct{})}
	svc, err := ingest.NewService(ctx, ingest.Config{VaultDir: t.TempDir(), Maker: maker})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	upload := func(name string) error {
		_, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: name, Reader: strings.NewReader("title")})
		return err
	}
	if err := upload("file"); err != nil {
		t.Fatal(err)
	}
	select {
	case <-maker.started:
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	done := make(chan error, 1)
	go func() { done <- upload("file.md") }()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-ctx.Done():
		t.Fatal("upload blocked")
	}
	close(maker.release)
	if err := svc.WaitIdle(ctx); err != nil {
		t.Fatal(err)
	}
	if len(svc.Store().MatchFileText("md")) != 1 || len(svc.Store().MatchFileText("txt")) != 0 {
		t.Fatal("stale analysis")
	}
}

func TestArrivalName(t *testing.T) {
	if got := store.OriginalName("a/b\\x\t\n.psd"); got != "x.psd" {
		t.Fatal(got)
	}
	long := strings.Repeat("你", 100)
	if got := store.OriginalName("x" + long); got != "x"+strings.Repeat("你", 84) {
		t.Fatal(got)
	}
}

func TestMissingFactsOnUpgrade(t *testing.T) {
	ctx := context.Background()
	cfg := ingest.Config{VaultDir: t.TempDir()}
	svc, err := ingest.NewService(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	a, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "phone.heic", Reader: strings.NewReader("\x00\x00\x00\x10ftypheic0000")})
	if err != nil {
		t.Fatal(err)
	}
	if err = svc.WaitIdle(ctx); err != nil {
		t.Fatal(err)
	}
	_, err = svc.Store().DB().Exec("DELETE FROM blob_facts; UPDATE assets SET original_name=''; UPDATE blobs SET mime='video/mp4',media_kind='video'")
	if err != nil {
		t.Fatal(err)
	}
	svc.Close()
	svc, err = ingest.NewService(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	if err = svc.WaitIdle(ctx); err != nil {
		t.Fatal(err)
	}
	got, err := svc.GetAsset(ctx, a.ID)
	if err != nil || got.Blob.Format != "heic" || got.Blob.MediaKind != "image" || got.Blob.MIME != "image/heic" || got.Blob.Preview == "pending" {
		t.Fatal(got.Blob, err)
	}
}

type countingMaker struct{ calls atomic.Int32 }

func (m *countingMaker) Make(_ context.Context, _ preview.Source) (preview.Result, error) {
	m.calls.Add(1)
	return preview.Result{Facts: domain.BlobFacts{Title: "new facts"}}, nil
}

func TestReuseAnalysis(t *testing.T) {
	ctx := context.Background()
	cfg := ingest.Config{VaultDir: t.TempDir()}
	start := func() *ingest.Service {
		s, e := ingest.NewService(ctx, cfg)
		if e != nil {
			t.Fatal(e)
		}
		return s
	}
	s := start()
	a, _, err := s.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "photo.png", Reader: bytes.NewReader(makeAlphaCutoutPNG(t, 60, 40))})
	if err != nil {
		t.Fatal(err)
	}
	sound, _, err := s.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "tone.mp3", Reader: strings.NewReader("ID3\x04\x00" + strings.Repeat("\x00", 256))})
	if err != nil {
		t.Fatal(err)
	}
	if err = s.WaitIdle(ctx); err != nil {
		t.Fatal(err)
	}
	dir, _ := s.CAS().DerivedDir(a.BlobSHA256)
	path := filepath.Join(dir, "thumb256.png")
	old := time.Unix(1000, 0)
	if err = os.Chtimes(path, old, old); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Store().DB().Exec("DELETE FROM blob_facts; UPDATE blobs SET analysis_version=1"); err != nil {
		t.Fatal(err)
	}
	s.Close()
	maker := &countingMaker{}
	hub := &recordingHub{}
	cfg.Maker, cfg.EventHub = maker, hub
	s = start()
	defer s.Close()
	if err = s.WaitIdle(ctx); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil || !info.ModTime().Equal(old) || maker.calls.Load() != 2 || len(hub.snapshot()) != 0 {
		t.Fatal(err, info, maker.calls.Load(), hub.snapshot())
	}
	// The index starts to listen after the service has begun. It still hears about every file that was brought up to date.
	heard := map[string]bool{}
	s.SetOnMutate(func(_, id string) { heard[id] = true })
	if len(heard) != 2 || !heard[a.ID] || !heard[sound.ID] {
		t.Fatal(heard)
	}
	for _, id := range []string{a.ID, sound.ID} {
		got, err := s.GetAsset(ctx, id)
		if err != nil || got.Blob.Facts == nil || got.Blob.Facts.Title != "new facts" || got.Blob.PreviewNote != "" {
			t.Fatal(got.Blob, err)
		}
	}
}

func TestCleanupOpenCopies(t *testing.T) {
	root := t.TempDir()
	for _, name := range []string{"open-old", "open-new", "other"} {
		dir := filepath.Join(root, "tmp", name)
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
		old := time.Now().Add(-25 * time.Hour)
		if name != "open-new" {
			if err := os.Chtimes(dir, old, old); err != nil {
				t.Fatal(err)
			}
		}
	}
	s, err := ingest.NewService(context.Background(), ingest.Config{VaultDir: root})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for _, name := range []string{"open-old", "open-new", "other"} {
		_, err := os.Stat(filepath.Join(root, "tmp", name))
		if os.IsNotExist(err) != (name == "open-old") {
			t.Fatal(name, err)
		}
	}
}

func TestUprightOnUpgrade(t *testing.T) {
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 36, 18)), nil); err != nil {
		t.Fatal(err)
	}
	data := buf.String()
	data = data[:2] + "\xff\xe1\x00\x22Exif\x00\x00II\x2a\x00\x08\x00\x00\x00\x01\x00\x12\x01\x03\x00\x01\x00\x00\x00\x06" + strings.Repeat("\x00", 7) + data[2:]
	ctx := context.Background()
	cfg := ingest.Config{VaultDir: t.TempDir()}
	s, err := ingest.NewService(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	a, _, err := s.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "phone.jpg", Reader: strings.NewReader(data)})
	if err != nil {
		t.Fatal(err)
	}
	check := func() {
		if err = s.WaitIdle(ctx); err != nil {
			t.Fatal(err)
		}
		got, err := s.GetAsset(ctx, a.ID)
		if err != nil || got.Blob.Width != 18 || got.Blob.Height != 36 || got.Blob.PreviewWidth != 18 || got.Blob.PreviewHeight != 36 {
			t.Fatal(got.Blob, err)
		}
		for _, v := range []string{"thumb256", "preview1024"} {
			r, _, err := s.OpenContent(ctx, a.ID, v)
			if err != nil {
				t.Fatal(err)
			}
			c, _, err := image.DecodeConfig(r)
			r.Close()
			if err != nil || c.Width != 18 || c.Height != 36 {
				t.Fatal(v, c, err)
			}
		}
	}
	check()
	if _, err = s.Store().DB().Exec("UPDATE blob_facts SET version=1;UPDATE blobs SET width=36,height=18"); err != nil {
		t.Fatal(err)
	}
	s.Close()
	s, err = ingest.NewService(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	check()
}

func TestRasterWaitIsBounded(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	maker := waitingMaker{make(chan struct{})}
	s, err := ingest.NewService(ctx, ingest.Config{VaultDir: t.TempDir(), Maker: maker})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	a, _, err := s.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "photo.png", Reader: bytes.NewReader(makeAlphaCutoutPNG(t, 40, 20))})
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-maker.started:
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	started := time.Now()
	_, _, err = s.OpenContent(ctx, a.ID, "thumb256")
	if err == nil || ctx.Err() != nil || time.Since(started) < 2900*time.Millisecond {
		t.Fatal(err, time.Since(started))
	}
}

func TestDecodedTextAndSVGSize(t *testing.T) {
	ctx := context.Background()
	s, err := ingest.NewService(ctx, ingest.Config{VaultDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for name, data := range map[string]string{"text.txt": "GBK \xd6\xd0\xce\xc4", "shape.svg": `<svg viewBox="0 0 120 80"/>`} {
		a, _, err := s.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: name, Reader: strings.NewReader(data)})
		if err != nil {
			t.Fatal(err)
		}
		if err = s.WaitIdle(ctx); err != nil {
			t.Fatal(err)
		}
		got, err := s.GetAsset(ctx, a.ID)
		if err != nil || got.Blob.PreviewNote != "" {
			t.Fatal(got.Blob, err)
		}
		if name == "shape.svg" {
			if got.Blob.PreviewWidth != 120 || got.Blob.PreviewHeight != 80 {
				t.Fatal(got.Blob)
			}
			continue
		}
		r, _, err := s.OpenContent(ctx, a.ID, "text")
		if err != nil {
			t.Fatal(err)
		}
		text, err := io.ReadAll(r)
		r.Close()
		if err != nil || string(text) != "GBK 中文" || got.Excerpt != string(text) {
			t.Fatal(got.Excerpt, string(text), err)
		}
	}
}
