package httpapi

import (
	"encoding/json"
	"testing"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
)

func TestStreamFiltersOtherTurnsBeforeDispatch(t *testing.T) {
	turn := &acp.TurnReceipt{TurnID: "t", RunID: "r"}
	for _, tc := range []struct {
		session, turn, run string
		match              bool
	}{
		{"s", "t", "r", true}, {"s", "", "", true}, {"s", "t", "", true},
		{"other", "t", "r", false}, {"s", "waiting", "r", false}, {"s", "t", "older", false},
	} {
		data, err := json.Marshal(map[string]string{"session_id": tc.session, "turn_id": tc.turn, "run_id": tc.run})
		if err != nil {
			t.Fatal(err)
		}
		ev := domain.Event{Type: domain.EventAgentChunk, Data: data}
		if (turnPayload(ev, "s", turn) != nil) != tc.match {
			t.Errorf("wrong match for %+v", tc)
		}
		ev.Type = domain.EventVaultAsset
		if turnPayload(ev, "s", turn) != nil {
			t.Fatal("unrelated event forwarded")
		}
	}
	for _, bad := range []string{"null", "{", "{}", "[]"} {
		if turnPayload(domain.Event{Type: domain.EventAgentStatus, Data: []byte(bad)}, "s", turn) != nil {
			t.Fatal("an invalid update was forwarded")
		}
	}
}

func TestStreamMapsToolsAndTerminalStatus(t *testing.T) {
	for _, tc := range []struct {
		kind, status, name string
		terminal           bool
	}{
		{"tool_start", "running", "tool_start", false}, {"tool", "completed", "tool_result", false},
		{"", "", "text", false}, {"thinking", "", "thinking", false}, {"error", "", "error", true},
	} {
		v := map[string]any{"kind": tc.kind, "step_status": tc.status}
		name, stop := agentStreamEvent(domain.EventAgentChunk, v)
		if name != tc.name || stop != tc.terminal || tc.status != "" && (v["status"] != tc.status || v["kind"] != name) {
			t.Errorf("chunk %+v became %q terminal=%v %+v", tc, name, stop, v)
		}
	}
	for status, want := range map[string]string{"completed": "done", "cancelled": "cancelled", "failed": "error", "running": ""} {
		v := map[string]any{"status": status}
		name, stop := agentStreamEvent(domain.EventAgentStatus, v)
		if name != want || stop != (want != "") || stop && v["kind"] != name {
			t.Errorf("status %s became %q terminal=%v", status, name, stop)
		}
	}
}
