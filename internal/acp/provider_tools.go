package acp

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

type chatTurn struct {
	Role    string
	Content string
}

// cutOffNote tells the model that its last answer was stopped before the end.
const cutOffNote = "[This answer was stopped before it was finished.]"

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
	cut := -1 // the newest answer, when the person stopped it
	for i := len(msgs) - 1; i >= 0; i-- {
		if msgs[i].Role == "assistant" {
			if msgs[i].Status == "cancelled" {
				cut = i
			}
			break
		}
	}
	var filtered []chatTurn
	for i, msg := range msgs {
		role := strings.ToLower(strings.TrimSpace(msg.Role))
		if role != "user" && role != "assistant" {
			continue
		}
		if msg.Status == "failed" || msg.Status == "cancelled" && i != cut {
			continue
		}
		text := strings.TrimSpace(msg.ContentMarkdown)
		if strings.HasPrefix(text, "Agent execution cancelled: ") {
			text = "" // a receipt, not something the model said
		}
		text = truncateRunes(text, maxPerTurn)
		if i == cut {
			text = strings.TrimSpace(text + "\n\n" + cutOffNote)
		}
		if text == "" {
			continue
		}
		filtered = append(filtered, chatTurn{Role: role, Content: text})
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
		said, cut := strings.CutSuffix(h.Content, cutOffNote)
		said = truncateRunes(said, 600)
		if cut { // the note is at the end, where shortening would take it off
			said = strings.TrimSpace(said + "\n\n" + cutOffNote)
		}
		b.WriteString(label + ": " + said + "\n")
	}
	b.WriteString("\nCurrent Request:\n")
	b.WriteString(prompt)
	return b.String()
}

// anthropicChat speaks the Anthropic Messages API with its tool_use and tool_result blocks.
type anthropicChat struct {
	client                   http.Client
	baseURL, model, key, sys string
	tools                    []map[string]any
	messages                 []map[string]any
}

func newAnthropicChat(client http.Client, provider domain.AgentProvider, apiKey, system, prompt string, history []chatTurn, imgs []VisionImage, schemas []ToolSchema) *anthropicChat {
	c := &anthropicChat{client: client, baseURL: provider.BaseURL, model: provider.DefaultModel, key: apiKey, sys: system}
	for _, sc := range schemas {
		c.tools = append(c.tools, map[string]any{
			"name":         sc.Name,
			"description":  sc.Description,
			"input_schema": sc.InputSchema,
		})
	}
	for _, h := range history {
		c.messages = append(c.messages, map[string]any{"role": h.Role, "content": h.Content})
	}
	c.messages = append(c.messages, map[string]any{"role": "user", "content": buildAnthropicUserContent(prompt, imgs)})
	return c
}

func (c *anthropicChat) send(ctx context.Context, closing string) (*http.Response, error) {
	body := map[string]any{
		"model":      c.model,
		"max_tokens": 4096,
		"system":     c.sys,
		"tools":      c.tools,
		"messages":   c.messages,
		"stream":     true,
	}
	if closing != "" {
		// Tool results may only be sent where the tools are declared, so they are, and calling them is ruled out.
		body["tool_choice"] = map[string]any{"type": "none"}
		body["messages"] = withWords(c.messages, "content", map[string]any{"type": "text", "text": closing})
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/messages", bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream, application/json")
	req.Header.Set("anthropic-version", "2023-06-01")
	req.Header.Set("x-api-key", c.key)
	return c.client.Do(req)
}

// withWords adds a part to the last message of the person, which after a round of tools holds their results.
func withWords(messages []map[string]any, field string, part map[string]any) []map[string]any {
	out := slices.Clone(messages)
	last := maps.Clone(out[len(out)-1])
	if parts, ok := last[field].([]map[string]any); ok && last["role"] == "user" {
		last[field] = append(slices.Clone(parts), part)
		out[len(out)-1] = last
		return out
	}
	return append(out, map[string]any{"role": "user", field: []map[string]any{part}})
}

type anthropicUsage struct {
	Input      int64 `json:"input_tokens"`
	Output     int64 `json:"output_tokens"`
	CacheRead  int64 `json:"cache_read_input_tokens"`
	CacheWrite int64 `json:"cache_creation_input_tokens"`
}

// anthropicCount gathers the counts of one answer, which arrive in parts and only grow.
type anthropicCount struct{ anthropicUsage }

func (n *anthropicCount) add(u *anthropicUsage) {
	if u == nil {
		return
	}
	n.Input, n.Output = max(n.Input, u.Input), max(n.Output, u.Output)
	n.CacheRead, n.CacheWrite = max(n.CacheRead, u.CacheRead), max(n.CacheWrite, u.CacheWrite)
}

// usage counts cached tokens as part of what went in, as the other providers do.
func (n anthropicCount) usage() domain.AgentUsage {
	return counted(domain.AgentUsage{InputTokens: n.Input + n.CacheRead + n.CacheWrite, OutputTokens: n.Output, CachedTokens: n.CacheRead})
}

