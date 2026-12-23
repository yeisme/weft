package acp

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
	api "github.com/yeisme/weft/pkg/apitypes"
)

// visionToolBridge puts the turn on the tool-loop path, which the daemon always takes and
// which is the one that carries pictures.
type visionToolBridge struct{}

func (visionToolBridge) ListTools() []ToolSchema { return nil }

func (visionToolBridge) CallTool(context.Context, string, json.RawMessage) (string, bool) {
	return "{}", false
}

// The vault itself stores the picture, so this fails if the agent looks anywhere else for it.
func TestPromptSendsVaultImageToProvider(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	vault, err := ingest.NewService(ctx, ingest.Config{VaultDir: platform.ResolvePathsFor(dir).VaultDir, Workers: 1})
	if err != nil {
		t.Fatal(err)
	}
	defer vault.Close()
	var picture bytes.Buffer
	if err := png.Encode(&picture, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	asset, _, err := vault.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "poster.png", Title: "Poster", Reader: bytes.NewReader(picture.Bytes())})
	if err != nil {
		t.Fatal(err)
	}

	bodies := make(chan []byte, 8)
	model := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		bodies <- body
		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = io.WriteString(w, "data: {\"choices\":[{\"delta\":{\"content\":\"seen\"}}]}\n\ndata: [DONE]\n\n")
	}))
	defer model.Close()

	st := vault.Store()
	if err := st.SaveProvider(ctx, store.ProviderRecord{AgentProvider: domain.AgentProvider{
		ID: "model", Name: "Model", Kind: "openai_compatible", BaseURL: model.URL + "/v1", DefaultModel: "test", IsDefault: true,
	}}); err != nil {
		t.Fatal(err)
	}
	idx := index.New()
	if err := idx.Hydrate(ctx, st); err != nil {
		t.Fatal(err)
	}
	mgr := NewManager(st, idx, agent.NewCredentials(dir), events.NewHub(64), dir, model.Client())
	defer mgr.Close()
	mgr.SetToolBridge(visionToolBridge{})
	sess, err := st.CreateAgentSession(ctx, domain.AgentSession{AgentID: "agt_weft_byok", AgentSlug: "weft-byok"})
	if err != nil {
		t.Fatal(err)
	}
	turn, err := mgr.Submit(ctx, sess.ID, api.AgentPromptRequest{Prompt: "Describe the picture", AssetIDs: []string{asset.ID}}, nil)
	if err != nil || turn.Message == nil || turn.Message.Status != "done" {
		t.Fatalf("turn = %+v, %v", turn.Message, err)
	}

	var request struct {
		Messages []struct {
			Content json.RawMessage `json:"content"`
		} `json:"messages"`
	}
	body := <-bodies
	if err := json.Unmarshal(body, &request); err != nil {
		t.Fatalf("request body: %v: %s", err, body)
	}
	var urls []string
	for _, message := range request.Messages {
		var parts []struct {
			Type     string `json:"type"`
			ImageURL struct {
				URL string `json:"url"`
			} `json:"image_url"`
		}
		if json.Unmarshal(message.Content, &parts) != nil {
			continue // plain text content
		}
		for _, part := range parts {
			if part.Type == "image_url" {
				urls = append(urls, part.ImageURL.URL)
			}
		}
	}
	want := "data:image/png;base64," + base64.StdEncoding.EncodeToString(picture.Bytes())
	if len(urls) != 1 || urls[0] != want {
		t.Fatalf("image_url parts = %v, want the ingested picture; request: %s", urls, body)
	}
}
