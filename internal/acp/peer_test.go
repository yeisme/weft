package acp

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

// peerAsk is one message the fake peer sends during session/prompt. A nil ID makes it a
// notification; the ID "$prompt" reuses the ID of the client's pending session/prompt; the method
// "$fail" ends the turn with an error instead.
type peerAsk struct {
	ID     json.RawMessage `json:"id,omitempty"`
	Method string          `json:"method"`
	Params json.RawMessage `json:"params,omitempty"`
}

// peerFrame is what the peer reads and writes. It keeps IDs raw so it can tell 3 from "3".
type peerFrame struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *RPCError       `json:"error,omitempty"`
}

const peerFinalText = "finished after the answer"

// TestPermissionPeerProcess is a fake ACP peer for the request handling tests. It only acts when
// WEFT_ACP_PEER_ASK is set: during session/prompt it sends those messages one at a time, waits for
// the answer to each request and then finishes the turn. Every line it reads is appended to
// WEFT_ACP_PEER_LOG.
func TestPermissionPeerProcess(t *testing.T) {
	script := os.Getenv("WEFT_ACP_PEER_ASK")
	if script == "" {
		return
	}
	// Never outlive a test run, even if the code under test fails to stop this process.
	time.AfterFunc(30*time.Second, func() { os.Exit(3) })
	var asks []peerAsk
	if json.Unmarshal([]byte(script), &asks) != nil {
		os.Exit(2)
	}
	in := bufio.NewScanner(os.Stdin)
	read := func() peerFrame {
		if !in.Scan() {
			os.Exit(0)
		}
		if path := os.Getenv("WEFT_ACP_PEER_LOG"); path != "" {
			if f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
				fmt.Fprintln(f, in.Text())
				_ = f.Close()
			}
		}
		var frame peerFrame
		_ = json.Unmarshal(in.Bytes(), &frame)
		return frame
	}
	send := func(frame peerFrame) {
		frame.JSONRPC = "2.0"
		raw, _ := json.Marshal(frame)
		fmt.Println(string(raw))
	}
	for {
		switch req := read(); req.Method {
		case "initialize":
			send(peerFrame{ID: req.ID, Result: json.RawMessage(`{"protocolVersion":1}`)})
		case "session/new":
			send(peerFrame{ID: req.ID, Result: json.RawMessage(`{"sessionId":"s1"}`)})
		case "session/prompt":
			failed := false
			for _, ask := range asks {
				if ask.Method == "$fail" {
					send(peerFrame{ID: req.ID, Error: &RPCError{Code: -32000, Message: "model unavailable"}})
					failed = true
					break
				}
				id := ask.ID
				if string(id) == `"$prompt"` {
					id = req.ID
				}
				send(peerFrame{ID: id, Method: ask.Method, Params: ask.Params})
				if id == nil || string(id) == "null" {
					continue
				}
				for {
					if reply := read(); reply.Method == "" && string(reply.ID) == string(id) {
						break
					}
				}
			}
			if failed {
				continue
			}
			send(peerFrame{Method: "session/update", Params: json.RawMessage(`{"sessionId":"s1","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"` + peerFinalText + `"}}}`)})
			send(peerFrame{ID: req.ID, Result: json.RawMessage(`{"stopReason":"end_turn"}`)})
		}
	}
}

// permissionAsk builds session/request_permission for a call of its own, named after the request.
func permissionAsk(id, kind string, options ...string) peerAsk {
	return permissionFor("call-"+strings.Trim(id, `"$`), id, "Change notes.md", kind, options...)
}

// permissionFor builds session/request_permission for one tool call. Option IDs differ from their
// kinds so a client that answers with the kind fails the test.
func permissionFor(callID, id, title, kind string, options ...string) peerAsk {
	opts := []map[string]string{}
	for _, o := range options {
		opts = append(opts, map[string]string{"optionId": "opt-" + o, "name": o, "kind": o})
	}
	call := map[string]any{"toolCallId": callID}
	if title != "" {
		call["title"] = title
	}
	if kind != "" {
		call["kind"] = kind
	}
	params, _ := json.Marshal(map[string]any{"sessionId": "s1", "toolCall": call, "options": opts})
	return peerAsk{ID: json.RawMessage(id), Method: "session/request_permission", Params: params}
}