func (c *anthropicChat) read(ctx context.Context, resp *http.Response, emit func(StreamChunk)) (modelReply, error) {
	defer resp.Body.Close()
	var reply modelReply
	var count anthropicCount
	var textParts []string
	var blocksOut []map[string]any
	useTool := func(id, name string, input json.RawMessage) {
		if len(input) == 0 {
			input = json.RawMessage(`{}`)
		}
		reply.calls = append(reply.calls, askedTool{id: id, name: name, args: input})
		var inObj any
		_ = json.Unmarshal(input, &inObj)
		if inObj == nil {
			inObj = map[string]any{}
		}
		blocksOut = append(blocksOut, map[string]any{"type": "tool_use", "id": id, "name": name, "input": inObj})
	}
	say := func(text string) {
		if strings.TrimSpace(text) != "" {
			textParts = append(textParts, text)
			blocksOut = append(blocksOut, map[string]any{"type": "text", "text": text})
		}
	}
	safe := func(delta string) string {
		if c.key != "" {
			delta = strings.ReplaceAll(delta, c.key, "[REDACTED]")
		}
		return delta
	}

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
				return reply, ctx.Err()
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
				Type    string `json:"type"`
				Index   int    `json:"index"`
				Message *struct {
					Usage *anthropicUsage `json:"usage"`
				} `json:"message"`
				Usage        *anthropicUsage `json:"usage"`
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
			if ev.Message != nil {
				count.add(ev.Message.Usage)
			}
			count.add(ev.Usage)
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
					delta := safe(ev.ContentBlock.Text)
					blk.Text.WriteString(delta)
					emit(StreamChunk{Kind: "text", Content: delta})
					reply.streamed = true
				}
				if len(ev.ContentBlock.Input) > 0 && string(ev.ContentBlock.Input) != "{}" {
					blk.InputBuf.Write(ev.ContentBlock.Input)
				}
				blocks[ev.Index] = blk
				maxIdx = max(maxIdx, ev.Index)
			case "content_block_delta":
				if ev.Delta == nil {
					continue
				}
				blk := blocks[ev.Index]
				if blk == nil {
					blk = &sseBlock{Kind: "text"}
					blocks[ev.Index] = blk
					maxIdx = max(maxIdx, ev.Index)
				}
				switch ev.Delta.Type {
				case "text_delta":
					if ev.Delta.Text != "" {
						delta := safe(ev.Delta.Text)
						blk.Text.WriteString(delta)
						emit(StreamChunk{Kind: "text", Content: delta})
						reply.streamed = true
					}
				case "input_json_delta":
					blk.InputBuf.WriteString(ev.Delta.PartialJSON)
				}
			}
		}
		for i := 0; i <= maxIdx; i++ {
			blk := blocks[i]
			if blk == nil {
				continue
			}
			switch blk.Kind {
			case "text":
				say(blk.Text.String())
			case "tool_use":
				useTool(blk.ID, blk.Name, json.RawMessage(strings.TrimSpace(blk.InputBuf.String())))
			}
		}
	} else {
		bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
		var parsed struct {
			Content []struct {
				Type  string          `json:"type"`
				Text  string          `json:"text"`
				ID    string          `json:"id"`
				Name  string          `json:"name"`
				Input json.RawMessage `json:"input"`
			} `json:"content"`
			Usage *anthropicUsage `json:"usage"`
		}
		if err := json.Unmarshal(bodyBytes, &parsed); err != nil {
			return reply, errors.New("invalid anthropic tool response")
		}
		count.add(parsed.Usage)
		for _, blk := range parsed.Content {
			switch blk.Type {
			case "text":
				say(blk.Text)
			case "tool_use":
				useTool(blk.ID, blk.Name, blk.Input)
			}
		}
	}
	reply.text, reply.turn, reply.usage = strings.Join(textParts, "\n"), blocksOut, count.usage()
	return reply, nil
}

func (c *anthropicChat) add(reply modelReply, results []toolResult) {
	c.messages = append(c.messages, map[string]any{"role": "assistant", "content": reply.turn})
	out := make([]map[string]any, 0, len(results))
	for i, r := range results {
		out = append(out, map[string]any{
			"type":        "tool_result",
			"tool_use_id": reply.calls[i].id,
			"content":     shortened(r.out),
			"is_error":    r.rec.Status == "error",
		})
	}
	c.messages = append(c.messages, map[string]any{"role": "user", "content": out})
}

// geminiChat speaks the Google Gemini API with its functionDeclarations and functionCall parts.
type geminiChat struct {
	client                   http.Client
	baseURL, model, key, sys string
	decls                    []map[string]any
	contents                 []map[string]any
	whole                    bool // the server has no streaming endpoint
}

func newGeminiChat(client http.Client, provider domain.AgentProvider, apiKey, system, prompt string, history []chatTurn, imgs []VisionImage, schemas []ToolSchema) *geminiChat {
	c := &geminiChat{client: client, baseURL: provider.BaseURL, model: provider.DefaultModel, key: apiKey, sys: system}
	for _, sc := range schemas {
		c.decls = append(c.decls, map[string]any{
			"name":        sc.Name,
			"description": sc.Description,
			"parameters":  sc.InputSchema,
		})
	}
	for _, h := range history {
		role := "user"
		if h.Role == "assistant" {
			role = "model"
		}
		c.contents = append(c.contents, map[string]any{
			"role":  role,
			"parts": []map[string]any{{"text": h.Content}},
		})
	}
	c.contents = append(c.contents, map[string]any{"role": "user", "parts": buildGeminiUserParts(prompt, imgs)})
	return c
}

