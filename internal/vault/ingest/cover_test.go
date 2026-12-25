package ingest_test

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/preview"
)

func solid(c color.Color, w, h int) image.Image {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(img, img.Bounds(), image.NewUniform(c), image.Point{}, draw.Src)
	return img
}

// middle is the colour in the middle of one stored picture of an asset.
func middle(t *testing.T, svc *ingest.Service, id, variant string) (r, g, b uint32) {
	t.Helper()
	f, _, err := svc.OpenContent(context.Background(), id, variant)
	if err != nil {
		t.Fatalf("%s: %v", variant, err)
	}
	defer f.Close()
	img, _, err := image.Decode(f)
	if err != nil {
		t.Fatalf("%s: %v", variant, err)
	}
	r, g, b, _ = img.At(img.Bounds().Dx()/2, img.Bounds().Dy()/2).RGBA()
	return r >> 8, g >> 8, b >> 8
}

var (
	red   = color.RGBA{220, 30, 30, 255}
	blue  = color.RGBA{30, 30, 220, 255}
	green = color.RGBA{30, 180, 30, 255}
)

// heldMaker keeps the one worker for documents busy with "first.md" until it is let go.
type heldMaker struct {
	started, release chan struct{}
}

func (m heldMaker) Make(ctx context.Context, src preview.Source) (preview.Result, error) {
	if src.Name == "first.md" {
		close(m.started)
		<-m.release
	}
	return preview.New(preview.Options{NoTools: true}).Make(ctx, src)
}

func TestSetCoverOnASavedPage(t *testing.T) {
	ctx := context.Background()
	maker := heldMaker{started: make(chan struct{}), release: make(chan struct{})}
	svc, err := ingest.NewService(ctx, ingest.Config{VaultDir: t.TempDir(), Maker: maker})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	if _, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "first.md", Reader: strings.NewReader("# First\n")}); err != nil {
		t.Fatal(err)
	}
	<-maker.started
	a, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "page.md", Title: "Saved page", Excerpt: "About presses.",
		Reader: strings.NewReader("# Saved page\n\nAbout letterpress printing.\n"), SourceType: domain.SourceWeb, SourceURL: "https://example.com/p"})
	if err != nil {
		t.Fatal(err)
	}
	// Right after saving, while the file's own analysis is still waiting for its turn.
	done := make(chan error, 1)
	go func() { done <- svc.SetCover(ctx, a.ID, solid(red, 800, 500)) }()
	select {
	case err = <-done:
		close(maker.release)
	case <-time.After(50 * time.Millisecond): // both may want the same lock
		close(maker.release)
		err = <-done
	}
	if err != nil {
		t.Fatal(err)
	}
	check := func() {
		t.Helper()
		if err := svc.WaitIdle(ctx); err != nil {
			t.Fatal(err)
		}
		got, err := svc.GetAsset(ctx, a.ID)
		if err != nil {
			t.Fatal(err)
		}
		b := got.Blob
		if b.Preview != domain.PreviewReady || b.PreviewWidth != 800 || b.PreviewHeight != 500 || len(b.Palette) == 0 || !b.HasText {
			t.Fatalf("preview %q %dx%d, palette %v, text %v", b.Preview, b.PreviewWidth, b.PreviewHeight, b.Palette, b.HasText)
		}
		if got.Excerpt != "About presses." {
			t.Fatalf("excerpt %q", got.Excerpt)
		}
		for _, variant := range []string{"thumb256", "preview1024"} {
			if r, g, blueness := middle(t, svc, a.ID, variant); r < 180 || g > 80 || blueness > 80 {
				t.Fatalf("%s is %d,%d,%d", variant, r, g, blueness)
			}
		}
		idx := index.New()
		if err := idx.Hydrate(ctx, svc.Store()); err != nil {
			t.Fatal(err)
		}
		if idx.EvalCount("text:letterpress") != 1 || idx.EvalCount("has:preview") != 1 {
			t.Fatal("the text of the page is no longer found, or the cover is not counted as a preview")
		}
	}
	check()
	// A cover that is there is not replaced.
	if err := svc.SetCover(ctx, a.ID, solid(blue, 400, 400)); err != nil {
		t.Fatal(err)
	}
	check()
}

func TestSetCoverLeavesAFilesOwnPicture(t *testing.T) {
	ctx := context.Background()
	svc, err := ingest.NewService(ctx, ingest.Config{VaultDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	defer svc.Close()
	var picture bytes.Buffer
	if err := png.Encode(&picture, solid(green, 320, 200)); err != nil {
		t.Fatal(err)
	}
	a, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "poster.png", Reader: &picture})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.SetCover(ctx, a.ID, solid(red, 800, 500)); err != nil {
		t.Fatal(err)
	}
	if err := svc.WaitIdle(ctx); err != nil {
		t.Fatal(err)
	}
	if r, g, _ := middle(t, svc, a.ID, "thumb256"); g < 140 || r > 80 {
		t.Fatalf("the picture was replaced: %d,%d", r, g)
	}
	if err := svc.SetCover(ctx, a.ID, nil); err != nil {
		t.Fatal(err)
	}
	if err := svc.SetCover(ctx, "as_missing", solid(red, 10, 10)); err == nil {
		t.Fatal("a cover for nothing")
	}
}
