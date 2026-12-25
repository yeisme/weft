package acp

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

// HeadlessConfig configures a bounded headless CLI invocation.
type HeadlessConfig struct {
	Command string
	Args    []string
	Workdir string
	Env     []string
	Timeout time.Duration
	// Permission is the agent's sandbox_mode; it decides the flags of the CLIs Weft knows.
	Permission domain.SandboxMode
	// OwnDir says Workdir is the folder Weft made for this agent, not one the creator chose.
	OwnDir bool
}

// RunHeadlessCLI invokes a headless CLI agent (`claude`, `codex`, `agy`, or custom command),
// normalizes streaming JSON or plain-text stdout lines into StreamChunk, and guarantees
// process-group termination on timeout or cancellation.
func RunHeadlessCLI(ctx context.Context, cfg HeadlessConfig, prompt string, onChunk func(StreamChunk)) (string, error) {
	if strings.TrimSpace(cfg.Command) == "" {
		return "", errors.New("headless command is required")
	}
	timeout := cfg.Timeout
	if timeout <= 0 {
		timeout = 120 * time.Second
	}
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	args, passViaStdin := buildHeadlessArgs(cfg.Command, permissionArgs(cfg.Command, cfg.Args, cfg.Permission, cfg.OwnDir), prompt)
	cmd := exec.Command(cfg.Command, args...)
	if cfg.Workdir != "" {
		cmd.Dir = cfg.Workdir
	}
	if len(cfg.Env) > 0 {
		cmd.Env = cfg.Env
	}
	configureProcGroup(cmd)

	if passViaStdin {
		cmd.Stdin = strings.NewReader(prompt)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return "", fmt.Errorf("headless stdout pipe: %w", err)
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return "", fmt.Errorf("headless stderr pipe: %w", err)
	}
	if err := cmd.Start(); err != nil {
		return "", fmt.Errorf("start headless cli: %w", err)
	}

	done := make(chan struct{})
	go func() {
		select {
		case <-runCtx.Done():
			killProcessGroup(cmd)
		case <-done:
		}
	}()

	var errBuf strings.Builder
	stderrDone := make(chan struct{})
	go func() {
		defer close(stderrDone)
		raw, _ := io.ReadAll(io.LimitReader(stderr, 16*1024))
		errBuf.Write(raw)
	}()

	var collected strings.Builder
	answered := false // text of the answer itself has arrived
	sc := bufio.NewScanner(stdout)
	sc.Buffer(make([]byte, 64*1024), 2*1024*1024)
	for sc.Scan() {
		line := sc.Text()
		if usage, ok := cliUsage([]byte(line)); ok {
			if onChunk != nil {
				onChunk(StreamChunk{Kind: "status", Metadata: map[string]any{"usage": usage}})
			}
		}
		for _, toolChunk := range headlessToolChunks(line) {
			if onChunk != nil {
				onChunk(toolChunk)
			}
		}
		chunk, ok := ParseHeadlessLine(line)
		if !ok {
			continue
		}
		if chunk.Kind == "text" {
			// The stream and the saved reply get the same text, breaks included.
			switch chunk.line {
			case lineResult:
				if answered { // claude repeats its last message here
					continue
				}
				chunk.Content = paragraph(collected.String(), chunk.Content)
				answered = true
			case lineMessage:
				chunk.Content = paragraph(collected.String(), chunk.Content)
				answered = true
			case lineDelta:
				answered = true
			}
			if collected.Len() > 0 && !strings.HasSuffix(collected.String(), "\n") && !strings.HasPrefix(chunk.Content, "\n") && !strings.HasPrefix(chunk.Content, " ") {
				// Preserve clean line breaks for line-oriented streams while keeping token deltas tight.
				if chunk.Metadata != nil && chunk.Metadata["line_mode"] == true {
					collected.WriteString("\n")
				}
			}
			collected.WriteString(chunk.Content)
		}
		if onChunk != nil {
			onChunk(chunk)
		}
	}
	scanErr := sc.Err()
	waitErr := cmd.Wait()
	close(done)
	<-stderrDone

	if runCtx.Err() != nil {
		return strings.TrimSpace(collected.String()), runCtx.Err()
	}
	if scanErr != nil {
		return strings.TrimSpace(collected.String()), scanErr
	}
	if waitErr != nil {
		msg := strings.TrimSpace(errBuf.String())
		if msg == "" {
			msg = waitErr.Error()
		}
		return strings.TrimSpace(collected.String()), fmt.Errorf("headless cli exited with error: %s", msg)
	}
	return strings.TrimSpace(collected.String()), nil
}