// toolUpdate builds a session/update notification of the given type.
func toolUpdate(updType string, fields map[string]any) peerAsk {
	update := map[string]any{"sessionUpdate": updType}
	for k, v := range fields {
		update[k] = v
	}
	params, _ := json.Marshal(map[string]any{"sessionId": "s1", "update": update})
	return peerAsk{Method: "session/update", Params: params}
}

// steps renders the published tool chunks as "kind status name".
func steps(chunks []StreamChunk) []string {
	var out []string
	for _, ch := range chunks {
		if ch.Kind == "tool" || ch.Kind == "tool_start" {
			out = append(out, ch.Kind+" "+ch.Status+" "+ch.ToolName)
		}
	}
	return out
}

var bothOnce = []string{"allow_once", "reject_once"}

// peerEnv returns the variables that script the fake peer and the log it writes.
func peerEnv(t *testing.T, asks ...peerAsk) (script, logPath string) {
	t.Helper()
	raw, err := json.Marshal(asks)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw), filepath.Join(t.TempDir(), "peer.log")
}

// peerReplies returns the client's responses to the peer's requests, in order of arrival.
func peerReplies(t *testing.T, logPath string) []peerFrame {
	t.Helper()
	raw, err := os.ReadFile(logPath)
	if err != nil {
		t.Fatal(err)
	}
	var out []peerFrame
	for line := range strings.Lines(string(raw)) {
		var f peerFrame
		if err := json.Unmarshal([]byte(line), &f); err != nil {
			t.Fatalf("client wrote invalid JSON %q: %v", line, err)
		}
		if f.Method == "" {
			out = append(out, f)
		}
	}
	return out
}

// outcomeOf renders a permission reply as "selected <optionId>" or "cancelled".
func outcomeOf(t *testing.T, reply peerFrame) string {
	t.Helper()
	var res struct {
		Outcome struct {
			Outcome  string `json:"outcome"`
			OptionID string `json:"optionId"`
		} `json:"outcome"`
	}
	if reply.Error != nil || json.Unmarshal(reply.Result, &res) != nil {
		t.Fatalf("not a permission result: %s %v", reply.Result, reply.Error)
	}
	return strings.TrimSpace(res.Outcome.Outcome + " " + res.Outcome.OptionID)
}

type peerRun struct {
	out     string
	err     error
	replies []peerFrame
	chunks  []StreamChunk
	calls   []domain.AgentToolCall
}

func runPeer(t *testing.T, mode domain.SandboxMode, asks ...peerAsk) peerRun {
	t.Helper()
	script, logPath := peerEnv(t, asks...)
	var run peerRun
	run.out, run.err = RunACPPrompt(t.Context(), StdioConfig{
		Command: os.Args[0], Args: []string{"-test.run=^TestPermissionPeerProcess$"},
		Env: append(BuildSanitizedEnv(nil), "WEFT_ACP_PEER_ASK="+script, "WEFT_ACP_PEER_LOG="+logPath),
		// Short, so a client that leaves a request unanswered fails fast instead of hanging.
		Timeout: 5 * time.Second, Permission: mode,
		OnToolCall: func(c domain.AgentToolCall) { run.calls = append(run.calls, c) },
	}, "go", func(ch StreamChunk) { run.chunks = append(run.chunks, ch) })
	run.replies = peerReplies(t, logPath)
	return run
}

// finished fails unless the turn ran to the end and every request got one reply with its own ID.
func (r peerRun) finished(t *testing.T, wantIDs ...string) {
	t.Helper()
	if r.err != nil || r.out != peerFinalText {
		t.Fatalf("turn = (%q, %v), want %q", r.out, r.err, peerFinalText)
	}
	ids := []string{}
	for _, reply := range r.replies {
		ids = append(ids, string(reply.ID))
	}
	if !slices.Equal(ids, wantIDs) {
		t.Fatalf("reply IDs = %v, want %v", ids, wantIDs)
	}
}

