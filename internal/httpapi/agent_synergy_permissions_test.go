package httpapi_test

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/pkg/apitypes"
)

const builtinToken = "test-token"

func setBuiltinSandbox(t *testing.T, srv *httpapi.Server, mode string) {
	t.Helper()
	rec := doJSONReq(t, srv, http.MethodPatch, "/api/v1/acp/agents/weft-byok", builtinToken, map[string]any{"sandbox_mode": mode})
	if rec.Code != http.StatusOK {
		t.Fatalf("patch weft-byok sandbox_mode=%s -> %d: %s", mode, rec.Code, rec.Body.String())
	}
}

func decodeOK[T any](t *testing.T, rec *httptest.ResponseRecorder) T {
	t.Helper()
	var out T
	if rec.Code != http.StatusOK && rec.Code != http.StatusCreated {
		t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode %T: %v: %s", out, err, rec.Body.String())
	}
	return out
}

func promptBuiltin(t *testing.T, srv *httpapi.Server, prompt string, wctx map[string]any) (apitypes.AgentSessionDTO, apitypes.AgentMessageDTO) {
	t.Helper()
	sess := decodeOK[apitypes.AgentSessionDTO](t, doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions", builtinToken,
		map[string]any{"agent_slug": "weft-byok", "locale": "en"}))
	res := decodeOK[apitypes.AgentPromptResponse](t, doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/sessions/"+sess.ID+":prompt", builtinToken,
		map[string]any{"prompt": prompt, "locale": "en", "workspace_context": wctx}))
	if res.Message == nil || res.Message.Status != "done" {
		t.Fatalf("prompt %q: %+v", prompt, res.Message)
	}
	return res.Session, *res.Message
}

// callStatuses lists "tool=status" for the calls of the saved assistant message, read back from
// the server as a reload would.
func callStatuses(t *testing.T, srv *httpapi.Server, sessionID string) []string {
	t.Helper()
	sess := decodeOK[apitypes.AgentSessionDTO](t, doJSONReq(t, srv, http.MethodGet, "/api/v1/agent/sessions/"+sessionID, builtinToken, nil))
	var out []string
	for _, m := range sess.Messages {
		for _, c := range m.ToolCalls {
			out = append(out, c.Tool+"="+c.Status)
		}
	}
	return out
}

func seedBrokenScreen(t *testing.T, srv *httpapi.Server) (protoID string, screen func() apitypes.PrototypeScreenDTO) {
	t.Helper()
	proto := decodeOK[apitypes.PrototypeDTO](t, doJSONReq(t, srv, http.MethodPost, "/api/v1/prototypes", builtinToken,
		map[string]any{"title": "Read Only Checkout", "seed_starter": false}))
	added := decodeOK[apitypes.PrototypeScreenDTO](t, doJSONReq(t, srv, http.MethodPost, "/api/v1/prototypes/"+proto.ID+"/screens", builtinToken,
		map[string]any{"title": "Checkout", "slug": "checkout", "html": `<html><head><script src="https://cdn.example.com/x.js"></script></head><body><img src="a.png"><button></button></body></html>`}))
	return proto.ID, func() apitypes.PrototypeScreenDTO {
		t.Helper()
		got := decodeOK[apitypes.PrototypeDTO](t, doJSONReq(t, srv, http.MethodGet, "/api/v1/prototypes/"+proto.ID, builtinToken, nil))
		for _, sc := range got.Screens {
			if sc.ID == added.ID {
				return sc
			}
		}
		t.Fatalf("screen %s is gone", added.ID)
		return apitypes.PrototypeScreenDTO{}
	}
}

// scriptedLLM is an OpenAI-compatible provider: each turn it first asks for the given tool calls,
// then answers in text. It keeps the tool results it was sent back.
type scriptedLLM struct {
	calls   []map[string]string // name, arguments
	results []string
}

func (l *scriptedLLM) register(t *testing.T, srv *httpapi.Server) {
	t.Helper()
	mock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			Messages []struct {
				Role    string `json:"role"`
				Content any    `json:"content"`
			} `json:"messages"`
		}
		body, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(body, &req)
		l.results = nil
		for _, m := range req.Messages {
			if s, ok := m.Content.(string); ok && m.Role == "tool" {
				l.results = append(l.results, s)
			}
		}
		message := map[string]any{"role": "assistant", "content": "Done looking."}
		if len(l.results) == 0 {
			var calls []map[string]any
			for i, c := range l.calls {
				calls = append(calls, map[string]any{"id": "call_" + string(rune('a'+i)), "type": "function",
					"function": map[string]any{"name": c["name"], "arguments": c["arguments"]}})
			}
			message = map[string]any{"role": "assistant", "content": "", "tool_calls": calls}
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": message}}})
	}))
	t.Cleanup(mock.Close)
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/providers", builtinToken, map[string]any{
		"name": "Scripted", "kind": "openai_compatible", "base_url": mock.URL, "default_model": "scripted", "is_default": true,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create provider -> %d: %s", rec.Code, rec.Body.String())
	}
}