func headlessToolChunks(line string) []StreamChunk {
	var obj map[string]any
	if json.Unmarshal([]byte(strings.TrimSpace(line)), &obj) != nil {
		return nil
	}
	typ, _ := obj["type"].(string)
	var out []StreamChunk
	add := func(kind, name, args, result string) {
		out = append(out, StreamChunk{Kind: kind, ToolName: name, ArgsSummary: domain.RedactSensitiveText(truncateRunes(args, 240)), ResultPreview: domain.RedactSensitiveText(truncateRunes(result, 360)), Content: domain.RedactSensitiveText(truncateRunes(result, 360)), Status: "ok"})
	}
	if typ == "assistant" {
		if msg, ok := obj["message"].(map[string]any); ok {
			if blocks, ok := msg["content"].([]any); ok {
				for _, raw := range blocks {
					if block, ok := raw.(map[string]any); ok && block["type"] == "tool_use" {
						name, _ := block["name"].(string)
						args, _ := json.Marshal(block["input"])
						add("tool_start", name, string(args), "")
					}
				}
			}
		}
	}
	if typ == "item.started" || typ == "item.completed" || typ == "item.updated" {
		if item, ok := obj["item"].(map[string]any); ok {
			kind, _ := item["type"].(string)
			switch kind {
			case "command_execution", "web_search", "mcp_tool_call", "file_change":
				name := kind
				if n, _ := item["name"].(string); n != "" {
					name = n
				}
				args, _ := json.Marshal(item["command"])
				result := extractAnyText(item["aggregated_output"])
				if result == "" {
					result = extractAnyText(item["output"])
				}
				if typ == "item.completed" || typ == "item.updated" {
					add("tool", name, string(args), result)
				} else {
					add("tool_start", name, string(args), "")
				}
			}
		}
	}
	return out
}

// paragraph starts text as a new paragraph after before, with one blank line between them.
func paragraph(before, text string) string {
	if before == "" {
		return text
	}
	text = strings.TrimLeft(text, "\n")
	switch {
	case strings.HasSuffix(before, "\n\n"):
		return text
	case strings.HasSuffix(before, "\n"):
		return "\n" + text
	}
	return "\n\n" + text
}

// claudeVerbose adds --verbose after stream-json output in print mode, which claude refuses to
// run without. Agents registered without it are repaired the same way.
func claudeVerbose(args []string) []string {
	printMode, at := false, 0
	for i, a := range args {
		if a == "--" {
			break
		}
		switch {
		case a == "--verbose":
			return args
		case a == "-p" || a == "--print":
			printMode = true
		case a == "--output-format=stream-json":
			at = i + 1
		case a == "--output-format" && i+1 < len(args) && args[i+1] == "stream-json":
			at = i + 2
		}
	}
	if !printMode || at == 0 {
		return args
	}
	return slices.Insert(slices.Clone(args), at, "--verbose")
}

