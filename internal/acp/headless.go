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
	"strings"
	"time"
)

// HeadlessConfig configures a bounded headless CLI invocation.
type HeadlessConfig struct {
	Command string
	Args    []string
	Workdir string
	Env     []string
	Timeout time.Duration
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

	args, passViaStdin := buildHeadlessArgs(cfg.Command, cfg.Args, prompt)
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
	sc := bufio.NewScanner(stdout)
	sc.Buffer(make([]byte, 64*1024), 2*1024*1024)
	for sc.Scan() {
		line := sc.Text()
		chunk, ok := ParseHeadlessLine(line)
		if !ok {
			continue
		}
		if chunk.Kind == "text" {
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

func buildHeadlessArgs(command string, configuredArgs []string, prompt string) ([]string, bool) {
	base := strings.ToLower(strings.TrimSuffix(filepath.Base(command), filepath.Ext(command)))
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
		return []string{"-p", "--output-format", "stream-json", prompt}, false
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

func parseHeadlessJSON(obj map[string]any) (StreamChunk, bool) {
	typ, _ := obj["type"].(string)
	switch typ {
	case "content_block_delta":
		if delta, ok := obj["delta"].(map[string]any); ok {
			if txt, _ := delta["text"].(string); txt != "" {
				return StreamChunk{Kind: "text", Content: txt}, true
			}
		}
	case "assistant":
		if msg, ok := obj["message"].(map[string]any); ok {
			if txt := extractAnyText(msg["content"]); txt != "" {
				return StreamChunk{Kind: "text", Content: txt}, true
			}
		}
	case "result":
		if txt, _ := obj["result"].(string); txt != "" {
			return StreamChunk{Kind: "text", Content: txt}, true
		}
	case "item.completed", "item.updated", "agent_message":
		if item, ok := obj["item"].(map[string]any); ok {
			if txt := extractAnyText(item["text"]); txt != "" {
				return StreamChunk{Kind: "text", Content: txt}, true
			}
			if txt := extractAnyText(item["content"]); txt != "" {
				return StreamChunk{Kind: "text", Content: txt}, true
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
