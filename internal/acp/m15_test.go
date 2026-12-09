package acp

import (
	"encoding/json"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/vault/store"
	api "github.com/yeisme/weft/pkg/apitypes"
)

type modelTransport func(*http.Request) (*http.Response, error)

func (f modelTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestM15StreamingCancelAndQueuedFollowup(t *testing.T) {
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
	var calls atomic.Int32
	transport := modelTransport(func(r *http.Request) (*http.Response, error) {
		var payload struct{ Stream bool }
		if json.NewDecoder(r.Body).Decode(&payload) != nil || !payload.Stream {
			return nil, io.ErrUnexpectedEOF
		}
		rd, wr := io.Pipe()
		n := calls.Add(1)
		go func() {
			defer wr.Close()
			if n == 1 {
				io.WriteString(wr, "data: {\"choices\":[{\"delta\":{\"content\":\"partial\"}}]}\n\n")
				<-r.Context().Done()
				wr.CloseWithError(r.Context().Err())
				return
			}
			io.WriteString(wr, "data: {\"choices\":[{\"delta\":{\"content\":\"completed\"}}]}\n\ndata: [DONE]\n\n")
		}()
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"text/event-stream"}}, Body: rd}, nil
	})
	hub := events.NewHub(128)
	sub, err := hub.Subscribe(ctx, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer sub.Cancel()
	mgr := NewManager(st, nil, agent.NewCredentials(dir), hub, dir, &http.Client{Transport: transport})
	defer mgr.Close()
	sess, err := st.CreateAgentSession(ctx, domain.AgentSession{AgentID: "agt_weft_byok", AgentSlug: "weft-byok"})
	if err != nil {
		t.Fatal(err)
	}
	turn, err := mgr.Submit(ctx, sess.ID, api.AgentPromptRequest{Prompt: "First", Async: true}, nil)
	if err != nil || turn.Queued || turn.TurnID == "" || !turn.Async {
		t.Fatal(turn, err)
	}
	timeout := time.After(3 * time.Second)
	for waiting := true; waiting; {
		select {
		case ev := <-sub.Events:
			var v struct{ Kind, Delta string }
			json.Unmarshal(ev.Data, &v)
			waiting = v.Kind != "text" || v.Delta != "partial"
		case <-timeout:
			t.Fatal("no live delta before completion")
		}
	}
	done := make(chan domain.AgentMessage, 1)
	queued, err := mgr.Submit(ctx, sess.ID, api.AgentPromptRequest{Prompt: "Second", Queue: true, Async: true}, func(m domain.AgentMessage) { done <- m })
	if err != nil || !queued.Queued || queued.QueuedCount != 1 || calls.Load() != 1 {
		t.Fatal(queued, err)
	}
	if _, err = mgr.CancelSession(ctx, sess.ID); err != nil {
		t.Fatal(err)
	}
	select {
	case m := <-done:
		if m.ContentMarkdown != "completed" || m.Status != "done" {
			t.Fatal(m)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("follow-up never ran")
	}
	messages, err := st.ListAgentMessages(ctx, sess.ID)
	if err != nil || len(messages) != 4 || messages[1].ContentMarkdown != "partial" || messages[1].Status != "cancelled" || messages[2].ContentMarkdown != "Second" {
		t.Fatal(messages, err)
	}
}
func TestM15CleanContextAndOfflineLinks(t *testing.T) {
	a := domain.Asset{ID: "a", Title: "Sample [A]", Summary: "<script>unwanted()</script> Useful   <b>design</b>", Excerpt: "<!doctype html><style>body{color:red}</style>", Language: "html"}
	if got := cleanAssetSummaryForAgent(a, "en"); got != "Useful design" {
		t.Fatal(got)
	}
	a.Summary = ""
	for _, loc := range []string{"en", "zh-CN"} {
		text := synthesizeOfflineAgentReply(loc, "Review", []domain.Asset{a}, nil)
		if !strings.Contains(text, "(weft://asset/a)") || strings.Contains(text, "<style>") || strings.Contains(text, "<!doctype") {
			t.Fatal(text)
		}
	}
	a.Language = "typescript"
	a.Excerpt = "export function run() {\n return 1\n}"
	if got := cleanAssetSummaryForAgent(a, "zh-CN"); got != "TypeScript 代码片段" {
		t.Fatal(got)
	}
}
