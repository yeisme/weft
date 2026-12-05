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
	ev := domain.Event{
		ID:        uint64(len(h.events) + 1),
		Type:      evType,
		Timestamp: time.Now().UTC(),
		Data:      raw,
	}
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

func TestIngestAsyncAnalysisEventsAndContent(t *testing.T) {
	ctx := context.Background()
	hub := &recordingHub{}
	vaultDir := filepath.Join(t.TempDir(), "vault")

	svc, err := ingest.NewService(ctx, ingest.Config{
		VaultDir: vaultDir,
		EventHub: hub,
	})
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}
	defer svc.Close()

	pngBytes := makeAlphaCutoutPNG(t, 320, 320)
	asset, dedupe, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader:      bytes.NewReader(pngBytes),
		Kind:        domain.AssetKindSlot,
		Slot:        domain.SlotHeadCore,
		ViewID:      domain.ViewDetailFront,
		Title:       "赛博女战士无发头模",
		SourceLabel: "/Users/bob/Desktop/head.png",
		Rights:      domain.RightsInternal,
		Tags:        []domain.AssetTag{{NS: "style", Value: "cyberpunk"}},
	})
	if err != nil {
		t.Fatalf("IngestAsset: %v", err)
	}
	if dedupe {
		t.Fatal("first IngestAsset dedupe = true, want false")
	}
	if strings.Contains(asset.SourceLabel, "/Users/") {
		t.Fatalf("host absolute path leaked in source_label: %q", asset.SourceLabel)
	}

	// Wait deterministically for async analysis worker to complete.
	waitCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := svc.WaitIdle(waitCtx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	// Reload asset: blob analysis fields + palette must be populated!
	analyzed, err := svc.GetAsset(ctx, asset.ID)
	if err != nil {
		t.Fatalf("GetAsset: %v", err)
	}
	if analyzed.Blob == nil || analyzed.Blob.AnalysisVersion != analyze.AnalysisVersion {
		t.Fatalf("expected analysis_version=%d, got %+v", analyze.AnalysisVersion, analyzed.Blob)
	}
	if analyzed.Blob.HasAlpha == nil || !*analyzed.Blob.HasAlpha {
		t.Fatalf("expected HasAlpha=true, got %+v", analyzed.Blob.HasAlpha)
	}
	if len(analyzed.Blob.Palette) == 0 {
		t.Fatal("expected non-empty palette after analysis")
	}

	// Verify Slot QA passes for head_core.
	qa, err := svc.EvaluateAssetSlotQA(ctx, asset.ID)
	if err != nil || !qa.Pass {
		t.Fatalf("EvaluateAssetSlotQA = (%+v, %v), want pass", qa, err)
	}

	// Verify both created and analyzed vault.asset events were emitted.
	evs := hub.snapshot()
	var sawCreated, sawAnalyzed bool
	for _, ev := range evs {
		if ev.Type != domain.EventVaultAsset {
			continue
		}
		var payload domain.VaultAssetPayload
		_ = json.Unmarshal(ev.Data, &payload)
		if payload.AssetID == asset.ID && payload.Op == "created" {
			sawCreated = true
		}
		if payload.AssetID == asset.ID && payload.Op == "analyzed" {
			sawAnalyzed = true
		}
	}
	if !sawCreated || !sawAnalyzed {
		t.Fatalf("expected created and analyzed events, got %+v", evs)
	}

	// Second ingest of identical bytes must deduplicate cleanly onto the same active asset.
	dupAsset, dedupe2, err := svc.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader:      bytes.NewReader(pngBytes),
		SourceLabel: "clipboard",
	})
	if err != nil {
		t.Fatalf("second IngestAsset: %v", err)
	}
	if !dedupe2 || dupAsset.ID != asset.ID {
		t.Fatalf("second IngestAsset = (%s, %v), want (%s, true)", dupAsset.ID, dedupe2, asset.ID)
	}

	// Open thumb256, preview1024, and original content cleanly.
	for _, variant := range []string{"thumb256", "preview1024", "original"} {
		rsc, mimeType, size, err := svc.OpenAssetContent(ctx, asset.ID, variant)
		if err != nil {
			t.Fatalf("OpenAssetContent(%s): %v", variant, err)
		}
		data, _ := io.ReadAll(rsc)
		_ = rsc.Close()
		if mimeType != "image/png" || int64(len(data)) != size || size == 0 {
			t.Fatalf("variant %s: mime=%q size=%d read=%d", variant, mimeType, size, len(data))
		}
	}
}
