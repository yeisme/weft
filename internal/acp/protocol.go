// Package acp implements Weft's unified BYOK, ACP (JSON-RPC 2.0 over stdio),
// and Headless CLI agent runtime with sandboxed environment isolation,
// process-group cleanup, per-agent concurrency limits, and SSE streaming.
package acp

import (
	"encoding/json"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

// StreamChunk is the normalized streaming emission across BYOK, ACP stdio, and Headless CLI runners.
type StreamChunk struct {
	Kind          string                         `json:"kind"` // "phase" | "step" | "tool_start" | "tool" | "artifact" | "text" | "proposal" | "status" | "done" | "error" | "cancelled"
	Content       string                         `json:"content"`
	ToolName      string                         `json:"tool_name,omitempty"`
	StepID        string                         `json:"step_id,omitempty"`
	StepLabel     string                         `json:"step_label,omitempty"`
	StepStatus    string                         `json:"step_status,omitempty"`
	Phase         string                         `json:"phase,omitempty"`
	ArgsSummary   string                         `json:"args_summary,omitempty"`
	ResultPreview string                         `json:"result_preview,omitempty"`
	Status        string                         `json:"status,omitempty"`
	DurationMS    int64                          `json:"duration_ms,omitempty"`
	Artifacts     []apitypes.AgentRunArtifactDTO `json:"artifacts,omitempty"`
	Metadata      map[string]any                 `json:"metadata,omitempty"`

	toolCall bool         // an ACP report on a tool call, folded into one step per ID
	line     headlessLine // what a headless CLI line held
}

// RPCRequest is a JSON-RPC 2.0 request or notification frame.
type RPCRequest struct {
	JSONRPC string `json:"jsonrpc"`
	ID      *int64 `json:"id,omitempty"`
	Method  string `json:"method"`
	Params  any    `json:"params,omitempty"`
}

// RPCError represents a JSON-RPC 2.0 error object.
type RPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Data    any    `json:"data,omitempty"`
}

func (e *RPCError) Error() string {
	if e == nil {
		return ""
	}
	return e.Message
}

// RPCFrame parses any message from an ACP peer. With Method and ID it is a request, with Method
// alone a notification, and without Method a response. ID stays raw: a peer may use strings, and a
// reply has to echo exactly what it sent.
type RPCFrame struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *RPCError       `json:"error,omitempty"`
}

// rpcReply answers a peer request.
type rpcReply struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *RPCError       `json:"error,omitempty"`
}

// ParseSessionUpdate normalizes ACP "session/update" notifications into a StreamChunk.
func ParseSessionUpdate(params json.RawMessage) (StreamChunk, bool) {
	if len(params) == 0 {
		return StreamChunk{}, false
	}
	var payload map[string]any
	if err := json.Unmarshal(params, &payload); err != nil {
		return StreamChunk{}, false
	}
	// Standard ACP shape: { sessionId, update: { sessionUpdate, content: { type, text }, title, toolCallId } }
	if upd, ok := payload["update"].(map[string]any); ok {
		switch updType, _ := upd["sessionUpdate"].(string); updType {
		case "agent_message_chunk":
			text := extractAnyText(upd["content"])
			return StreamChunk{Kind: "text", Content: text}, text != ""
		case "tool_call", "tool_call_update":
			return parseToolCall(upd, updType)
		case "": // a peer that names no update type: take the text it sends
			if text := firstNonEmpty(extractAnyText(upd["content"]), extractAnyText(upd["text"])); text != "" {
				return StreamChunk{Kind: "text", Content: text}, true
			}
		default: // thoughts, the echoed prompt, plans and modes are not reply text
			return StreamChunk{}, false
		}
	}
	// Compact shape: { kind, text | delta | content, tool_name }
	for _, k := range []string{"delta", "text", "content"} {
		if text := extractAnyText(payload[k]); text != "" {
			kind, _ := payload["kind"].(string)
			if kind == "" {
				kind = "text"
			}
			toolName, _ := payload["tool_name"].(string)
			return StreamChunk{Kind: kind, Content: text, ToolName: toolName}, true
		}
	}
	return StreamChunk{}, false
}

// parseToolCall reads an ACP tool_call or tool_call_update. An update carries only what changed, so
// without a status it leaves the call as it was; a new call without one is running.
func parseToolCall(upd map[string]any, updType string) (StreamChunk, bool) {
	str := func(key string) string {
		s, _ := upd[key].(string)
		return s
	}
	kind, status := "tool_start", ""
	switch str("status") {
	case "pending", "in_progress":
		status = toolStatusRunning
	case "completed":
		kind, status = "tool", "ok"
	case "failed":
		kind, status = "tool", "error"
	default:
		if updType == "tool_call" {
			status = toolStatusRunning
		}
	}
	id, title := str("toolCallId"), probeText(str("title"), 120)
	output := truncateRunes(domain.RedactSensitiveText(toolOutput(upd["content"])), 360)
	if id == "" && title == "" && output == "" {
		return StreamChunk{}, false
	}
	return StreamChunk{
		Kind: kind, toolCall: true, StepID: id, ToolName: title, StepLabel: title,
		ArgsSummary: probeText(str("kind"), 32), Status: status, Content: output, ResultPreview: output,
	}, true
}

// toolOutput gathers the text of a tool call's content, which ACP wraps as
// {type: "content", content: {type: "text", text}}.
func toolOutput(content any) string {
	items, ok := content.([]any)
	if !ok {
		return extractAnyText(content)
	}
	var b strings.Builder
	for _, item := range items {
		if m, ok := item.(map[string]any); ok {
			if inner, ok := m["content"].(map[string]any); ok {
				item = inner
			}
		}
		b.WriteString(extractAnyText(item))
	}
	return b.String()
}

func extractAnyText(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case map[string]any:
		if t, ok := x["text"].(string); ok {
			return t
		}
		if c, ok := x["content"].(string); ok {
			return c
		}
	case []any:
		var b strings.Builder
		for _, item := range x {
			if s := extractAnyText(item); s != "" {
				b.WriteString(s)
			}
		}
		return b.String()
	}
	return ""
}