func TestPeerRequestIDs(t *testing.T) {
	// initialize, session/new and session/prompt use IDs 1, 2 and 3.
	for name, tc := range map[string]struct{ sent, echoed string }{
		"same ID as the pending prompt": {`"$prompt"`, `3`},
		"an ID of its own":              {`900`, `900`},
		"a string ID":                   {`"req-1"`, `"req-1"`},
		"a string that looks numeric":   {`"3"`, `"3"`},
	} {
		t.Run(name, func(t *testing.T) {
			run := runPeer(t, domain.SandboxWorkspaceWrite, permissionAsk(tc.sent, "edit", bothOnce...))
			run.finished(t, tc.echoed)
			if got := outcomeOf(t, run.replies[0]); got != "selected opt-allow_once" {
				t.Fatalf("outcome = %q", got)
			}
		})
	}
}

func TestPeerUnknownRequestAndNotification(t *testing.T) {
	run := runPeer(t, domain.SandboxWorkspaceWrite,
		peerAsk{Method: "session/unheard_of", Params: json.RawMessage(`{}`)},
		peerAsk{ID: json.RawMessage(`7`), Method: "fs/read_text_file", Params: json.RawMessage(`{"path":"notes.md"}`)},
	)
	// Only the request is answered; the notification gets nothing back.
	run.finished(t, `7`)
	if e := run.replies[0].Error; e == nil || e.Code != -32601 || run.replies[0].Result != nil {
		t.Fatalf("reply = %+v, want error -32601", run.replies[0])
	}
	if len(run.calls) != 0 {
		t.Fatalf("an unknown request is not a permission decision: %+v", run.calls)
	}
}

// Some peers put "id":null on a notification. It stays a notification: read, not answered.
func TestPeerNotificationWithNullID(t *testing.T) {
	run := runPeer(t, domain.SandboxReadOnly, peerAsk{
		ID: json.RawMessage(`null`), Method: "session/update",
		Params: json.RawMessage(`{"sessionId":"s1","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"early and "}}}`),
	})
	if run.err != nil || run.out != "early and "+peerFinalText || len(run.replies) != 0 {
		t.Fatalf("turn = (%q, %v), replies %+v", run.out, run.err, run.replies)
	}
}

func TestPeerPermissionFollowsTheSetting(t *testing.T) {
	ro, review, ws := domain.SandboxReadOnly, domain.SandboxConfirmAll, domain.SandboxWorkspaceWrite
	always := []string{"allow_always", "allow_once", "reject_always", "reject_once"}
	for _, tc := range []struct {
		name    string
		mode    domain.SandboxMode
		kind    string
		options []string
		outcome string
		status  string
	}{
		{"read-only rejects an edit", ro, "edit", bothOnce, "selected opt-reject_once", "denied"},
		{"confirm_all rejects an edit", review, "edit", bothOnce, "selected opt-reject_once", "denied"},
		{"workspace_write allows an edit", ws, "edit", bothOnce, "selected opt-allow_once", "ok"},
		{"an unset mode is read-only", "", "edit", bothOnce, "selected opt-reject_once", "denied"},
		{"an unknown mode is read-only", "danger", "edit", bothOnce, "selected opt-reject_once", "denied"},
		{"delete changes something", ro, "delete", bothOnce, "selected opt-reject_once", "denied"},
		{"move changes something", ro, "move", bothOnce, "selected opt-reject_once", "denied"},
		{"execute changes something", ro, "execute", bothOnce, "selected opt-reject_once", "denied"},
		{"switch_mode changes something", ro, "switch_mode", bothOnce, "selected opt-reject_once", "denied"},
		{"other changes something", ro, "other", bothOnce, "selected opt-reject_once", "denied"},
		{"a missing kind changes something", ro, "", bothOnce, "selected opt-reject_once", "denied"},
		{"an unlisted kind changes something", ro, "teleport", bothOnce, "selected opt-reject_once", "denied"},
		{"read is allowed read-only", ro, "read", bothOnce, "selected opt-allow_once", "ok"},
		{"search is allowed read-only", ro, "search", bothOnce, "selected opt-allow_once", "ok"},
		{"think is allowed read-only", review, "think", bothOnce, "selected opt-allow_once", "ok"},
		{"fetch is allowed read-only", review, "fetch", bothOnce, "selected opt-allow_once", "ok"},
		{"allow_always is passed over", ws, "edit", always, "selected opt-allow_once", "ok"},
		{"only a permanent grant is offered", ws, "edit", []string{"allow_always", "reject_once"}, "selected opt-reject_once", "denied"},
		{"a read with only a permanent grant", ro, "read", []string{"allow_always", "reject_once"}, "selected opt-reject_once", "denied"},
		{"reject_once before reject_always", ro, "edit", always, "selected opt-reject_once", "denied"},
		{"reject_always without reject_once", ro, "edit", []string{"allow_once", "reject_always"}, "selected opt-reject_always", "denied"},
		{"no way to reject", ro, "edit", []string{"allow_once", "allow_always"}, "cancelled", "denied"},
		{"nothing to pick", ws, "edit", []string{"allow_always"}, "cancelled", "denied"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			run := runPeer(t, tc.mode, permissionAsk(`11`, tc.kind, tc.options...))
			run.finished(t, `11`)
			if got := outcomeOf(t, run.replies[0]); got != tc.outcome {
				t.Fatalf("outcome = %q, want %q", got, tc.outcome)
			}
			// A refusal ends the call at once. An allowed one runs until the turn ends.
			want := []string{"tool_start running Change notes.md", "tool ok Change notes.md"}
			if tc.status == "denied" {
				want = []string{"tool denied Change notes.md"}
			}
			if got := steps(run.chunks); !slices.Equal(got, want) {
				t.Fatalf("steps = %q, want %q", got, want)
			}
			if len(run.calls) != 1 || run.calls[0].Tool != "Change notes.md" || run.calls[0].Status != tc.status || run.calls[0].ArgsSummary != tc.kind {
				t.Fatalf("decisions = %+v, want status %q", run.calls, tc.status)
			}
		})
	}
}

