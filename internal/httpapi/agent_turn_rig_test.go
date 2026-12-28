package httpapi_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

const rigToken = "turn-rig-token"

// modelBody is what the built-in Agent sends to an OpenAI shaped model server.
type modelBody struct {
	Model    string `json:"model"`
	Messages []struct {
		Role    string          `json:"role"`
		Content json.RawMessage `json:"content"`
	} `json:"messages"`
	Tools         []json.RawMessage `json:"tools"`
	StreamOptions json.RawMessage   `json:"stream_options"`
}

func (b modelBody) content(i int) string {
	var s string
	_ = json.Unmarshal(b.Messages[i].Content, &s)
	return s
}

// asked is what the person wrote last, followed by the context Weft adds to it.
func (b modelBody) asked() string {
	for i := len(b.Messages) - 1; i >= 0; i-- {
		if b.Messages[i].Role == "user" {
			return b.content(i)
		}
	}
	return ""
}

func (b modelBody) said(role, text string) bool {
	for i, m := range b.Messages {
		if m.Role == role && strings.Contains(b.content(i), text) {
			return true
		}
	}
	return false
}

type toolAsk struct{ name, args string }

// modelAnswer is one scripted response of the model server.
type modelAnswer struct {
	status  int // other than zero: answer with this status and body
	body    string
	first   string        // written at once, before hold
	paced   []string      // written one by one, 20 ms apart, before hold
	hold    chan struct{} // wait for it before writing the rest
	text    string
	tools   []toolAsk
	in, out int64 // reported usage; zero reports nothing
}

type turnModel struct {
	*httptest.Server
	mu     sync.Mutex
	bodies []modelBody
	script func(int, modelBody) modelAnswer
	stop   chan struct{}
}

func newTurnModel(t *testing.T, script func(int, modelBody) modelAnswer) *turnModel {
	t.Helper()
	m := &turnModel{script: script, stop: make(chan struct{})}
	m.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, err := io.ReadAll(r.Body)
		if err != nil {
			return // the Agent gave the request up while it was still being sent
		}
		var body modelBody
		if err := json.Unmarshal(raw, &body); err != nil {
			t.Errorf("model request: %v", err)
		}
		m.mu.Lock()
		n := len(m.bodies)
		m.bodies = append(m.bodies, body)
		m.mu.Unlock()
		m.write(w, r, m.script(n, body))
	}))
	t.Cleanup(func() {
		close(m.stop)
		m.Close()
	})
	return m
}

func (m *turnModel) write(w http.ResponseWriter, r *http.Request, a modelAnswer) {
	if a.status != 0 {
		w.WriteHeader(a.status)
		_, _ = io.WriteString(w, a.body)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	send := func(v any) {
		raw, _ := json.Marshal(v)
		fmt.Fprintf(w, "data: %s\n\n", raw)
		w.(http.Flusher).Flush()
	}
	delta := func(d map[string]any) { send(map[string]any{"choices": []any{map[string]any{"delta": d}}}) }
	if a.first != "" {
		delta(map[string]any{"content": a.first})
	}
	for _, part := range a.paced {
		delta(map[string]any{"content": part})
		time.Sleep(20 * time.Millisecond)
	}
	if a.hold != nil {
		select {
		case <-a.hold:
		case <-r.Context().Done():
			return
		case <-m.stop:
			return
		}
	}
	if a.text != "" {
		delta(map[string]any{"content": a.text})
	}
	for i, call := range a.tools {
		delta(map[string]any{"tool_calls": []any{map[string]any{"index": i, "id": fmt.Sprintf("call_%d", i), "type": "function", "function": map[string]any{"name": call.name, "arguments": call.args}}}})
	}
	send(map[string]any{"choices": []any{map[string]any{"delta": map[string]any{}, "finish_reason": "stop"}}})
	if a.in > 0 || a.out > 0 {
		send(map[string]any{"choices": []any{}, "usage": map[string]any{"prompt_tokens": a.in, "completion_tokens": a.out}})
	}
	_, _ = io.WriteString(w, "data: [DONE]\n\n")
}

func (m *turnModel) requests() []modelBody {
	m.mu.Lock()
	defer m.mu.Unlock()
	return slices.Clone(m.bodies)
}

// wait returns once the server has been asked n times.
func (m *turnModel) wait(t *testing.T, n int) []modelBody {
	t.Helper()
	eventually(t, fmt.Sprintf("%d model requests", n), func() bool { return len(m.requests()) >= n })
	return m.requests()
}

// prompts are the first lines of what the person wrote in each request, in order.
func (m *turnModel) prompts() []string {
	var out []string
	for _, b := range m.requests() {
		line, _, _ := strings.Cut(b.asked(), "\n")
		out = append(out, line)
	}
	return out
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for !ok() {
		if time.Now().After(deadline) {
			t.Fatalf("never happened: %s", what)
		}
		time.Sleep(10 * time.Millisecond)
	}
}

// turnRig is a server with the built-in Agent talking to a scripted model.
type turnRig struct {
	t       *testing.T
	dir     string
	vault   *ingest.Service
	hub     *events.Hub
	mgr     *acp.Manager
	srv     *httpapi.Server
	model   *turnModel
	locales map[string]string // of the conversations made here
}

func newTurnRig(t *testing.T, script func(int, modelBody) modelAnswer) *turnRig {
	t.Helper()
	r := &turnRig{t: t, dir: t.TempDir(), hub: events.NewHub(1024), model: newTurnModel(t, script), locales: map[string]string{}}
	vault, err := ingest.NewService(context.Background(), ingest.Config{VaultDir: filepath.Join(r.dir, "vault"), EventHub: r.hub, Workers: 1})
	if err != nil {
		t.Fatal(err)
	}
	r.vault = vault
	t.Cleanup(func() { _ = vault.Close() })
	r.start()
	t.Cleanup(func() { r.srv.Close() })
	r.provider("Local", r.model.URL, true)
	return r
}

func (r *turnRig) provider(name, url string, isDefault bool) string {
	r.t.Helper()
	var p apitypes.AgentProviderDTO
	r.do("POST", "/api/v1/agent/providers", map[string]any{"name": name, "kind": "openai_compatible", "base_url": url + "/v1", "default_model": "test-model", "is_default": isDefault}, 201, &p)
	return p.ID
}

// start opens a server on the rig's vault, the way a new daemon would.
func (r *turnRig) start() {
	r.t.Helper()
	ctx := context.Background()
	idx := index.New()
	if err := idx.Hydrate(ctx, r.vault.Store()); err != nil {
		r.t.Fatal(err)
	}
	r.mgr = acp.NewManager(r.vault.Store(), idx, agent.NewCredentials(r.dir), r.hub, r.dir, nil)
	if err := r.mgr.Recover(ctx); err != nil {
		r.t.Fatal(err)
	}
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "test", Vault: r.vault, Events: r.hub})
	r.srv = httpapi.NewServer(core, httpapi.Options{DataDir: r.dir, APIToken: rigToken, VaultService: r.vault, Index: idx, EventHub: r.hub, ACP: r.mgr})
}

