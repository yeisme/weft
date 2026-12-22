package acp

import (
	"encoding/json"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/vault/store"
	api "github.com/yeisme/weft/pkg/apitypes"
)

func TestQueuedPromptClearsSessionAssets(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	p := store.ProviderRecord{AgentProvider: domain.AgentProvider{ID: "model", Name: "Model", Kind: "openai_compatible", BaseURL: "https://model.test/v1", DefaultModel: "test", IsDefault: true}}
	if err = st.SaveProvider(ctx, p); err != nil {
		t.Fatal(err)
	}
	release := make(chan struct{})
	transport := modelTransport(func(r *http.Request) (*http.Response, error) {
		select {
		case <-release:
		case <-r.Context().Done():
			return nil, r.Context().Err()
		}
		stream := "data: {\"choices\":[{\"delta\":{\"content\":\"completed\"}}]}\n\ndata: [DONE]\n\n"
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: io.NopCloser(strings.NewReader(stream))}, nil
	})
	mgr := NewManager(st, nil, agent.NewCredentials(dir), events.NewHub(128), dir, &http.Client{Transport: transport})
	defer mgr.Close()
	sess, err := st.CreateAgentSession(ctx, domain.AgentSession{AgentID: "agt_weft_byok", AgentSlug: "weft-byok"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = mgr.Submit(ctx, sess.ID, api.AgentPromptRequest{Prompt: "First", Async: true, AssetIDs: []string{"previous"}}, nil); err != nil {
		t.Fatal(err)
	}
	var req api.AgentPromptRequest
	if err = json.Unmarshal([]byte(`{"prompt":"Next","asset_ids":[],"async":true,"queue":true}`), &req); err != nil {
		t.Fatal(err)
	}
	done := make(chan domain.AgentMessage, 1)
	queued, err := mgr.Submit(ctx, sess.ID, req, func(m domain.AgentMessage) { done <- m })
	close(release)
	if err != nil || !queued.Queued || len(queued.Session.AssetIDs) != 1 {
		t.Fatal(queued, err)
	}
	select {
	case msg := <-done:
		if msg.Status != "done" {
			t.Fatal(msg)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("queued prompt timed out")
	}
	saved, err := st.GetAgentSession(ctx, sess.ID)
	if err != nil || len(saved.AssetIDs) != 0 {
		t.Fatal(saved.AssetIDs, err)
	}
}