// The peer chooses the title, and a stored run may not contain host paths or credentials.
func TestPeerPermissionTitleIsSanitised(t *testing.T) {
	ask := permissionAsk(`5`, "edit", bothOnce...)
	ask.Params = json.RawMessage(strings.Replace(string(ask.Params), "Change notes.md", `Edit /Users/alice/notes.md\u0007 now`, 1))
	run := runPeer(t, domain.SandboxReadOnly, ask)
	run.finished(t, `5`)
	if len(run.calls) != 1 {
		t.Fatalf("decisions = %+v", run.calls)
	}
	if err := domain.ValidatePublicData(run.calls[0]); err != nil || strings.Contains(run.calls[0].Tool, "alice") || strings.ContainsRune(run.calls[0].Tool, 7) {
		t.Fatalf("title %q (%v)", run.calls[0].Tool, err)
	}
}

// Requests keep being answered when several arrive in one turn.
func TestPeerSeveralRequestsInOneTurn(t *testing.T) {
	run := runPeer(t, domain.SandboxReadOnly,
		permissionAsk(`20`, "read", bothOnce...),
		permissionAsk(`21`, "execute", bothOnce...),
		permissionAsk(`"c"`, "search", bothOnce...),
	)
	run.finished(t, `20`, `21`, `"c"`)
	var got []string
	for _, c := range run.calls {
		got = append(got, c.Status)
	}
	if !slices.Equal(got, []string{"ok", "denied", "ok"}) {
		t.Fatalf("statuses = %v", got)
	}
}

// A cancelled turn must not be held open by a peer that is waiting for nothing from the client.
func TestPeerTurnEndsWhenTheContextDoes(t *testing.T) {
	script, logPath := peerEnv(t, permissionAsk(`1`, "edit", bothOnce...))
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan error, 1)
	go func() {
		_, err := RunACPPrompt(ctx, StdioConfig{
			Command: os.Args[0], Args: []string{"-test.run=^TestPermissionPeerProcess$"},
			Env:     append(BuildSanitizedEnv(nil), "WEFT_ACP_PEER_ASK="+script, "WEFT_ACP_PEER_LOG="+logPath),
			Timeout: 20 * time.Second,
		}, "go", func(ch StreamChunk) {
			if ch.Kind == "tool" || ch.Kind == "tool_start" {
				cancel()
			}
		})
		done <- err
	}()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		t.Fatal("turn did not end after its context was cancelled")
	}
}

