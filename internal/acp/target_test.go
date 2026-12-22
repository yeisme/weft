package acp_test

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestPinnedAgentRouting(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	var otherHits atomic.Int32
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		otherHits.Add(1)
		fmt.Fprint(w, `{"choices":[{"message":{"content":"wrong target"}}]}`)
	}))
	defer other.Close()
	type call struct {
		Model string
		Tools []json.RawMessage
	}
	calls := make(chan call, 12)
	selected := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var c call
		if err := json.NewDecoder(r.Body).Decode(&c); err != nil {
			t.Error(err)
		}
		calls <- c
		if c.Model == "broken" {
			w.WriteHeader(503)
			return
		}
		if len(c.Tools) > 0 || r.Header.Get("Accept") != "text/event-stream" {
			fmt.Fprint(w, `{"choices":[{"message":{"content":"tools"}}]}`)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		fmt.Fprintln(w, `data: {"choices":[{"delta":{"content":"stream"}}]}`)
		fmt.Fprint(w, "\ndata: [DONE]\n\n")
	}))
	defer selected.Close()
	for _, p := range []domain.AgentProvider{
		{ID: "other", Name: "Other", IsDefault: true, Kind: "openai_compatible", DefaultModel: "default", BaseURL: other.URL},
		{ID: "chosen", Name: "Chosen", Kind: "openai_compatible", DefaultModel: "original", BaseURL: selected.URL},
	} {
		if err := st.SaveProvider(ctx, store.ProviderRecord{AgentProvider: p}); err != nil {
			t.Fatal(err)
		}
	}
	ag, err := st.SaveACPAgent(ctx, domain.ACPAgent{Slug: "author", Name: "Author", Enabled: true, Kind: domain.AgentKindBYOK, ProviderID: "chosen", Model: "author-default"})
	if err != nil {
		t.Fatal(err)
	}
	mgr := acp.NewManager(st, nil, agent.NewCredentials(dir), nil, dir, nil)
	defer mgr.Close()
	sess, err := st.CreateAgentSession(ctx, domain.AgentSession{AgentID: "agt_weft_byok", AgentSlug: "weft-byok"})
	if err != nil {
		t.Fatal(err)
	}
	assertCall := func(model string, tools bool) {
		t.Helper()
		select {
		case c := <-calls:
			if c.Model != model || (len(c.Tools) > 0) != tools {
				t.Fatalf("unexpected outbound request %+v", c)
			}
		case <-time.After(time.Second):
			t.Fatal("no outbound request")
		}
	}
	submit := func(req apitypes.AgentPromptRequest, model string, tools bool) {
		t.Helper()
		receipt, err := mgr.Submit(ctx, sess.ID, req, nil)
		if err != nil {
			t.Fatal(err)
		}
		assertCall(model, tools)
		s := receipt.Session
		if s.AgentID != ag.ID || s.ProviderID != "chosen" || s.Model != model || len(s.Messages) < 2 {
			t.Fatalf("bad session %+v", s)
		}
		for _, msg := range s.Messages[len(s.Messages)-2:] {
			if msg.AgentID != ag.ID || msg.ProviderID != "chosen" || msg.Model != model || msg.Status != "done" {
				t.Fatalf("bad message %+v", msg)
			}
		}
	}
	submit(apitypes.AgentPromptRequest{Prompt: "switch", AgentID: ag.ID}, "author-default", false)
	mgr.SetToolBridge(&stubToolBridge{})
	submit(apitypes.AgentPromptRequest{Prompt: "override", ProviderID: "chosen", Model: "override"}, "override", true)
	submit(apitypes.AgentPromptRequest{Prompt: "inherit"}, "override", true)
	if _, err := mgr.Submit(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: "no consent", ProviderID: "other"}, nil); err == nil {
		t.Fatal("allowed an unconfirmed history transfer")
	}
	if _, err := mgr.Submit(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: "missing", ProviderID: "deleted"}, nil); err == nil {
		t.Fatal("missing provider accepted")
	}
	mgr.SetToolBridge(nil)
	receipt, err := mgr.Submit(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: "fail", ProviderID: "chosen", Model: "broken"}, nil)
	if err == nil || receipt.Message == nil || receipt.Message.Status != "failed" || receipt.Message.Model != "broken" {
		t.Fatal(receipt, err)
	}
	assertCall("broken", false)
	if resp, mode, err := mgr.CompleteWithAgent(ctx, ag.ID, "", "single"); err != nil || mode != "live_llm" || resp == "" {
		t.Fatal(resp, mode, err)
	}
	assertCall("author-default", false)
	if otherHits.Load() != 0 || len(calls) != 0 {
		t.Fatalf("unintended fallback: other=%d leftover=%d", otherHits.Load(), len(calls))
	}
}

