package acp

import (
	"context"
	"encoding/base64"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/platform"
)

// VisionImage holds a bounded, MIME-validated base64 image ready for multimodal LLM APIs.
type VisionImage struct {
	AssetID    string
	Title      string
	MIME       string
	Base64Data string
}

const (
	maxVisionImages    = 3
	maxVisionBlobBytes = 2 << 20 // 2 MiB per attached image
)

// loadVisionImages reads up to maxVisionImages image assets from the local CAS directory
// so multimodal BYOK providers (OpenAI, Anthropic, Gemini) can inspect actual pixels.
func loadVisionImages(dataDir string, assets []domain.Asset) []VisionImage {
	if strings.TrimSpace(dataDir) == "" || len(assets) == 0 {
		return nil
	}
	// dataDir is Weft's data directory; the blobs are in the vault inside it.
	objectsDir := platform.ResolvePathsFor(dataDir).ObjectsDir
	var out []VisionImage
	for _, a := range assets {
		if len(out) >= maxVisionImages {
			break
		}
		if a.Blob == nil || !strings.EqualFold(strings.TrimSpace(a.Blob.MediaKind), "image") {
			continue
		}
		sha := strings.ToLower(strings.TrimSpace(a.BlobSHA256))
		if len(sha) != 64 {
			continue
		}
		blobPath := filepath.Join(objectsDir, "sha256", sha[:2], sha[2:4], sha)
		info, err := os.Stat(blobPath)
		if err != nil || info.IsDir() || info.Size() <= 0 || info.Size() > maxVisionBlobBytes {
			continue
		}
		raw, err := os.ReadFile(blobPath)
		if err != nil || len(raw) == 0 {
			continue
		}
		mimeType := normalizeVisionMIME(a.Blob.MIME, raw)
		if mimeType == "" {
			continue
		}
		out = append(out, VisionImage{
			AssetID:    a.ID,
			Title:      a.Title,
			MIME:       mimeType,
			Base64Data: base64.StdEncoding.EncodeToString(raw),
		})
	}
	return out
}

func normalizeVisionMIME(hint string, raw []byte) string {
	candidates := []string{strings.ToLower(strings.TrimSpace(hint))}
	if len(raw) > 0 {
		candidates = append(candidates, strings.ToLower(strings.TrimSpace(http.DetectContentType(raw))))
	}
	for _, c := range candidates {
		if semi := strings.IndexByte(c, ';'); semi >= 0 {
			c = strings.TrimSpace(c[:semi])
		}
		switch c {
		case "image/png", "image/jpeg", "image/webp", "image/gif":
			return c
		case "image/jpg":
			return "image/jpeg"
		}
	}
	return ""
}

func buildOpenAIUserContent(prompt string, imgs []VisionImage) any {
	if len(imgs) == 0 {
		return prompt
	}
	parts := make([]map[string]any, 0, len(imgs)+1)
	parts = append(parts, map[string]any{"type": "text", "text": prompt})
	for _, img := range imgs {
		parts = append(parts, map[string]any{
			"type": "image_url",
			"image_url": map[string]any{
				"url": "data:" + img.MIME + ";base64," + img.Base64Data,
			},
		})
	}
	return parts
}

func buildAnthropicUserContent(prompt string, imgs []VisionImage) any {
	if len(imgs) == 0 {
		return prompt
	}
	blocks := make([]map[string]any, 0, len(imgs)+1)
	for _, img := range imgs {
		blocks = append(blocks, map[string]any{
			"type": "image",
			"source": map[string]any{
				"type":       "base64",
				"media_type": img.MIME,
				"data":       img.Base64Data,
			},
		})
	}
	blocks = append(blocks, map[string]any{"type": "text", "text": prompt})
	return blocks
}

func buildGeminiUserParts(prompt string, imgs []VisionImage) []map[string]any {
	parts := make([]map[string]any, 0, len(imgs)+1)
	for _, img := range imgs {
		parts = append(parts, map[string]any{
			"inlineData": map[string]any{
				"mimeType": img.MIME,
				"data":     img.Base64Data,
			},
		})
	}
	parts = append(parts, map[string]any{"text": prompt})
	return parts
}

// ApprovalMode controls whether mutating tools inside the built-in Agent loop
// execute directly or are intercepted into reviewable Approve-Before-Apply proposals.
type ApprovalMode string

const (
	ApprovalModeReview ApprovalMode = "review"
	ApprovalModeDirect ApprovalMode = "direct"
)

type approvalState struct {
	mode      ApprovalMode
	mu        sync.Mutex
	proposals []domain.AgentProposal
}

type approvalCtxKey struct{}

// WithReviewApprovalCollector attaches a thread-safe proposal collector and enforces
// Approve-Before-Apply review gating on mutating tool calls within ctx.
func WithReviewApprovalCollector(ctx context.Context) (context.Context, func() []domain.AgentProposal) {
	st := &approvalState{mode: ApprovalModeReview}
	return context.WithValue(ctx, approvalCtxKey{}, st), func() []domain.AgentProposal {
		st.mu.Lock()
		defer st.mu.Unlock()
		out := make([]domain.AgentProposal, len(st.proposals))
		copy(out, st.proposals)
		return out
	}
}

// ApprovalModeFromContext returns the active tool approval mode ("direct" when unset).
func ApprovalModeFromContext(ctx context.Context) ApprovalMode {
	if ctx == nil {
		return ApprovalModeDirect
	}
	if st, ok := ctx.Value(approvalCtxKey{}).(*approvalState); ok && st != nil {
		return st.mode
	}
	return ApprovalModeDirect
}

// RecordInterceptedProposal appends a write-gated proposal to the active turn collector.
func RecordInterceptedProposal(ctx context.Context, prop domain.AgentProposal) bool {
	if ctx == nil {
		return false
	}
	st, ok := ctx.Value(approvalCtxKey{}).(*approvalState)
	if !ok || st == nil {
		return false
	}
	st.mu.Lock()
	defer st.mu.Unlock()
	st.proposals = append(st.proposals, prop)
	return true
}