// The announcement, the permission request and the updates of one call make one step with at most
// one outcome.
func TestPeerOneStepPerToolCall(t *testing.T) {
	announce := func(id, title, kind string) peerAsk {
		return toolUpdate("tool_call", map[string]any{"toolCallId": id, "title": title, "kind": kind, "status": "pending"})
	}
	update := func(id, status string) peerAsk {
		return toolUpdate("tool_call_update", map[string]any{"toolCallId": id, "status": status})
	}
	ask := func(callID, rpcID, title, kind string) peerAsk {
		return permissionFor(callID, rpcID, title, kind, bothOnce...)
	}
	for _, tc := range []struct {
		name  string
		mode  domain.SandboxMode
		asks  []peerAsk
		steps []string
		calls []string // "tool status"
	}{
		{"announce, ask, refused, reported failed", domain.SandboxReadOnly,
			[]peerAsk{announce("c1", "Edit notes.md", "edit"), ask("c1", `50`, "", "edit"), update("c1", "failed")},
			[]string{"tool_start running Edit notes.md", "tool denied Edit notes.md"},
			[]string{"Edit notes.md denied"}},
		{"refused stays refused", domain.SandboxConfirmAll,
			[]peerAsk{announce("c1", "Run tests", "execute"), ask("c1", `50`, "", "execute"), update("c1", "in_progress"), update("c1", "completed"),
				ask("c1", `51`, "Run tests again", "execute")},
			[]string{"tool_start running Run tests", "tool denied Run tests"},
			[]string{"Run tests denied"}},
		{"announce, ask, allowed, completed", domain.SandboxWorkspaceWrite,
			[]peerAsk{announce("c1", "Edit notes.md", "edit"), ask("c1", `50`, "", "edit"), update("c1", "completed")},
			[]string{"tool_start running Edit notes.md", "tool_start running Edit notes.md", "tool ok Edit notes.md"},
			[]string{"Edit notes.md ok"}},
		{"progress keeps the title", domain.SandboxReadOnly,
			[]peerAsk{
				toolUpdate("tool_call", map[string]any{"toolCallId": "c1", "title": "Search notes", "kind": "search"}),
				toolUpdate("tool_call_update", map[string]any{"toolCallId": "c1", "content": []any{map[string]any{"type": "content", "content": map[string]any{"type": "text", "text": "3 matches"}}}}),
				update("c1", "completed"),
			},
			[]string{"tool_start running Search notes", "tool_start running Search notes", "tool ok Search notes"},
			[]string{"Search notes ok"}},
		{"a failed call", domain.SandboxReadOnly,
			[]peerAsk{announce("c1", "Read notes.md", "read"), update("c1", "failed")},
			[]string{"tool_start running Read notes.md", "tool error Read notes.md"},
			[]string{"Read notes.md error"}},
		{"reported only once it was done", domain.SandboxReadOnly,
			[]peerAsk{toolUpdate("tool_call", map[string]any{"toolCallId": "c1", "title": "Think", "status": "completed"})},
			[]string{"tool ok Think"},
			[]string{"Think ok"}},
		{"never finished by the agent", domain.SandboxReadOnly,
			[]peerAsk{announce("c1", "Fetch docs", "fetch"), announce("c2", "Read notes.md", "read"), update("c2", "completed")},
			[]string{"tool_start running Fetch docs", "tool_start running Read notes.md", "tool ok Read notes.md", "tool ok Fetch docs"},
			[]string{"Fetch docs ok", "Read notes.md ok"}},
		{"calls without an ID are not merged", domain.SandboxReadOnly,
			[]peerAsk{
				toolUpdate("tool_call", map[string]any{"title": "First"}),
				toolUpdate("tool_call", map[string]any{"title": "Second"}),
			},
			[]string{"tool_start running First", "tool_start running Second", "tool ok First", "tool ok Second"},
			[]string{"First ok", "Second ok"}},
		{"the turn fails", domain.SandboxReadOnly,
			[]peerAsk{announce("c1", "Fetch docs", "fetch"), {Method: "$fail"}},
			[]string{"tool_start running Fetch docs", "tool error Fetch docs"},
			[]string{"Fetch docs error"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			run := runPeer(t, tc.mode, tc.asks...)
			fails := tc.asks[len(tc.asks)-1].Method == "$fail"
			if fails != (run.err != nil) || !fails && run.out != peerFinalText {
				t.Fatalf("turn = (%q, %v)", run.out, run.err)
			}
			if got := steps(run.chunks); !slices.Equal(got, tc.steps) {
				t.Fatalf("steps = %q\nwant    %q", got, tc.steps)
			}
			var calls []string
			for _, c := range run.calls {
				calls = append(calls, c.Tool+" "+c.Status)
			}
			if !slices.Equal(calls, tc.calls) {
				t.Fatalf("calls = %q, want %q", calls, tc.calls)
			}
			// Every request was still answered, the ones for a closed call too.
			asked := 0
			for _, a := range tc.asks {
				if a.ID != nil {
					asked++
				}
			}
			if len(run.replies) != asked {
				t.Fatalf("%d replies to %d requests", len(run.replies), asked)
			}
		})
	}
}

