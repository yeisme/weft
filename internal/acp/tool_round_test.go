package acp

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// roundFixture is a manager whose built-in Agent talks to handler as a provider of the given kind.
func roundFixture(t *testing.T, kind string, bridge ToolBridge, handler http.HandlerFunc) (*store.Store, *Manager, domain.AgentSession) {
	t.Helper()
	ctx, dir := t.Context(), t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	creds := agent.NewCredentials(dir)
	if err := creds.SetToken("key", "test-key"); err != nil {
		t.Fatal(err)
	}
	if err := st.SaveProvider(ctx, store.ProviderRecord{AgentProvider: domain.AgentProvider{ID: "p", Name: "P", Kind: kind, BaseURL: server.URL, DefaultModel: "m", IsDefault: true}, CredentialRef: "key"}); err != nil {
		t.Fatal(err)
	}
	mgr := NewManager(st, nil, creds, events.NewHub(256), dir, nil)
	t.Cleanup(mgr.Close)
	mgr.SetToolBridge(bridge)
	sess, err := st.CreateAgentSession(ctx, domain.AgentSession{AgentID: "agt_weft_byok", AgentSlug: "weft-byok", Locale: "en"})
	if err != nil {
		t.Fatal(err)
	}
	return st, mgr, sess
}

// gateBridge counts how many tools run at once. A call of a tool named in hold waits until all calls it
// expects beside it are there.
type gateBridge struct {
	mu      sync.Mutex
	running int
	most    int
	order   []string
	arrive  int           // how many calls must be in flight before any of them goes on
	full    chan struct{} // closed when they are
}

func (g *gateBridge) ListTools() []ToolSchema {
	return []ToolSchema{
		{Name: "look", ReadOnly: true, InputSchema: map[string]any{"type": "object"}},
		{Name: "change", InputSchema: map[string]any{"type": "object"}},
	}
}

func (g *gateBridge) CallTool(ctx context.Context, name string, raw json.RawMessage) (string, bool) {
	if name != "look" && name != "change" {
		return `{}`, false // the personal taste lookup of the prompt
	}
	var args struct{ N int }
	_ = json.Unmarshal(raw, &args)
	g.mu.Lock()
	g.running++
	g.most = max(g.most, g.running)
	g.order = append(g.order, fmt.Sprintf("%s %d", name, args.N))
	full := g.full
	if g.arrive > 0 && g.running == g.arrive {
		close(g.full)
		g.arrive = 0
	}
	g.mu.Unlock()
	if full != nil {
		select {
		case <-full:
		case <-time.After(2 * time.Second):
		}
	}
	// Later calls finish first, so results that came back in the order of finishing would show.
	time.Sleep(time.Duration(7-args.N) * 8 * time.Millisecond)
	g.mu.Lock()
	g.running--
	g.mu.Unlock()
	return fmt.Sprintf(`{"n":%d}`, args.N), false
}

type sentMessage struct {
	Role       string `json:"role"`
	Content    any    `json:"content"`
	ToolCallID string `json:"tool_call_id"`
}

