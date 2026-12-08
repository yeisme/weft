package acp_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/acp/remote"
	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestManagerACPRemoteScrubbingAndRevoke(t *testing.T) {
	ctx := context.Background()
	var receivedPrompt string
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/health" {
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"ok":true,"protocol":"acp.remote.v1","engines":["codex-acp"]}`))
			return
		}
		var env remote.EnvelopeV2
		_ = json.NewDecoder(r.Body).Decode(&env)
		if env.Method == "session/prompt" {
			var p map[string]any
			_ = json.Unmarshal(env.Params, &p)
			receivedPrompt, _ = p["prompt"].(string)
			w.Header().Set("Content-Type", "text/event-stream")
			fmt.Fprintf(w, "data: {\"event_type\":\"text.delta\",\"delta\":\"Remote codex reply\"}\n\n")
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer ts.Close()

	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	idx := index.New()
	creds := agent.NewCredentials(dir)
	evHub := events.NewHub(32)
	mgr := acp.NewManager(st, idx, creds, evHub, dir, ts.Client())

	node, err := mgr.RemoteHub().RegisterNode(ctx, remote.RegisterNodeRequest{
		Name: "Build Box", EndpointURL: ts.URL, Transport: domain.RemoteTransportHTTPSSSE,
		Engines: []string{"codex-acp"}, Token: "secret_tok_999",
	})
	if err != nil {
		t.Fatalf("RegisterNode: %v", err)
	}

	ag, err := st.SaveACPAgent(ctx, domain.ACPAgent{
		Slug: "remote-codex", Name: "Remote Codex", Kind: domain.AgentKindACPRemote,
		RemoteNodeID: node.ID, EngineID: "codex-acp", Enabled: true, TimeoutSec: 15,
	})
	if err != nil {
		t.Fatalf("SaveACPAgent: %v", err)
	}

	health, err := mgr.CheckHealth(ctx, ag.ID)
	if err != nil || !health.OK || health.Status != "ready" {
		t.Fatalf("CheckHealth failed: %+v err=%v", health, err)
	}

	sess, err := st.CreateAgentSession(ctx, domain.AgentSession{AgentID: ag.ID, AgentSlug: ag.Slug, Locale: "en"})
	if err != nil {
		t.Fatal(err)
	}
	_, msg, _, err := mgr.PromptSession(ctx, sess.ID, apitypes.AgentPromptRequest{
		Prompt: "Review token sk-proj-abcdefghijklmnopqrstuvwxyz1234",
	})
	if err != nil {
		t.Fatalf("PromptSession remote failed: %v", err)
	}
	if msg == nil || msg.ProviderMode != "acp_remote" || !strings.Contains(msg.ContentMarkdown, "Remote codex reply") {
		t.Fatalf("unexpected remote reply: %+v", msg)
	}
	if strings.Contains(receivedPrompt, "sk-proj-abcdefghijklmnopqrstuvwxyz1234") || !strings.Contains(receivedPrompt, "[redacted:openai_key]") {
		t.Fatalf("secret leaked to remote worker: %q", receivedPrompt)
	}

	// Revoke node -> subsequent remote prompt fails gracefully with node_revoked
	if _, err := mgr.RemoteHub().RevokeNode(ctx, node.ID); err != nil {
		t.Fatalf("RevokeNode: %v", err)
	}
	_, _, _, err = mgr.PromptSession(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: "ping again"})
	if err == nil || !strings.Contains(err.Error(), remote.CodeNodeRevoked) {
		t.Fatalf("expected node_revoked error after revoke, got %v", err)
	}
}