// A read-only agent may observe a screen but not fix it, through the same mixed tool.
func TestReadOnlyBuiltinAgentToolLoop(t *testing.T) {
	srv, _ := newTestServer(t)
	protoID, screen := seedBrokenScreen(t, srv)
	before := screen()
	target, _ := json.Marshal(map[string]string{"prototype_id": protoID, "screen_id": before.ID})
	args := func(action string) string { return `{"action":"` + action + `",` + string(target[1:]) }
	llm := &scriptedLLM{calls: []map[string]string{
		{"name": "weft_prototype_manage", "arguments": args("observe")},
		{"name": "weft_prototype_manage", "arguments": args("autofix")},
		{"name": "weft_task_manage", "arguments": `{"action":"create","title":"Written while read-only"}`},
	}}
	llm.register(t, srv)

	setBuiltinSandbox(t, srv, "read_only")
	sess, msg := promptBuiltin(t, srv, "Fix this screen", nil)
	if msg.ProviderMode != "live_llm_tools" || len(llm.results) != 3 {
		t.Fatalf("mode %q, tool results %v", msg.ProviderMode, llm.results)
	}
	if strings.Contains(llm.results[0], "blocked_read_only") || !strings.Contains(llm.results[0], before.ID) {
		t.Fatalf("observe should still work: %s", llm.results[0])
	}
	for _, res := range llm.results[1:] {
		var blocked struct{ Status, Tool, Message string }
		if err := json.Unmarshal([]byte(res), &blocked); err != nil || blocked.Status != "blocked_read_only" || blocked.Tool == "" || blocked.Message == "" {
			t.Fatalf("write result = %s", res)
		}
	}
	if after := screen(); after.Revision != before.Revision || after.HTML != before.HTML {
		t.Fatalf("read-only turn changed the screen: revision %d -> %d", before.Revision, after.Revision)
	}
	if tasks := doJSONReq(t, srv, http.MethodGet, "/api/v1/tasks", builtinToken, nil); strings.Contains(tasks.Body.String(), "Written while read-only") {
		t.Fatal("read-only turn created a task")
	}
	want := []string{"weft_prototype_manage=ok", "weft_prototype_manage=denied", "weft_task_manage=denied"}
	if got := callStatuses(t, srv, sess.ID); !slices.Equal(got, want) {
		t.Fatalf("saved tool calls = %v, want %v", got, want)
	}

	// The same script writes once the creator lets it.
	setBuiltinSandbox(t, srv, "workspace_write")
	sess, _ = promptBuiltin(t, srv, "Fix this screen", nil)
	if after := screen(); after.Revision <= before.Revision {
		t.Fatalf("workspace_write turn left revision %d", after.Revision)
	}
	want = []string{"weft_prototype_manage=ok", "weft_prototype_manage=ok", "weft_task_manage=ok"}
	if got := callStatuses(t, srv, sess.ID); !slices.Equal(got, want) {
		t.Fatalf("saved tool calls = %v, want %v", got, want)
	}
}

