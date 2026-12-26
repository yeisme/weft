package acp

import (
	"encoding/json"
	"path"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

// claude and codex say in their JSON lines which tools they use. headlessTools turns that into the steps of
// the turn: tool_start when a call begins and tool when it has an outcome.
type headlessTools struct {
	open map[string]headlessCall
}

type headlessCall struct {
	name, args string
	began      time.Time
}

func (t *headlessTools) start(id, name, args string) StreamChunk {
	if t.open == nil {
		t.open = map[string]headlessCall{}
	}
	call := headlessCall{name: name, args: brief(args, 120), began: time.Now()}
	if id != "" {
		t.open[id] = call
	}
	return StreamChunk{Kind: "tool_start", StepID: id, ToolName: name, StepLabel: name, ArgsSummary: call.args, Status: toolStatusRunning}
}

// end closes a call. A call that never began is reported whole, when the line says what it was.
func (t *headlessTools) end(id, name, args, status, result string) (StreamChunk, bool) {
	call, seen := t.open[id]
	if !seen {
		if name == "" {
			return StreamChunk{}, false
		}
		call = headlessCall{name: name, args: brief(args, 120)}
	}
	delete(t.open, id)
	ch := StreamChunk{Kind: "tool", StepID: id, ToolName: call.name, StepLabel: call.name, ArgsSummary: call.args, Status: status, ResultPreview: brief(result, 240)}
	ch.Content = ch.ResultPreview
	if !call.began.IsZero() {
		ch.DurationMS = time.Since(call.began).Milliseconds()
	}
	return ch, true
}

// headlessLineTools are the parts of a JSON line that are about tools.
type headlessLineTools struct {
	Type    string `json:"type"`
	Message struct {
		Content json.RawMessage `json:"content"`
	} `json:"message"` // claude
	Item *struct {
		ID        string          `json:"id"`
		Type      string          `json:"type"`
		Command   string          `json:"command"`
		Query     string          `json:"query"`
		Server    string          `json:"server"`
		Tool      string          `json:"tool"`
		Arguments json.RawMessage `json:"arguments"`
		Changes   []struct {
			Path string `json:"path"`
		} `json:"changes"`
		Output   any    `json:"aggregated_output"`
		Result   any    `json:"result"`
		Error    any    `json:"error"`
		Status   string `json:"status"`
		ExitCode *int   `json:"exit_code"`
	} `json:"item"` // codex
}

func (t *headlessTools) chunks(line string) []StreamChunk {
	var l headlessLineTools
	if json.Unmarshal([]byte(strings.TrimSpace(line)), &l) != nil {
		return nil
	}
	switch l.Type {
	case "assistant", "user":
		return t.claude(l)
	case "item.started", "item.completed":
		return t.codex(l)
	}
	return nil
}

// claude announces a call in an assistant message and answers it in the user message that follows.
func (t *headlessTools) claude(l headlessLineTools) []StreamChunk {
	var blocks []struct {
		Type      string          `json:"type"`
		ID        string          `json:"id"`
		Name      string          `json:"name"`
		Input     json.RawMessage `json:"input"`
		ToolUseID string          `json:"tool_use_id"`
		Content   any             `json:"content"`
		IsError   bool            `json:"is_error"`
	}
	if json.Unmarshal(l.Message.Content, &blocks) != nil {
		return nil // plain text
	}
	var out []StreamChunk
	for _, b := range blocks {
		switch {
		case l.Type == "assistant" && b.Type == "tool_use":
			out = append(out, t.start(b.ID, b.Name, toolArgument(b.Input)))
		case l.Type == "user" && b.Type == "tool_result":
			status := "ok"
			if b.IsError {
				status = "error"
			}
			if ch, ok := t.end(b.ToolUseID, "", "", status, extractAnyText(b.Content)); ok {
				out = append(out, ch)
			}
		}
	}
	return out
}

// codex reports each call as an item of its own that starts and completes.
func (t *headlessTools) codex(l headlessLineTools) []StreamChunk {
	item := l.Item
	if item == nil {
		return nil
	}
	name, args := item.Type, ""
	switch item.Type {
	case "command_execution":
		args = item.Command
	case "web_search":
		args = item.Query
	case "mcp_tool_call":
		if item.Tool != "" {
			name = strings.TrimPrefix(item.Server+"/"+item.Tool, "/")
		}
		args = toolArgument(item.Arguments)
	case "file_change":
		var files []string
		for _, c := range item.Changes {
			files = append(files, fileName(c.Path))
		}
		args = strings.Join(files, ", ")
	default:
		return nil // messages and reasoning are not tools
	}
	if l.Type == "item.started" {
		return []StreamChunk{t.start(item.ID, name, args)}
	}
	status := "ok"
	switch {
	case item.Status == "declined":
		status = toolStatusDenied
	case item.Status == "failed" || item.ExitCode != nil && *item.ExitCode != 0:
		status = "error"
	}
	result := firstNonEmpty(extractAnyText(item.Output), resultText(item.Result), resultText(item.Error))
	ch, ok := t.end(item.ID, name, args, status, result)
	if !ok {
		return nil
	}
	return []StreamChunk{ch}
}

func resultText(v any) string {
	if m, ok := v.(map[string]any); ok {
		return firstNonEmpty(extractAnyText(m["content"]), extractAnyText(m["message"]), extractAnyText(m))
	}
	return extractAnyText(v)
}

// toolArgument picks what says most about a call out of its arguments.
func toolArgument(raw json.RawMessage) string {
	var args map[string]any
	if json.Unmarshal(raw, &args) != nil {
		return ""
	}
	for _, key := range []string{"command", "query", "pattern", "url", "description"} {
		if v, _ := args[key].(string); v != "" {
			return v
		}
	}
	for _, key := range []string{"file_path", "path", "notebook_path"} {
		if v, _ := args[key].(string); v != "" {
			return fileName(v)
		}
	}
	return summarizeToolArgs(raw)
}

// fileName is the last part of a path; where the file is on this computer is nobody's business.
func fileName(p string) string {
	if p == "" {
		return ""
	}
	return path.Base(strings.ReplaceAll(p, "\\", "/"))
}

// brief makes one short line of a text, without paths or secrets.
func brief(s string, max int) string {
	return truncateRunes(domain.RedactSensitiveText(strings.Join(strings.Fields(s), " ")), max)
}
