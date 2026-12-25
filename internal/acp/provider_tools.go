package acp

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

type chatTurn struct {
	Role    string
	Content string
}

// collectConversationHistory extracts a bounded window of recent user/assistant turns from the
// persisted session so follow-up messages retain real multi-turn context across every provider.
func collectConversationHistory(msgs []domain.AgentMessage) []chatTurn {
	if len(msgs) == 0 {
		return nil
	}
	const (
		maxTurns    = 10
		maxPerTurn  = 1400
		maxTotalLen = 8000
	)
	var filtered []chatTurn
	for _, msg := range msgs {
		role := strings.ToLower(strings.TrimSpace(msg.Role))
		if role != "user" && role != "assistant" {
			continue
		}
		if msg.Status == "failed" || msg.Status == "cancelled" {
			continue
		}
		text := strings.TrimSpace(msg.ContentMarkdown)
		if text == "" {
			continue
		}
		filtered = append(filtered, chatTurn{Role: role, Content: truncateRunes(text, maxPerTurn)})
	}
	if len(filtered) > maxTurns {
		filtered = filtered[len(filtered)-maxTurns:]
	}
	// Trim oldest turns if total characters exceed budget.
	total := 0
	start := len(filtered)
	for i := len(filtered) - 1; i >= 0; i-- {
		if total+len(filtered[i].Content) > maxTotalLen && start < len(filtered) {
			break
		}
		total += len(filtered[i].Content)
		start = i
	}
	return filtered[start:]
}

func appendHistoryBlockForCLI(prompt string, history []chatTurn) string {
	if len(history) == 0 {
		return prompt
	}
	var b strings.Builder
	b.WriteString("Recent Conversation History:\n")
	for _, h := range history {
		label := "User"
		if h.Role == "assistant" {
			label = "Assistant"
		}
		b.WriteString(label + ": " + truncateRunes(h.Content, 600) + "\n")
	}
	b.WriteString("\nCurrent Request:\n")
	b.WriteString(prompt)
	return b.String()
}