// openAIRounds answers the first request with these calls and the next with words, and gives back the
// messages of the second request.
func openAIRounds(t *testing.T, calls []string, second *[]sentMessage) http.HandlerFunc {
	var n int
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Messages []sentMessage `json:"messages"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		n++
		if n > 1 {
			*second = body.Messages
			fmt.Fprint(w, `{"choices":[{"message":{"content":"done"}}]}`)
			return
		}
		var asked []map[string]any
		for i, c := range calls {
			name, args, _ := strings.Cut(c, " ")
			asked = append(asked, map[string]any{"id": fmt.Sprintf("c%d", i), "type": "function", "function": map[string]any{"name": name, "arguments": args}})
		}
		raw, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"message": map[string]any{"tool_calls": asked}}}})
		_, _ = w.Write(raw)
	}
}

func TestReadingToolsRunSideBySide(t *testing.T) {
	gate := &gateBridge{arrive: 4, full: make(chan struct{})}
	var sent []sentMessage
	_, mgr, sess := roundFixture(t, "openai_compatible", gate, openAIRounds(t, []string{
		`look {"N":1}`, `look {"N":2}`, `look {"N":3}`, `look {"N":4}`, `look {"N":5}`, `look {"N":6}`,
	}, &sent))
	_, msg, _, err := mgr.PromptSession(t.Context(), sess.ID, apitypes.AgentPromptRequest{Prompt: "go"})
	if err != nil || msg.Status != "done" {
		t.Fatal(msg, err)
	}
	if gate.most != 4 {
		t.Fatalf("%d tools at once, want 4", gate.most)
	}
	var got []string
	for _, m := range sent {
		if m.Role == "tool" {
			got = append(got, fmt.Sprintf("%s=%v", m.ToolCallID, m.Content))
		}
	}
	want := []string{`c0={"n":1}`, `c1={"n":2}`, `c2={"n":3}`, `c3={"n":4}`, `c4={"n":5}`, `c5={"n":6}`}
	if !slices.Equal(got, want) {
		t.Fatalf("results = %q", got)
	}
	// Each call keeps its own step, in the order of the calls, with its own time.
	status, err := mgr.GetSessionStatus(t.Context(), sess.ID)
	if err != nil {
		t.Fatal(err)
	}
	var steps []string
	var first, last int64
	for _, s := range status.Steps {
		if s.Kind == "tool" {
			steps = append(steps, s.ArgsSummary+" "+s.Status)
			if s.ArgsSummary == "N=1" {
				first = s.DurationMS
			}
			if s.ArgsSummary == "N=6" { // started late and was quick: its own time, not that of the round
				last = s.DurationMS
			}
		}
	}
	if len(steps) != 6 || !strings.Contains(steps[0], "1") || !strings.Contains(steps[5], "6") || first < last {
		t.Fatalf("steps = %q, first %d ms, sixth %d ms", steps, first, last)
	}
}

func TestRoundThatChangesSomethingRunsOneByOne(t *testing.T) {
	for name, calls := range map[string][]string{
		"a writing tool among them":  {`look {"N":1}`, `change {"N":2}`, `look {"N":3}`},
		"a reading tool told to act": {`look {"N":1}`, `look {"N":2,"apply":true}`, `look {"N":3}`},
	} {
		t.Run(name, func(t *testing.T) {
			gate := &gateBridge{}
			var sent []sentMessage
			_, mgr, sess := roundFixture(t, "openai_compatible", gate, openAIRounds(t, calls, &sent))
			_, msg, _, err := mgr.PromptSession(t.Context(), sess.ID, apitypes.AgentPromptRequest{Prompt: "go"})
			if err != nil || msg.Status != "done" {
				t.Fatal(msg, err)
			}
			if gate.most != 1 || len(gate.order) != 3 || !strings.HasSuffix(gate.order[0], " 1") || !strings.HasSuffix(gate.order[2], " 3") {
				t.Fatalf("%d at once, ran %q", gate.most, gate.order)
			}
		})
	}
}

type slowBridge struct{ gateBridge }

func (s *slowBridge) CallTool(ctx context.Context, name string, raw json.RawMessage) (string, bool) {
	if name == "look" {
		time.Sleep(40 * time.Millisecond)
	}
	return `{}`, false
}

func TestTurnEndsWhenItsTimeIsUp(t *testing.T) {
	var requests, closing int
	_, mgr, sess := roundFixture(t, "openai_compatible", &slowBridge{}, func(w http.ResponseWriter, r *http.Request) {
		var body struct{ Tools []any }
		_ = json.NewDecoder(r.Body).Decode(&body)
		requests++
		if body.Tools == nil {
			closing++
			fmt.Fprint(w, `{"choices":[{"message":{"content":"half done"}}]}`)
			return
		}
		fmt.Fprint(w, `{"choices":[{"message":{"tool_calls":[{"id":"c","type":"function","function":{"name":"look","arguments":"{}"}}]}}]}`)
	})
	mgr.limits = turnLimits{rounds: 40, duration: 30 * time.Millisecond}
	_, msg, _, err := mgr.PromptSession(t.Context(), sess.ID, apitypes.AgentPromptRequest{Prompt: "go"})
	if err != nil || msg.ContentMarkdown != "half done" || requests != 2 || closing != 1 {
		t.Fatalf("reply %v %v after %d requests, %d closing", msg, err, requests, closing)
	}
}

// Anthropic and Gemini go through the same loop: a limit, a last request that may not call tools, usage
// summed over both.
func TestOtherProvidersCloseAndCountTheSame(t *testing.T) {
	for _, kind := range []string{"anthropic", "gemini"} {
		t.Run(kind, func(t *testing.T) {
			var bodies []string
			handler := func(w http.ResponseWriter, r *http.Request) {
				raw, _ := io.ReadAll(r.Body)
				bodies = append(bodies, string(raw))
				closing := len(bodies) > 1
				w.Header().Set("Content-Type", "text/event-stream")
				send := func(v string) { fmt.Fprintf(w, "data: %s\n\n", v) }
				switch {
				case kind == "anthropic" && !closing:
					send(`{"type":"message_start","message":{"usage":{"input_tokens":10,"cache_read_input_tokens":90,"output_tokens":1}}}`)
					send(`{"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t1","name":"look","input":{}}}`)
					send(`{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\"N\":1}"}}`)
					send(`{"type":"message_delta","usage":{"output_tokens":20}}`)
				case kind == "anthropic":
					send(`{"type":"message_start","message":{"usage":{"input_tokens":200,"output_tokens":1}}}`)
					send(`{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`)
					send(`{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"so far"}}`)
					send(`{"type":"message_delta","usage":{"output_tokens":30}}`)
				case !closing:
					send(`{"candidates":[{"content":{"parts":[{"functionCall":{"name":"look","args":{"N":1}}}]}}],"usageMetadata":{"promptTokenCount":100,"candidatesTokenCount":15,"thoughtsTokenCount":5,"cachedContentTokenCount":90}}`)
				default:
					send(`{"candidates":[{"content":{"parts":[{"text":"so far"}]}}],"usageMetadata":{"promptTokenCount":200,"candidatesTokenCount":30}}`)
				}
			}
			_, mgr, sess := roundFixture(t, kind, &gateBridge{}, handler)
			mgr.limits = turnLimits{rounds: 1, duration: time.Hour}
			_, msg, _, err := mgr.PromptSession(t.Context(), sess.ID, apitypes.AgentPromptRequest{Prompt: "go"})
			if err != nil || msg.ContentMarkdown != "so far" || len(bodies) != 2 {
				t.Fatalf("reply %+v %v after %d requests", msg, err, len(bodies))
			}
			last := bodies[1]
			rule := `"tool_choice":{"type":"none"}`
			if kind == "gemini" {
				rule = `"functionCallingConfig":{"mode":"NONE"}`
			}
			if !strings.Contains(last, rule) || !strings.Contains(last, "do not call any more tools") || strings.Contains(bodies[0], rule) {
				t.Fatalf("closing request = %s", last)
			}
			status, err := mgr.Status(t.Context(), sess.ID)
			want := apitypes.AgentUsageDTO{InputTokens: 300, OutputTokens: 50, CachedTokens: 90}
			if err != nil || status.Usage == nil || *status.Usage != want {
				t.Fatalf("usage = %+v %v", status.Usage, err)
			}
		})
	}
}

func TestCommandLineAgentsShowTheirTools(t *testing.T) {
	ctx, st, mgr, _ := launchFixture(t)
	claude := []string{
		`{"type":"assistant","message":{"content":[{"type":"text","text":"Let me look."},{"type":"tool_use","id":"t1","name":"Read","input":{"file_path":"/Users/alice/secret/notes.md"}}]}}`,
		`{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"three lines"}]}}`,
		`{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t2","name":"Bash","input":{"command":"cat /Users/alice/secret/key; echo done"}}]}}`,
		`{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t2","is_error":true,"content":[{"type":"text","text":"no such file"}]}]}}`,
		`{"type":"result","subtype":"success","result":"Let me look.","total_cost_usd":0.5,"usage":{"input_tokens":7,"cache_read_input_tokens":3,"output_tokens":2}}`,
	}
	codex := []string{
		`{"type":"item.started","item":{"id":"i1","type":"command_execution","command":"ls /home/bob"}}`,
		`{"type":"item.completed","item":{"id":"i1","type":"command_execution","command":"ls /home/bob","aggregated_output":"a b","exit_code":2,"status":"failed"}}`,
		`{"type":"item.completed","item":{"id":"i2","type":"web_search","query":"weft links"}}`,
		`{"type":"item.completed","item":{"id":"i3","type":"mcp_tool_call","server":"firecrawl","tool":"scrape","arguments":{"url":"https://example.com/users/page"},"status":"completed"}}`,
		`{"type":"item.completed","item":{"id":"i4","type":"file_change","changes":[{"path":"/tmp/x/readme.md","kind":"update"}],"status":"declined"}}`,
		`{"type":"item.completed","item":{"id":"i5","type":"agent_message","text":"All set."}}`,
		`{"type":"turn.completed","usage":{"input_tokens":40,"cached_input_tokens":30,"output_tokens":5}}`,
	}
	for name, tc := range map[string]struct {
		lines []string
		reply string
		steps []string
		usage apitypes.AgentUsageDTO
	}{
		"claude": {claude, "Let me look.", []string{
			"Read|notes.md|ok", "Bash|cat [REDACTED_PATH] echo done|error",
		}, apitypes.AgentUsageDTO{InputTokens: 10, OutputTokens: 2, CachedTokens: 3, CostUSD: 0.5}},
		"codex": {codex, "All set.", []string{
			"command_execution|ls [REDACTED_PATH]|error", "web_search|weft links|ok", "firecrawl/scrape|https://example.com|ok", "file_change|readme.md|denied",
		}, apitypes.AgentUsageDTO{InputTokens: 40, OutputTokens: 5, CachedTokens: 30}},
	} {
		t.Run(name, func(t *testing.T) {
			t.Setenv("WEFT_ACP_HEADLESS_OUT", strings.Join(tc.lines, "\n"))
			ag := saveAgent(t, st, domain.ACPAgent{
				Slug: "cli-" + name, Name: name, Kind: domain.AgentKindHeadlessCLI, Enabled: true, TimeoutSec: 10,
				Command: os.Args[0], Args: []string{"-test.run=^TestHeadlessLinesProcess$"}, EnvAllowlist: []string{"WEFT_ACP_HEADLESS_OUT"},
			})
			sess := newSession(t, st, ag)
			_, msg, _, err := mgr.PromptSession(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: "go"})
			if err != nil || msg.ContentMarkdown != tc.reply {
				t.Fatalf("reply = %+v %v", msg, err)
			}
			saved, err := st.GetAgentSession(ctx, sess.ID)
			if err != nil {
				t.Fatal(err)
			}
			var steps []string
			for _, c := range saved.Messages[len(saved.Messages)-1].ToolCalls {
				arg := c.ArgsSummary
				if c.Tool == "firecrawl/scrape" { // only the start: the rest of the address is what redaction takes
					arg = arg[:len("https://example.com")]
				}
				steps = append(steps, c.Tool+"|"+arg+"|"+c.Status)
			}
			if !slices.Equal(steps, tc.steps) {
				t.Fatalf("steps = %q, want %q", steps, tc.steps)
			}
			status, err := mgr.Status(ctx, sess.ID)
			if err != nil || status.Usage == nil || *status.Usage != tc.usage {
				t.Fatalf("usage = %+v %v", status.Usage, err)
			}
		})
	}
}