func TestHistoryTransferToAnthropic(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	creds := agent.NewCredentials(dir)
	if err = creds.SetToken("mock", "local-test-credential"); err != nil {
		t.Fatal(err)
	}
	mgr := acp.NewManager(st, nil, creds, nil, dir, nil)
	defer mgr.Close()
	sess, err := st.CreateAgentSession(ctx, domain.AgentSession{AgentID: "agt_weft_byok", AgentSlug: "weft-byok"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = mgr.Submit(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: "history-marker"}, nil); err != nil {
		t.Fatal(err)
	}
	var hits atomic.Int32
	endpoint := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		body, err := io.ReadAll(r.Body)
		if err != nil || r.URL.Path != "/messages" || !strings.Contains(string(body), "history-marker") || !strings.Contains(string(body), `"model":"next"`) {
			t.Errorf("missing model or history: %s %v", body, err)
		}
		fmt.Fprint(w, `{"content":[{"text":"confirmed"}]}`)
	}))
	defer endpoint.Close()
	if err = st.SaveProvider(ctx, store.ProviderRecord{AgentProvider: domain.AgentProvider{ID: "to", Name: "Selected", Kind: "anthropic", DefaultModel: "original", BaseURL: endpoint.URL}, CredentialRef: "mock"}); err != nil {
		t.Fatal(err)
	}
	req := apitypes.AgentPromptRequest{Prompt: "continue", ProviderID: "to", Model: "next"}
	preview, err := mgr.PreviewHistory(ctx, sess.ID, req)
	if err != nil || !preview.ConfirmationRequired || preview.HistoryToken == "" {
		t.Fatal(preview, err)
	}
	req.HistoryToken = preview.HistoryToken
	tampered := req
	tampered.Model = "changed"
	if _, err = mgr.Submit(ctx, sess.ID, tampered, nil); err == nil || hits.Load() != 0 {
		t.Fatal("unexpected transfer", err, hits.Load())
	}
	receipt, err := mgr.Submit(ctx, sess.ID, req, nil)
	if err != nil || hits.Load() != 1 || receipt.Message == nil || receipt.Message.ContentMarkdown != "confirmed" {
		t.Fatal(receipt, err, hits.Load())
	}
	if _, err = mgr.Submit(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: "same target"}, nil); err != nil || hits.Load() != 2 {
		t.Fatal(err, hits.Load())
	}
}

func TestQueuedTargetFrozen(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	release := make(chan struct{})
	seen := make(chan string, 4)
	endpoint := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Model string }
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
		}
		seen <- body.Model
		select {
		case <-release:
		case <-r.Context().Done():
			return
		}
		fmt.Fprint(w, `{"choices":[{"message":{"content":"ok"}}]}`)
	}))
	defer endpoint.Close()
	provider := store.ProviderRecord{AgentProvider: domain.AgentProvider{ID: "p", Name: "P", Kind: "openai_compatible", DefaultModel: "initial", BaseURL: endpoint.URL}}
	if err = st.SaveProvider(ctx, provider); err != nil {
		t.Fatal(err)
	}
	mgr := acp.NewManager(st, nil, agent.NewCredentials(dir), nil, dir, nil)
	defer mgr.Close()
	sess, err := st.CreateAgentSession(ctx, domain.AgentSession{AgentID: "agt_weft_byok", AgentSlug: "weft-byok"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = mgr.Submit(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: "first", Async: true}, nil); err != nil {
		t.Fatal(err)
	}
	done := make(chan domain.AgentMessage, 1)
	queued, err := mgr.Submit(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: "next", Queue: true, ProviderID: "p"}, func(msg domain.AgentMessage) { done <- msg })
	if err != nil || !queued.Queued {
		t.Fatal(queued, err)
	}
	provider.DefaultModel = "changed"
	if err = st.SaveProvider(ctx, provider); err != nil {
		t.Fatal(err)
	}
	close(release)
	select {
	case msg := <-done:
		if msg.Status != "done" || msg.Model != "initial" || len(seen) != 2 || <-seen != "initial" || <-seen != "initial" {
			t.Fatal(msg)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("queued turn blocked")
	}
}
