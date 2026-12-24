package acp

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
)

func TestLoadVisionImagesAndProviderBuilders(t *testing.T) {
	dir := t.TempDir()
	// Minimal valid 1x1 PNG bytes
	pngBytes := []byte{
		0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
		0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
		0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
		0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
		0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
		0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
		0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d,
		0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
		0x44, 0xae, 0x42, 0x60, 0x82,
	}
	sum := sha256.Sum256(pngBytes)
	sha := hex.EncodeToString(sum[:])
	objPath := filepath.Join(dir, "vault", "objects", "sha256", sha[:2], sha[2:4], sha)
	if err := os.MkdirAll(filepath.Dir(objPath), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(objPath, pngBytes, 0o600); err != nil {
		t.Fatal(err)
	}

	assets := []domain.Asset{
		{ID: "ast_doc", Title: "Note", BlobSHA256: sha, Blob: &domain.BlobMeta{SHA256: sha, MediaKind: "document", MIME: "text/markdown"}},
		{ID: "ast_img", Title: "Poster", BlobSHA256: sha, Blob: &domain.BlobMeta{SHA256: sha, MediaKind: "image", MIME: "image/png"}},
	}
	imgs := loadVisionImages(dir, assets)
	if len(imgs) != 1 || imgs[0].AssetID != "ast_img" || imgs[0].MIME != "image/png" || imgs[0].Base64Data == "" {
		t.Fatalf("unexpected vision images: %+v", imgs)
	}

	oaParts, ok := buildOpenAIUserContent("Analyze this", imgs).([]map[string]any)
	if !ok || len(oaParts) != 2 || oaParts[1]["type"] != "image_url" {
		t.Fatalf("unexpected OpenAI multimodal content: %#v", oaParts)
	}
	iu := oaParts[1]["image_url"].(map[string]any)["url"].(string)
	if !strings.HasPrefix(iu, "data:image/png;base64,") {
		t.Fatalf("expected PNG data URI, got %q", iu)
	}

	antBlocks, ok := buildAnthropicUserContent("Analyze this", imgs).([]map[string]any)
	if !ok || len(antBlocks) != 2 || antBlocks[0]["type"] != "image" {
		t.Fatalf("unexpected Anthropic multimodal content: %#v", antBlocks)
	}

	gemParts := buildGeminiUserParts("Analyze this", imgs)
	if len(gemParts) != 2 || gemParts[0]["inlineData"] == nil {
		t.Fatalf("unexpected Gemini multimodal parts: %#v", gemParts)
	}
}

func TestReviewApprovalCollectorContext(t *testing.T) {
	if got := ApprovalModeFromContext(context.Background()); got != ApprovalModeDirect {
		t.Fatalf("default approval mode = %q, want direct", got)
	}
	ctx, collect := WithReviewApprovalCollector(context.Background())
	if got := ApprovalModeFromContext(ctx); got != ApprovalModeReview {
		t.Fatalf("review approval mode = %q, want review", got)
	}
	if !RecordInterceptedProposal(ctx, domain.AgentProposal{ID: "prop_1", Kind: "task_create", Title: "Test"}) {
		t.Fatal("expected RecordInterceptedProposal to return true")
	}
	got := collect()
	if len(got) != 1 || got[0].ID != "prop_1" {
		t.Fatalf("collected proposals = %+v, want 1 item", got)
	}
}

func TestDocumentVisionAndText(t *testing.T) {
	root := t.TempDir()
	sha := strings.Repeat("a", 64)
	dir := filepath.Join(root, "vault", "derived", "aa", sha)
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	var pngData bytes.Buffer
	if err := png.Encode(&pngData, image.NewRGBA(image.Rect(0, 0, 4, 4))); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "preview1024.png"), pngData.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "text.txt"), []byte(strings.Repeat("页", 4000)+"end"), 0600); err != nil {
		t.Fatal(err)
	}
	asset := domain.Asset{ID: "book", BlobSHA256: sha, Blob: &domain.BlobMeta{Format: "pdf", MediaKind: "document", MIME: "application/pdf", HasText: true, Facts: &domain.BlobFacts{Pages: 12}}}
	images := loadVisionImages(root, []domain.Asset{asset})
	if len(images) != 1 || images[0].MIME != "image/png" || images[0].AssetID != "book" {
		t.Fatal(images)
	}
	text := attachmentContext(root, asset)
	if !strings.Contains(text, `"pages":12`) || strings.Count(text, "页") != 4000 || strings.Contains(text, "end") {
		t.Fatal("wrong attachment context")
	}
}