// runAnthropicToolLoop executes Anthropic Messages API native tool_use / tool_result multi-step loops.
func (m *Manager) runAnthropicToolLoop(
	ctx context.Context,
	provider domain.AgentProvider,
	apiKey, system, prompt string,
	history []chatTurn,
	imgs []VisionImage,
	schemas []ToolSchema,
	emit func(StreamChunk),
) (string, bool, []domain.AgentToolCall, error) {
	tools := make([]map[string]any, 0, len(schemas))
	for _, sc := range schemas {
		tools = append(tools, map[string]any{
			"name":         sc.Name,
			"description":  sc.Description,
			"input_schema": sc.InputSchema,
		})
	}
	messages := make([]map[string]any, 0, len(history)+1)
	for _, h := range history {
		messages = append(messages, map[string]any{"role": h.Role, "content": h.Content})
	}
	messages = append(messages, map[string]any{"role": "user", "content": buildAnthropicUserContent(prompt, imgs)})

	client := http.Client{Timeout: 90 * time.Second}
	if m.httpClient != nil {
		client = *m.httpClient
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }

	var recorded []domain.AgentToolCall
	const maxRounds = 40
	deadline := time.Now().Add(20 * time.Minute)

	for round := 0; round < maxRounds; round++ {
		if time.Now().After(deadline) {
			break
		}
		if ctx.Err() != nil {
			return "", true, recorded, ctx.Err()
		}
		if round > 0 {
			emit(StreamChunk{Kind: "phase", Phase: PhaseThinking, StepID: "thinking", StepLabel: "Analyzing tool results"})
		}
		raw, err := json.Marshal(map[string]any{
			"model":      provider.DefaultModel,
			"max_tokens": 4096,
			"system":     system,
			"tools":      tools,
			"messages":   messages,
			"stream":     true,
		})
		if err != nil {
			return "", false, recorded, err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, provider.BaseURL+"/messages", bytes.NewReader(raw))
		if err != nil {
			return "", false, recorded, err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "text/event-stream, application/json")
		req.Header.Set("anthropic-version", "2023-06-01")
		req.Header.Set("x-api-key", apiKey)

		resp, err := client.Do(req)
		if err != nil {
			if ctx.Err() != nil {
				return "", true, recorded, ctx.Err()
			}
			if round == 0 {
				return "", false, nil, nil
			}
			return "", true, recorded, err
		}
		if resp.StatusCode/100 != 2 {
			resp.Body.Close()
			if round == 0 {
				return "", false, nil, nil
			}
			return "", true, recorded, errors.New("anthropic provider rejected tool-loop step")
		}

		var textParts []string
		var toolUses []struct {
			ID    string
			Name  string
			Input json.RawMessage
		}
		var rawAssistantBlocks []map[string]any
		streamedText := false

		if strings.Contains(strings.ToLower(resp.Header.Get("Content-Type")), "text/event-stream") {
			type sseBlock struct {
				Kind     string
				ID       string
				Name     string
				Text     strings.Builder
				InputBuf strings.Builder
			}
			blocks := map[int]*sseBlock{}
			maxIdx := -1
			scanner := bufio.NewScanner(io.LimitReader(resp.Body, 8<<20))
			scanner.Buffer(make([]byte, 0, 64*1024), 1<<20)
			for scanner.Scan() {
				if ctx.Err() != nil {
					resp.Body.Close()
					return "", true, recorded, ctx.Err()
				}
				line := strings.TrimSpace(scanner.Text())
				if !strings.HasPrefix(line, "data:") {
					continue
				}
				payload := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
				if payload == "" || payload == "[DONE]" {
					continue
				}
				var ev struct {
					Type         string `json:"type"`
					Index        int    `json:"index"`
					ContentBlock *struct {
						Type  string          `json:"type"`
						Text  string          `json:"text"`
						ID    string          `json:"id"`
						Name  string          `json:"name"`
						Input json.RawMessage `json:"input"`
					} `json:"content_block"`
					Delta *struct {
						Type        string `json:"type"`
						Text        string `json:"text"`
						PartialJSON string `json:"partial_json"`
					} `json:"delta"`
				}
				if json.Unmarshal([]byte(payload), &ev) != nil {
					continue
				}
				switch ev.Type {
				case "content_block_start":
					if ev.ContentBlock == nil {
						continue
					}
					blk := &sseBlock{
						Kind: ev.ContentBlock.Type,
						ID:   ev.ContentBlock.ID,
						Name: ev.ContentBlock.Name,
					}
					if ev.ContentBlock.Text != "" {
						delta := ev.ContentBlock.Text
						if apiKey != "" {
							delta = strings.ReplaceAll(delta, apiKey, "[REDACTED]")
						}
						blk.Text.WriteString(delta)
						emit(StreamChunk{Kind: "text", Content: delta})
						streamedText = true
					}
					if len(ev.ContentBlock.Input) > 0 && string(ev.ContentBlock.Input) != "{}" {
						blk.InputBuf.Write(ev.ContentBlock.Input)
					}
					blocks[ev.Index] = blk
					if ev.Index > maxIdx {
						maxIdx = ev.Index
					}
				case "content_block_delta":
					if ev.Delta == nil {
						continue
					}
					blk := blocks[ev.Index]
					if blk == nil {
						blk = &sseBlock{Kind: "text"}
						blocks[ev.Index] = blk
						if ev.Index > maxIdx {
							maxIdx = ev.Index
						}
					}
					switch ev.Delta.Type {
					case "text_delta":
						if ev.Delta.Text != "" {
							delta := ev.Delta.Text
							if apiKey != "" {
								delta = strings.ReplaceAll(delta, apiKey, "[REDACTED]")
							}
							blk.Text.WriteString(delta)
							emit(StreamChunk{Kind: "text", Content: delta})
							streamedText = true
						}
					case "input_json_delta":
						blk.InputBuf.WriteString(ev.Delta.PartialJSON)
					}
				}
			}
			resp.Body.Close()
			for i := 0; i <= maxIdx; i++ {
				blk := blocks[i]
				if blk == nil {
					continue
				}
				switch blk.Kind {
				case "text":
					txt := blk.Text.String()
					if strings.TrimSpace(txt) != "" {
						textParts = append(textParts, txt)
						rawAssistantBlocks = append(rawAssistantBlocks, map[string]any{"type": "text", "text": txt})
					}
				case "tool_use":
					rawIn := strings.TrimSpace(blk.InputBuf.String())
					if rawIn == "" {
						rawIn = "{}"
					}
					in := json.RawMessage(rawIn)
					toolUses = append(toolUses, struct {
						ID    string
						Name  string
						Input json.RawMessage
					}{ID: blk.ID, Name: blk.Name, Input: in})
					var inObj any
					_ = json.Unmarshal(in, &inObj)
					if inObj == nil {
						inObj = map[string]any{}
					}
					rawAssistantBlocks = append(rawAssistantBlocks, map[string]any{
						"type": "tool_use", "id": blk.ID, "name": blk.Name, "input": inObj,
					})
				}
			}
		} else {
			bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
			resp.Body.Close()

			var parsed struct {
				Content []struct {
					Type  string          `json:"type"`
					Text  string          `json:"text"`
					ID    string          `json:"id"`
					Name  string          `json:"name"`
					Input json.RawMessage `json:"input"`
				} `json:"content"`
			}
			if err := json.Unmarshal(bodyBytes, &parsed); err != nil {
				if round == 0 {
					return "", false, nil, nil
				}
				return "", true, recorded, errors.New("invalid anthropic tool response")
			}

			rawAssistantBlocks = make([]map[string]any, 0, len(parsed.Content))
			for _, blk := range parsed.Content {
				switch blk.Type {
				case "text":
					if strings.TrimSpace(blk.Text) != "" {
						textParts = append(textParts, blk.Text)
						rawAssistantBlocks = append(rawAssistantBlocks, map[string]any{"type": "text", "text": blk.Text})
					}
				case "tool_use":
					in := blk.Input
					if len(in) == 0 {
						in = json.RawMessage(`{}`)
					}
					toolUses = append(toolUses, struct {
						ID    string
						Name  string
						Input json.RawMessage
					}{ID: blk.ID, Name: blk.Name, Input: in})
					var inObj any
					_ = json.Unmarshal(in, &inObj)
					if inObj == nil {
						inObj = map[string]any{}
					}
					rawAssistantBlocks = append(rawAssistantBlocks, map[string]any{
						"type": "tool_use", "id": blk.ID, "name": blk.Name, "input": inObj,
					})
				}
			}
		}

		if len(toolUses) == 0 {
			reply := strings.TrimSpace(strings.Join(textParts, "\n"))
			if apiKey != "" {
				reply = strings.ReplaceAll(reply, apiKey, "[REDACTED]")
			}
			if reply == "" {
				return "", true, recorded, errors.New("empty anthropic tool-loop reply")
			}
			if !streamedText {
				emit(StreamChunk{Kind: "text", Content: reply})
			}
			return reply, true, recorded, nil
		}

		messages = append(messages, map[string]any{"role": "assistant", "content": rawAssistantBlocks})
		toolResults := make([]map[string]any, 0, len(toolUses))
		for _, tu := range toolUses {
			out, rec := m.invokeAndTraceTool(ctx, tu.Name, tu.Input, emit)
			recorded = append(recorded, rec)
			if len(out) > 6000 {
				out = out[:6000] + "\n...[truncated]"
			}
			toolResults = append(toolResults, map[string]any{
				"type":        "tool_result",
				"tool_use_id": tu.ID,
				"content":     out,
				"is_error":    rec.Status == "error",
			})
		}
		messages = append(messages, map[string]any{"role": "user", "content": toolResults})
	}

	fallback := toolLimitSummary(system)
	emit(StreamChunk{Kind: "text", Content: fallback})
	return fallback, true, recorded, nil
}