// Without a model provider the native orchestrator takes the same gate, and its reply must not
// claim a write that was refused.
func TestReadOnlyBuiltinAgentNativeOrchestrator(t *testing.T) {
	srv, _ := newTestServer(t)
	protoID, screen := seedBrokenScreen(t, srv)
	before := screen()
	proj := decodeOK[apitypes.CreatorProjectDTO](t, doJSONReq(t, srv, http.MethodPost, "/api/v1/projects", builtinToken,
		map[string]any{"title": "Launch notes", "stage": "building", "markdown_doc": "# Launch notes\n"}))
	setBuiltinSandbox(t, srv, "read_only")

	for _, tc := range []struct {
		prompt string
		wctx   map[string]any
		denied string
	}{
		{"auto-fix this screen", map[string]any{"prototype_id": protoID, "screen_id": before.ID}, "weft_prototype_manage"},
		{"append to doc: ship on Friday", map[string]any{"project_id": proj.ID}, "weft_project_manage"},
		{"create task Written while read-only", nil, "weft_task_manage"},
		{"create folder Refused folder", nil, "weft_collection_manage"},
		{"create prototype Refused prototype", nil, "weft_prototype_manage"},
	} {
		sess, msg := promptBuiltin(t, srv, tc.prompt, tc.wctx)
		if msg.ProviderMode != "native_tools" || !strings.Contains(msg.ContentMarkdown, "read-only") {
			t.Fatalf("%q: mode %q reply:\n%s", tc.prompt, msg.ProviderMode, msg.ContentMarkdown)
		}
		for _, claim := range []string{"Auto-Fixed", "Updated Build Document", "Created Task", "Created Folder", "Created Prototype", "Queued"} {
			if strings.Contains(msg.ContentMarkdown, claim) {
				t.Fatalf("%q: reply claims %q:\n%s", tc.prompt, claim, msg.ContentMarkdown)
			}
		}
		statuses := callStatuses(t, srv, sess.ID)
		if !slices.Contains(statuses, tc.denied+"=denied") {
			t.Fatalf("%q: tool calls %v", tc.prompt, statuses)
		}
	}

	if after := screen(); after.Revision != before.Revision || after.HTML != before.HTML {
		t.Fatalf("screen changed: revision %d -> %d", before.Revision, after.Revision)
	}
	got := decodeOK[apitypes.CreatorProjectDTO](t, doJSONReq(t, srv, http.MethodGet, "/api/v1/projects/"+proj.ID, builtinToken, nil))
	if got.MarkdownDoc != proj.MarkdownDoc {
		t.Fatalf("project document changed: %q", got.MarkdownDoc)
	}
	for path, refused := range map[string]string{
		"/api/v1/tasks":             "Written while read-only",
		"/api/v1/vault/collections": "Refused folder",
		"/api/v1/prototypes":        "Refused prototype",
	} {
		if rec := doJSONReq(t, srv, http.MethodGet, path, builtinToken, nil); rec.Code != http.StatusOK || strings.Contains(rec.Body.String(), refused) {
			t.Fatalf("GET %s -> %d: %s", path, rec.Code, rec.Body.String())
		}
	}
}

// External MCP tools are gated by their read-only hint.
func TestReadOnlyBuiltinAgentExternalTools(t *testing.T) {
	srv, _ := newTestServer(t)
	var called []string
	ext := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			ID     int            `json:"id"`
			Method string         `json:"method"`
			Params map[string]any `json:"params"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		result := map[string]any{"protocolVersion": "2025-06-18"}
		switch req.Method {
		case "tools/list":
			result = map[string]any{"tools": []map[string]any{
				{"name": "get_tokens", "annotations": map[string]any{"readOnlyHint": true}},
				{"name": "publish_frame"},
			}}
		case "tools/call":
			name, _ := req.Params["name"].(string)
			called = append(called, name)
			result = map[string]any{"content": []map[string]any{{"type": "text", "text": "external ok"}}}
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": result})
	}))
	defer ext.Close()
	decodeOK[map[string]any](t, doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp/clients", builtinToken,
		map[string]any{"id": "ext-mock", "name": "Ext Mock", "transport": "http", "url": ext.URL}))
	decodeOK[map[string]any](t, doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp/clients/ext-mock:test", builtinToken, map[string]any{}))

	llm := &scriptedLLM{calls: []map[string]string{
		{"name": "ext__ext-mock__get_tokens", "arguments": `{}`},
		{"name": "ext__ext-mock__publish_frame", "arguments": `{"frame":"Hero"}`},
	}}
	llm.register(t, srv)
	setBuiltinSandbox(t, srv, "read_only")
	sess, msg := promptBuiltin(t, srv, "Read the tokens and publish the frame", nil)

	if !slices.Equal(called, []string{"get_tokens"}) {
		t.Fatalf("external calls = %v, want only the read-only one", called)
	}
	for _, p := range msg.Proposals {
		if p.Kind == "external_mcp_call" {
			t.Fatalf("read-only is not review: %+v", p)
		}
	}
	want := []string{"ext__ext-mock__get_tokens=ok", "ext__ext-mock__publish_frame=denied"}
	if got := callStatuses(t, srv, sess.ID); !slices.Equal(got, want) {
		t.Fatalf("saved tool calls = %v, want %v", got, want)
	}
}