// Only the agent's message is reply text.
func TestPeerThoughtsAreNotReplyText(t *testing.T) {
	text := func(s string) map[string]any { return map[string]any{"type": "text", "text": s} }
	run := runPeer(t, domain.SandboxReadOnly,
		toolUpdate("agent_thought_chunk", map[string]any{"content": text("thinking out loud")}),
		toolUpdate("user_message_chunk", map[string]any{"content": text("the prompt again")}),
		toolUpdate("plan", map[string]any{"entries": []any{map[string]any{"content": "step one"}}}),
		toolUpdate("current_mode_update", map[string]any{"content": text("mode")}),
	)
	run.finished(t)
}

func TestParseSessionUpdate(t *testing.T) {
	parse := func(update string) (StreamChunk, bool) {
		return ParseSessionUpdate(json.RawMessage(`{"sessionId":"s1","update":` + update + `}`))
	}
	for _, tc := range []struct{ update, kind, id, status, name, content string }{
		{`{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"hi"}}`, "text", "", "", "", "hi"},
		{`{"sessionUpdate":"tool_call","toolCallId":"c1","title":"Edit","kind":"edit"}`, "tool_start", "c1", "running", "Edit", ""},
		{`{"sessionUpdate":"tool_call","toolCallId":"c1","title":"Edit","status":"pending"}`, "tool_start", "c1", "running", "Edit", ""},
		{`{"sessionUpdate":"tool_call_update","toolCallId":"c1","status":"in_progress"}`, "tool_start", "c1", "running", "", ""},
		{`{"sessionUpdate":"tool_call_update","toolCallId":"c1"}`, "tool_start", "c1", "", "", ""},
		{`{"sessionUpdate":"tool_call_update","toolCallId":"c1","status":"completed","content":[{"type":"content","content":{"type":"text","text":"done"}}]}`, "tool", "c1", "ok", "", "done"},
		{`{"sessionUpdate":"tool_call_update","toolCallId":"c1","status":"failed"}`, "tool", "c1", "error", "", ""},
		{`{"content":{"type":"text","text":"untyped"}}`, "text", "", "", "", "untyped"},
		{`{"text":"plain"}`, "text", "", "", "", "plain"},
	} {
		ch, ok := parse(tc.update)
		if !ok || ch.Kind != tc.kind || ch.StepID != tc.id || ch.Status != tc.status || ch.ToolName != tc.name || ch.Content != tc.content {
			t.Errorf("%s = (%+v, %v)", tc.update, ch, ok)
		}
	}
	for _, update := range []string{
		`{"sessionUpdate":"agent_thought_chunk","content":{"type":"text","text":"hm"}}`,
		`{"sessionUpdate":"user_message_chunk","content":{"type":"text","text":"hm"}}`,
		`{"sessionUpdate":"agent_message_chunk","content":{"type":"image","data":"x"}}`,
		`{"sessionUpdate":"plan","entries":[]}`,
		`{"sessionUpdate":"tool_call_update"}`,
	} {
		if ch, ok := parse(update); ok {
			t.Errorf("%s was not ignored: %+v", update, ch)
		}
	}
	if ch, ok := ParseSessionUpdate(json.RawMessage(`{"kind":"text","delta":"compact"}`)); !ok || ch.Content != "compact" {
		t.Errorf("compact shape = (%+v, %v)", ch, ok)
	}
}
