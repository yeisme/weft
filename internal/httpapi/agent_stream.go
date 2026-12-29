package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// Subscribe before Submit so a fast local tool cannot finish between submission
// and subscription. The handler owns both resources for the entire HTTP stream.
func (s *Server) streamAgentTurn(w http.ResponseWriter, ctx context.Context, id string, req apitypes.AgentPromptRequest) {
	if s.hub == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "event stream unavailable", nil)
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeErrorCode(w, domain.ErrInternal, "streaming unsupported", nil)
		return
	}
	sub, err := s.hub.Subscribe(ctx, 0)
	if err != nil {
		WriteError(w, err)
		return
	}
	defer sub.Cancel()

	req.Async = true
	turn, err := s.acpMgr.Submit(ctx, id, req, nil)
	if err != nil {
		WriteError(w, err)
		return
	}

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(http.StatusOK)
	_, _ = io.WriteString(w, ": connected\n\n")
	flusher.Flush()

	writeSSE := func(eventName string, payload map[string]any) {
		raw, _ := json.Marshal(payload)
		_, _ = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", eventName, raw)
		flusher.Flush()
	}

	ticker := time.NewTicker(s.sseHeartbeat)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			_, _ = io.WriteString(w, ": keepalive\n\n")
			flusher.Flush()
		case ev, open := <-sub.Events:
			if !open {
				return
			}
			payload := turnPayload(ev, id, &turn)
			if payload == nil {
				continue
			}
			// A message removed while it waited never starts, so nothing else would end this stream.
			if turn.Queued && payload["turn_id"] == nil && s.acpMgr.Dropped(ctx, id, turn.TurnID) {
				writeSSE("cancelled", map[string]any{"session_id": id, "turn_id": turn.TurnID, "run_id": turn.RunID, "kind": "cancelled", "status": "cancelled"})
				return
			}

			name, terminal := agentStreamEvent(ev.Type, payload)
			if name != "" {
				writeSSE(name, payload)
			}
			if terminal {
				return
			}
		}
	}
}

// Session is mandatory. A queued turn may not have a run ID yet, and a
// session-wide queue update need not have a turn ID.
func turnPayload(ev domain.Event, id string, turn *acp.TurnReceipt) map[string]any {
	if ev.Type != domain.EventAgentChunk && ev.Type != domain.EventAgentStatus {
		return nil
	}
	var payload map[string]any
	if json.Unmarshal(ev.Data, &payload) != nil || payload == nil {
		return nil
	}
	if sid, _ := payload["session_id"].(string); sid != id {
		return nil
	}
	if tid, _ := payload["turn_id"].(string); tid != "" && turn.TurnID != "" && tid != turn.TurnID {
		return nil
	}
	if rid, _ := payload["run_id"].(string); rid != "" && turn.RunID != "" && rid != turn.RunID {
		return nil
	}
	return payload
}

// Tool results and terminal states have different names on the hub and the
// public SSE wire. Only the per-subscriber decoded payload is changed here.
func agentStreamEvent(event domain.EventType, payload map[string]any) (name string, terminal bool) {
	if event == domain.EventAgentChunk {
		kind, _ := payload["kind"].(string)
		switch kind {
		case "tool_start", "tool":
			if kind == "tool" {
				kind = "tool_result"
				payload["kind"] = kind
			}
			if value, ok := payload["step_status"]; ok {
				payload["status"] = value
			}
		case "done", "error", "cancelled":
			return kind, true
		case "":
			return "text", false
		}
		return kind, false
	}
	status, _ := payload["status"].(string)
	switch status {
	case "completed":
		name = "done"
	case "failed":
		name = "error"
	case "cancelled":
		name = "cancelled"
	default:
		return "", false
	}
	payload["kind"] = name
	return name, true
}
