package ingest_test

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"io"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/analyze"
	"github.com/yeisme/weft/internal/vault/ingest"
)

type recordingHub struct {
	mu     sync.Mutex
	events []domain.Event
}

func (h *recordingHub) Publish(_ context.Context, evType domain.EventType, payload any) (domain.Event, error) {
	raw, _ := json.Marshal(payload)
	h.mu.Lock()
	defer h.mu.Unlock()
	ev := domain.Event{ID: uint64(len(h.events) + 1), Type: evType, Timestamp: time.Now().UTC(), Data: raw}
	h.events = append(h.events, ev)
	return ev, nil
}
func (h *recordingHub) Subscribe(_ context.Context, _ uint64) (kernel.Subscription, error) {
	return kernel.Subscription{}, nil
}
func (h *recordingHub) snapshot() []domain.Event {
	h.mu.Lock()
	defer h.mu.Unlock()
	return append([]domain.Event(nil), h.events...)
}

func makeAlphaCutoutPNG(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := h / 4; y < (h*3)/4; y++ {
		for x := w / 4; x < (w*3)/4; x++ {
			img.SetNRGBA(x, y, color.NRGBA{R: 220, G: 130, B: 90, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	return buf.Bytes()
}

func TestIngestAsyncAnalysisEventsAndCodeExcerpt(t *testing.T) {
	ctx := context.Background()
	hub := &recordingHub{}
	svc, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(t.TempDir(), "vault"), EventHub: hub})
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}
	defer svc.Close()

	pngBytes := makeAlphaCutoutPNG(t, 320, 320)
	asset, dedupe, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: "hero.png",
		Reader:       bytes.NewReader(pngBytes),
		Title:        "灵感设计参考",
		SourceLabel:  "/Users/bob/Desktop/head.png",
		Rights:       domain.RightsInternal,
		Tags:         []domain.AssetTag{{NS: "tag", Value: "ui"}},
	})
	if err != nil || dedupe {
		t.Fatalf("IngestAsset = (%+v, %v, %v)", asset, dedupe, err)
	}
	if strings.Contains(asset.SourceLabel, "/Users/") {
		t.Fatalf("host absolute path leaked: %q", asset.SourceLabel)
	}

	waitCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := svc.WaitIdle(waitCtx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	analyzed, err := svc.GetAsset(ctx, asset.ID)
	if err != nil || analyzed.Blob == nil || analyzed.Blob.AnalysisVersion != analyze.AnalysisVersion || len(analyzed.Blob.Palette) == 0 {
		t.Fatalf("expected analyzed blob with palette, got %+v err=%v", analyzed.Blob, err)
	}

	// Code snippet ingest auto-extracts language + excerpt
	codeAsset, _, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: "bitset.go",
		Reader:       strings.NewReader("package index\nfunc And(a, b uint64) uint64 { return a & b }\n"),
		Stage:        domain.StageCurated,
	})
	if err != nil || codeAsset.Language != "go" || !strings.Contains(codeAsset.Excerpt, "package index") {
		t.Fatalf("code ingest mismatch: %+v err=%v", codeAsset, err)
	}

	// Deduplication check
	dupAsset, dedupe2, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{Reader: bytes.NewReader(pngBytes), SourceLabel: "clipboard"})
	if err != nil || !dedupe2 || dupAsset.ID != asset.ID {
		t.Fatalf("dedupe mismatch: id=%s dedupe=%v err=%v", dupAsset.ID, dedupe2, err)
	}

	for _, variant := range []string{"thumb256", "preview1024", "original"} {
		rsc, mimeType, size, err := svc.OpenAssetContent(ctx, asset.ID, variant)
		if err != nil {
			t.Fatalf("OpenAssetContent(%s): %v", variant, err)
		}
		data, _ := io.ReadAll(rsc)
		_ = rsc.Close()
		if mimeType != "image/png" || int64(len(data)) != size || size == 0 {
			t.Fatalf("variant %s mismatch", variant)
		}
	}
}