// restart stops the daemon in good order and starts it again.
func (r *turnRig) restart() {
	r.t.Helper()
	r.srv.Close()
	r.start()
}

// crash starts a new daemon while the old one has not had a chance to tidy up.
func (r *turnRig) crash() {
	r.t.Helper()
	old := r.srv
	r.t.Cleanup(old.Close)
	r.start()
}

func (r *turnRig) do(method, path string, body any, want int, out any) *httptest.ResponseRecorder {
	r.t.Helper()
	rec := doJSONReq(r.t, r.srv, method, path, rigToken, body)
	if rec.Code != want {
		r.t.Fatalf("%s %s = %d, want %d: %s", method, path, rec.Code, want, rec.Body.String())
	}
	if out != nil {
		if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
			r.t.Fatalf("%s %s: %v: %s", method, path, err, rec.Body.String())
		}
	}
	return rec
}

const sessions = "/api/v1/agent/sessions/"

func (r *turnRig) newSession(locale string) string {
	r.t.Helper()
	var s apitypes.AgentSessionDTO
	r.do("POST", "/api/v1/agent/sessions", map[string]any{"locale": locale}, 201, &s)
	r.locales[s.ID] = locale
	return s.ID
}

// send posts a message the way Studio does: it runs now, or waits if the conversation is busy.
func (r *turnRig) send(sid, prompt string) apitypes.AgentPromptResponse {
	r.t.Helper()
	var out apitypes.AgentPromptResponse
	r.do("POST", sessions+sid+":prompt", map[string]any{"prompt": prompt, "async": true, "queue": true, "locale": r.locales[sid]}, 202, &out)
	return out
}

func (r *turnRig) get(sid string) apitypes.AgentSessionDTO {
	r.t.Helper()
	var s apitypes.AgentSessionDTO
	r.do("GET", sessions+sid, nil, 200, &s)
	return s
}

type statusBody struct {
	apitypes.AgentSessionStatusResponse
	Usage *apitypes.AgentUsageDTO `json:"usage"`
}

func (r *turnRig) status(sid string) statusBody {
	r.t.Helper()
	var s statusBody
	r.do("GET", sessions+sid+"/status", nil, 200, &s)
	return s
}

func (r *turnRig) queue(sid string) apitypes.AgentQueueResponse {
	r.t.Helper()
	var q apitypes.AgentQueueResponse
	r.do("GET", sessions+sid+"/queue", nil, 200, &q)
	return q
}

func (r *turnRig) activity(query string) apitypes.AgentActivityResponse {
	r.t.Helper()
	var a apitypes.AgentActivityResponse
	r.do("GET", "/api/v1/agent/activity"+query, nil, 200, &a)
	return a
}

// settle waits until no turn runs any more.
func (r *turnRig) settle() {
	r.t.Helper()
	eventually(r.t, "all turns end", func() bool { return r.mgr.ActiveTurns() == 0 })
}

// count asks the vault itself, where the routes would not show what was left behind.
func (r *turnRig) count(query string, args ...any) int {
	r.t.Helper()
	var n int
	if err := r.vault.Store().DB().QueryRow(query, args...).Scan(&n); err != nil {
		r.t.Fatal(err)
	}
	return n
}

func (r *turnRig) exec(query string, args ...any) {
	r.t.Helper()
	if _, err := r.vault.Store().DB().Exec(query, args...); err != nil {
		r.t.Fatal(err)
	}
}

// roles lists a conversation as "role:status" lines, with the first line of each message.
func turnRoles(s apitypes.AgentSessionDTO) []string {
	var out []string
	for _, m := range s.Messages {
		line, _, _ := strings.Cut(m.ContentMarkdown, "\n")
		out = append(out, m.Role+":"+m.Status+":"+line)
	}
	return out
}

// streamed waits until the Agent has passed on text containing want.
func streamed(t *testing.T, sub events.Subscription, want string) {
	t.Helper()
	var got strings.Builder
	timeout := time.After(10 * time.Second)
	for !strings.Contains(got.String(), want) {
		select {
		case ev := <-sub.Events:
			var chunk struct{ Kind, Delta string }
			_ = json.Unmarshal(ev.Data, &chunk)
			if chunk.Kind == "text" {
				got.WriteString(chunk.Delta)
			}
		case <-timeout:
			t.Fatalf("never streamed %q, got %q", want, got.String())
		}
	}
}