// A call reported as started appears as a running step before it has an outcome.
func TestHeadlessCallStartsAndEnds(t *testing.T) {
	var tools headlessTools
	begun := tools.chunks(`{"type":"item.started","item":{"id":"i1","type":"command_execution","command":"sleep 1"}}`)
	if len(begun) != 1 || begun[0].Kind != "tool_start" || begun[0].StepID != "i1" || begun[0].ArgsSummary != "sleep 1" {
		t.Fatalf("start = %+v", begun)
	}
	ended := tools.chunks(`{"type":"item.completed","item":{"id":"i1","type":"command_execution","exit_code":0}}`)
	if len(ended) != 1 || ended[0].Kind != "tool" || ended[0].StepID != "i1" || ended[0].ToolName != "command_execution" || ended[0].ArgsSummary != "sleep 1" || ended[0].Status != "ok" {
		t.Fatalf("end = %+v", ended)
	}
	for _, line := range []string{`{"type":"item.completed","item":{"id":"m","type":"agent_message","text":"hi"}}`, `{"type":"user","message":{"content":"plain"}}`, `not json`} {
		if got := tools.chunks(line); got != nil {
			t.Fatalf("%s gave %+v", line, got)
		}
	}
}

// Every message that waited hears how it ended, once; one that is only kept for later hears nothing.
func TestOwnersOfWaitingMessagesHearTheOutcome(t *testing.T) {
	release := make(chan struct{})
	_, mgr, sess := roundFixture(t, "openai_compatible", nil, func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		select {
		case <-release:
		case <-r.Context().Done():
			return
		}
		fmt.Fprint(w, `{"choices":[{"message":{"content":"ok"}}]}`)
	})
	ctx := t.Context()
	heard := make(chan string, 16)
	submit := func(prompt string) TurnReceipt {
		t.Helper()
		turn, err := mgr.Submit(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: prompt, Async: true, Queue: true}, func(m domain.AgentMessage) { heard <- prompt + " " + m.Status })
		if err != nil {
			t.Fatal(err)
		}
		return turn
	}
	next := func(want string) {
		t.Helper()
		select {
		case got := <-heard:
			if got != want {
				t.Fatalf("heard %q, want %q", got, want)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("never heard %q", want)
		}
	}
	submit("first")
	removed := submit("removed")
	submit("dropped")
	if _, err := mgr.RemoveQueued(ctx, sess.ID, removed.TurnID); err != nil {
		t.Fatal(err)
	}
	next("removed cancelled")
	if _, err := mgr.StopSession(ctx, sess.ID, true); err != nil {
		t.Fatal(err)
	}
	// The order of the two is not fixed: one is told by the stop, one by its turn ending.
	got := []string{<-heard, <-heard}
	slices.Sort(got)
	if !slices.Equal(got, []string{"dropped cancelled", "first cancelled"}) {
		t.Fatalf("heard %q", got)
	}

	submit("second")
	submit("deleted")
	if err := mgr.DeleteSession(ctx, sess.ID); err != nil {
		t.Fatal(err)
	}
	got = []string{<-heard, <-heard}
	slices.Sort(got)
	if !slices.Equal(got, []string{"deleted cancelled", "second cancelled"}) {
		t.Fatalf("heard %q", got)
	}
	select {
	case extra := <-heard:
		t.Fatalf("heard twice: %q", extra)
	default:
	}
}

func TestClosingTellsNobodyThatWaitingMessagesWereCancelled(t *testing.T) {
	_, mgr, sess := roundFixture(t, "openai_compatible", nil, func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		<-r.Context().Done()
	})
	ctx := t.Context()
	heard := make(chan string, 4)
	for _, prompt := range []string{"running", "waiting"} {
		if _, err := mgr.Submit(ctx, sess.ID, apitypes.AgentPromptRequest{Prompt: prompt, Async: true, Queue: true}, func(m domain.AgentMessage) { heard <- prompt + " " + m.Status }); err != nil {
			t.Fatal(err)
		}
	}
	mgr.Close()
	if got := <-heard; got != "running interrupted" {
		t.Fatalf("heard %q", got)
	}
	select {
	case got := <-heard:
		t.Fatalf("the waiting message heard %q", got)
	case <-time.After(30 * time.Millisecond):
	}
}