func (c *geminiChat) send(ctx context.Context, closing string) (*http.Response, error) {
	body := map[string]any{
		"systemInstruction": map[string]any{"parts": []map[string]any{{"text": c.sys}}},
		"tools":             []map[string]any{{"functionDeclarations": c.decls}},
		"contents":          c.contents,
	}
	if closing != "" {
		body["toolConfig"] = map[string]any{"functionCallingConfig": map[string]any{"mode": "NONE"}}
		body["contents"] = withWords(c.contents, "parts", map[string]any{"text": closing})
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	post := func(method string) (*http.Response, error) {
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/models/"+url.PathEscape(c.model)+method, bytes.NewReader(raw))
		if err != nil {
			return nil, err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Accept", "text/event-stream, application/json")
		req.Header.Set("x-goog-api-key", c.key)
		return c.client.Do(req)
	}
	if !c.whole {
		resp, err := post(":streamGenerateContent?alt=sse")
		// A custom proxy may not have the streaming method; ask the plain one from then on.
		if err != nil || resp.StatusCode != http.StatusNotFound && resp.StatusCode != http.StatusMethodNotAllowed {
			return resp, err
		}
		resp.Body.Close()
		c.whole = true
	}
	return post(":generateContent")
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
	Usage *struct {
		Prompt     int64 `json:"promptTokenCount"`
		Candidates int64 `json:"candidatesTokenCount"`
		Thoughts   int64 `json:"thoughtsTokenCount"`
		Cached     int64 `json:"cachedContentTokenCount"`
	} `json:"usageMetadata"`
}

func (c *geminiChat) read(ctx context.Context, resp *http.Response, emit func(StreamChunk)) (modelReply, error) {
	defer resp.Body.Close()
	var reply modelReply
	var textParts []string
	var modelParts []map[string]any
	collect := func(ch *geminiChunk, stream bool) {
		if u := ch.Usage; u != nil { // every chunk has the counts so far
			reply.usage = counted(domain.AgentUsage{InputTokens: u.Prompt, OutputTokens: u.Candidates + u.Thoughts, CachedTokens: u.Cached})
		}
		if len(ch.Candidates) == 0 {
			return
		}
		for _, pt := range ch.Candidates[0].Content.Parts {
			if pt.FunctionCall != nil && strings.TrimSpace(pt.FunctionCall.Name) != "" {
				args := pt.FunctionCall.Args
				if args == nil {
					args = map[string]any{}
				}
				raw, _ := json.Marshal(args)
				reply.calls = append(reply.calls, askedTool{name: pt.FunctionCall.Name, args: raw})
				modelParts = append(modelParts, map[string]any{
					"functionCall": map[string]any{"name": pt.FunctionCall.Name, "args": args},
				})
			} else if pt.Text != "" {
				delta := pt.Text
				if c.key != "" {
					delta = strings.ReplaceAll(delta, c.key, "[REDACTED]")
				}
				textParts = append(textParts, delta)
				modelParts = append(modelParts, map[string]any{"text": delta})
				if stream {
					emit(StreamChunk{Kind: "text", Content: delta})
					reply.streamed = true
				}
			}
		}
	}

	if strings.Contains(strings.ToLower(resp.Header.Get("Content-Type")), "text/event-stream") {
		scanner := bufio.NewScanner(io.LimitReader(resp.Body, 8<<20))
		scanner.Buffer(make([]byte, 0, 64*1024), 1<<20)
		for scanner.Scan() {
			if ctx.Err() != nil {
				return reply, ctx.Err()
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
				collect(&ch, true)
			}
		}
	} else {
		bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
		var parsed geminiChunk
		if err := json.Unmarshal(bodyBytes, &parsed); err != nil || len(parsed.Candidates) == 0 {
			return reply, errors.New("invalid gemini tool response")
		}
		collect(&parsed, false)
	}
	reply.text, reply.turn = strings.Join(textParts, ""), modelParts
	return reply, nil
}

func (c *geminiChat) add(reply modelReply, results []toolResult) {
	c.contents = append(c.contents, map[string]any{"role": "model", "parts": reply.turn})
	parts := make([]map[string]any, 0, len(results))
	for i, r := range results {
		var parsedOut any
		if json.Unmarshal([]byte(r.out), &parsedOut) != nil {
			parsedOut = map[string]any{"output": truncateRunes(r.out, 5000)}
		}
		respObj, ok := parsedOut.(map[string]any)
		if !ok {
			respObj = map[string]any{"result": parsedOut}
		}
		parts = append(parts, map[string]any{
			"functionResponse": map[string]any{
				"name":     reply.calls[i].name,
				"response": respObj,
			},
		})
	}
	c.contents = append(c.contents, map[string]any{"role": "user", "parts": parts})
}