func buildHeadlessArgs(command string, configuredArgs []string, prompt string) ([]string, bool) {
	base := strings.ToLower(strings.TrimSuffix(filepath.Base(command), filepath.Ext(command)))
	if base == "claude" {
		configuredArgs = claudeVerbose(configuredArgs)
	}
	args := make([]string, 0, len(configuredArgs)+4)
	hasPlaceholder := false
	for _, a := range configuredArgs {
		if a == "{{prompt}}" {
			args = append(args, prompt)
			hasPlaceholder = true
		} else {
			args = append(args, a)
		}
	}
	if hasPlaceholder {
		return args, false
	}
	if len(args) > 0 {
		// Check whether configured args already include a prompt flag; otherwise pass via stdin or trailing arg.
		switch base {
		case "claude", "codex", "agy":
			args = append(args, prompt)
			return args, false
		default:
			return args, true
		}
	}
	switch base {
	case "claude":
		return []string{"-p", "--output-format", "stream-json", "--verbose", prompt}, false
	case "codex":
		return []string{"exec", "--json", prompt}, false
	case "agy":
		return []string{"--prompt", prompt}, false
	default:
		return nil, true
	}
}

// ParseHeadlessLine normalizes one stdout line from claude stream-json, codex --json,
// agy JSON/text, or generic line-stream CLIs into a StreamChunk.
func ParseHeadlessLine(line string) (StreamChunk, bool) {
	trimmed := strings.TrimSpace(line)
	if trimmed == "" {
		return StreamChunk{}, false
	}
	if strings.HasPrefix(trimmed, "{") && strings.HasSuffix(trimmed, "}") {
		var obj map[string]any
		if err := json.Unmarshal([]byte(trimmed), &obj); err == nil {
			return parseHeadlessJSON(obj)
		}
	}
	return StreamChunk{
		Kind:     "text",
		Content:  line,
		Metadata: map[string]any{"line_mode": true},
	}, true
}

// headlessLine says how the text of one stdout line joins the reply.
type headlessLine int

const (
	lineOther   headlessLine = iota
	lineDelta                // part of a message, joined tight
	lineMessage              // a whole message, a paragraph of its own
	lineResult               // claude's closing line, which repeats its last message
)

func parseHeadlessJSON(obj map[string]any) (StreamChunk, bool) {
	typ, _ := obj["type"].(string)
	switch typ {
	case "content_block_delta":
		if delta, ok := obj["delta"].(map[string]any); ok {
			if txt, _ := delta["text"].(string); txt != "" {
				return StreamChunk{Kind: "text", Content: txt, line: lineDelta}, true
			}
		}
	case "assistant":
		if msg, ok := obj["message"].(map[string]any); ok {
			if txt := extractAnyText(msg["content"]); txt != "" {
				return StreamChunk{Kind: "text", Content: txt, line: lineMessage}, true
			}
		}
	case "result":
		if txt, _ := obj["result"].(string); txt != "" {
			return StreamChunk{Kind: "text", Content: txt, line: lineResult}, true
		}
	case "system":
		if _, ok := obj["subtype"]; ok { // claude's own events; a hook's output is not the answer
			return StreamChunk{}, false
		}
	case "item.completed", "item.updated", "agent_message":
		if item, ok := obj["item"].(map[string]any); ok {
			line := lineOther
			// codex names the kind of each item. Only its messages are the reply, not its reasoning
			// or errors, and each arrives whole once it is completed.
			if kind, _ := item["type"].(string); kind != "" {
				if kind != "agent_message" || typ == "item.updated" {
					return StreamChunk{}, false
				}
				line = lineMessage
			}
			if txt := extractAnyText(item["text"]); txt != "" {
				return StreamChunk{Kind: "text", Content: txt, line: line}, true
			}
			if txt := extractAnyText(item["content"]); txt != "" {
				return StreamChunk{Kind: "text", Content: txt, line: line}, true
			}
		}
	case "tool_use", "tool_call":
		name, _ := obj["name"].(string)
		if name == "" {
			name, _ = obj["tool"].(string)
		}
		return StreamChunk{Kind: "tool", ToolName: name, Content: name}, true
	case "status":
		if msg, _ := obj["message"].(string); msg != "" {
			return StreamChunk{Kind: "status", Content: msg}, true
		}
	}
	// Generic JSON fallback keys
	for _, k := range []string{"delta", "text", "content", "output"} {
		if txt := extractAnyText(obj[k]); txt != "" {
			return StreamChunk{Kind: "text", Content: txt}, true
		}
	}
	return StreamChunk{}, false
}
