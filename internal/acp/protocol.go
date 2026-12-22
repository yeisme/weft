// Package acp implements Weft's unified BYOK, ACP (JSON-RPC 2.0 over stdio),
// and Headless CLI agent runtime with sandboxed environment isolation,
// process-group cleanup, per-agent concurrency limits, and SSE streaming.
package acp

import (
	"encoding/json"
	"strings"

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

// RPCFrame parses either a response (has ID) or notification (has Method) from an ACP peer.
type RPCFrame struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      *int64          `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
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
		updType, _ := upd["sessionUpdate"].(string)
		if text := extractAnyText(upd["content"]); text != "" {
			kind := "text"
			if strings.Contains(updType, "tool") {
				kind = "tool"
			}
			toolName, _ := upd["title"].(string)
			return StreamChunk{Kind: kind, Content: text, ToolName: toolName}, true
		}
		if title, _ := upd["title"].(string); title != "" && strings.Contains(updType, "tool") {
			return StreamChunk{Kind: "tool", ToolName: title, Content: title}, true
		}
		if text, _ := upd["text"].(string); text != "" {
			return StreamChunk{Kind: "text", Content: text}, true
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