// runGeminiToolLoop executes Google Gemini API native functionDeclarations / functionCall loops.
func (m *Manager) runGeminiToolLoop(
	ctx context.Context,
	provider domain.AgentProvider,
	apiKey, system, prompt string,
	history []chatTurn,
	imgs []VisionImage,
	schemas []ToolSchema,
	emit func(StreamChunk),
) (string, bool, []domain.AgentToolCall, error) {
	if strings.ContainsAny(provider.DefaultModel, "/\\?#") {
		return "", false, nil, nil
	}
	decls := make([]map[string]any, 0, len(schemas))
	for _, sc := range schemas {
		decls = append(decls, map[string]any{
			"name":        sc.Name,
			"description": sc.Description,
			"parameters":  sc.InputSchema,
		})
	}
	contents := make([]map[string]any, 0, len(history)+1)
	for _, h := range history {
		role := "user"
		if h.Role == "assistant" {
			role = "model"
		}
		contents = append(contents, map[string]any{
			"role":  role,
			"parts": []map[string]any{{"text": h.Content}},
		})
	}
	contents = append(contents, map[string]any{
		"role":  "user",
		"parts": buildGeminiUserParts(prompt, imgs),
	})

	client := http.Client{Timeout: 90 * time.Second}
	if m.httpClient != nil {
		client = *m.httpClient
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	streamEndpoint := provider.BaseURL + "/models/" + url.PathEscape(provider.DefaultModel) + ":streamGenerateContent?alt=sse"
	fallbackEndpoint := provider.BaseURL + "/models/" + url.PathEscape(provider.DefaultModel) + ":generateContent"

	var recorded []domain.AgentToolCall
	const maxRounds = 40
	deadline := time.Now().Add(20 * time.Minute)
	useFallbackEndpoint := false

	for round := 0; round < maxRounds; round++ {
		if time.Now().After(deadline) {
			break
		}
		if ctx.Err() != nil {
			return "", true, recorded, ctx.Err()
		}
		if round > 0 {
			emit(StreamChunk{Kind: "phase", Phase: PhaseThinking, StepID: "thinking", StepLabel: "Analyzing tool results"})
		}
		raw, err := json.Marshal(map[string]any{
			"systemInstruction": map[string]any{"parts": []map[string]any{{"text": system}}},
			"tools":             []map[string]any{{"functionDeclarations": decls}},
			"contents":          contents,
		})
		if err != nil {
			return "", false, recorded, err
		}
		targetURL := streamEndpoint
		if useFallbackEndpoint {
			targetURL = fallbackEndpoint
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, targetURL, bytes.NewReader(raw))
		if err != nil {
			return "", false, recorded, err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "text/event-stream, application/json")
		req.Header.Set("x-goog-api-key", apiKey)

		resp, err := client.Do(req)
		if err != nil {
			if ctx.Err() != nil {
				return "", true, recorded, ctx.Err()
			}
			if round == 0 {
				return "", false, nil, nil
			}
			return "", true, recorded, err
		}
		// If a custom proxy does not expose :streamGenerateContent, retry seamlessly on :generateContent.
		if !useFallbackEndpoint && (resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusMethodNotAllowed) {
			resp.Body.Close()
			useFallbackEndpoint = true
			req2, err2 := http.NewRequestWithContext(ctx, http.MethodPost, fallbackEndpoint, bytes.NewReader(raw))
			if err2 != nil {
				return "", false, recorded, err2
			}
			req2.Header.Set("Content-Type", "application/json")
			req2.Header.Set("x-goog-api-key", apiKey)
			resp, err = client.Do(req2)
			if err != nil {
				if round == 0 {
					return "", false, nil, nil
				}
				return "", true, recorded, err
			}
		}
		if resp.StatusCode/100 != 2 {
			resp.Body.Close()
			if round == 0 {
				return "", false, nil, nil
			}
			return "", true, recorded, errors.New("gemini provider rejected tool-loop step")
		}

		type geminiChunk struct {
			Candidates []struct {
				Content struct {
					Parts []struct {
						Text         string `json:"text"`
						FunctionCall *struct {
							Name string         `json:"name"`
							Args map[string]any `json:"args"`
						} `json:"functionCall"`
					} `json:"parts"`
				} `json:"content"`
			} `json:"candidates"`
		}

		var textParts []string
		var modelParts []map[string]any
		var fnCalls []struct {
			Name string
			Args map[string]any
		}
		streamedText := false
		collectChunk := func(ch *geminiChunk, stream bool) {
			if len(ch.Candidates) == 0 {
				return
			}
			for _, pt := range ch.Candidates[0].Content.Parts {
				if pt.FunctionCall != nil && strings.TrimSpace(pt.FunctionCall.Name) != "" {
					args := pt.FunctionCall.Args
					if args == nil {
						args = map[string]any{}
					}
					fnCalls = append(fnCalls, struct {
						Name string
						Args map[string]any
					}{Name: pt.FunctionCall.Name, Args: args})
					modelParts = append(modelParts, map[string]any{
						"functionCall": map[string]any{"name": pt.FunctionCall.Name, "args": args},
					})
				} else if pt.Text != "" {
					delta := pt.Text
					if apiKey != "" {
						delta = strings.ReplaceAll(delta, apiKey, "[REDACTED]")
					}
					textParts = append(textParts, delta)
					modelParts = append(modelParts, map[string]any{"text": delta})
					if stream {
						emit(StreamChunk{Kind: "text", Content: delta})
						streamedText = true
					}
				}
			}
		}

		if strings.Contains(strings.ToLower(resp.Header.Get("Content-Type")), "text/event-stream") {
			scanner := bufio.NewScanner(io.LimitReader(resp.Body, 8<<20))
			scanner.Buffer(make([]byte, 0, 64*1024), 1<<20)
			for scanner.Scan() {
				if ctx.Err() != nil {
					resp.Body.Close()
					return "", true, recorded, ctx.Err()
				}
				line := strings.TrimSpace(scanner.Text())
				if !strings.HasPrefix(line, "data:") {
					continue
				}
				payload := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
				if payload == "" || payload == "[DONE]" {
					continue
				}
				var ch geminiChunk
				if json.Unmarshal([]byte(payload), &ch) == nil {
					collectChunk(&ch, true)
				}
			}
			resp.Body.Close()
		} else {
			bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
			resp.Body.Close()
			var parsed geminiChunk
			if err := json.Unmarshal(bodyBytes, &parsed); err != nil || len(parsed.Candidates) == 0 {
				if round == 0 {
					return "", false, nil, nil
				}
				return "", true, recorded, errors.New("invalid gemini tool response")
			}
			collectChunk(&parsed, false)
		}

		if len(fnCalls) == 0 {
			reply := strings.TrimSpace(strings.Join(textParts, ""))
			if apiKey != "" {
				reply = strings.ReplaceAll(reply, apiKey, "[REDACTED]")
			}
			if reply == "" {
				return "", true, recorded, errors.New("empty gemini tool-loop reply")
			}
			if !streamedText {
				emit(StreamChunk{Kind: "text", Content: reply})
			}
			return reply, true, recorded, nil
		}

		contents = append(contents, map[string]any{"role": "model", "parts": modelParts})
		respParts := make([]map[string]any, 0, len(fnCalls))
		for _, fc := range fnCalls {
			rawArgs, _ := json.Marshal(fc.Args)
			out, rec := m.invokeAndTraceTool(ctx, fc.Name, rawArgs, emit)
			recorded = append(recorded, rec)
			var parsedOut any
			if json.Unmarshal([]byte(out), &parsedOut) != nil {
				parsedOut = map[string]any{"output": truncateRunes(out, 5000)}
			}
			respObj, ok := parsedOut.(map[string]any)
			if !ok {
				respObj = map[string]any{"result": parsedOut}
			}
			respParts = append(respParts, map[string]any{
				"functionResponse": map[string]any{
					"name":     fc.Name,
					"response": respObj,
				},
			})
		}
		contents = append(contents, map[string]any{"role": "user", "parts": respParts})
	}

	fallback := toolLimitSummary(system)
	emit(StreamChunk{Kind: "text", Content: fallback})
	return fallback, true, recorded, nil
}
