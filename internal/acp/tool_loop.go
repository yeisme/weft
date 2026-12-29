package acp

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// ToolSchema describes one native Weft tool exposed to the Agent runtime.
type ToolSchema struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	ReadOnly    bool           `json:"read_only,omitempty"`
	InputSchema map[string]any `json:"inputSchema"`
}

// ToolBridge connects acp.Manager to Weft's native MCP tool registry without import cycles.
type ToolBridge interface {
	ListTools() []ToolSchema
	CallTool(ctx context.Context, name string, rawArgs json.RawMessage) (output string, isError bool)
}

func (m *Manager) buildRichContextPrompt(ctx context.Context, prompt, locale string, assets []domain.Asset, proj *domain.CreatorProject, wctx *apitypes.WorkspaceContextDTO) string {
	var b strings.Builder
	b.WriteString(prompt)

	if wctx != nil {
		b.WriteString(m.mentionContext(ctx, prompt, wctx.References))
		var parts []string
		if strings.TrimSpace(wctx.Route) != "" {
			parts = append(parts, "route="+strings.TrimSpace(wctx.Route))
		}
		if strings.TrimSpace(wctx.PrototypeID) != "" {
			parts = append(parts, "prototype_id="+strings.TrimSpace(wctx.PrototypeID))
		}
		if strings.TrimSpace(wctx.ScreenID) != "" {
			parts = append(parts, "screen_id="+strings.TrimSpace(wctx.ScreenID))
		}
		if strings.TrimSpace(wctx.CanvasBoardID) != "" {
			parts = append(parts, "canvas_board_id="+strings.TrimSpace(wctx.CanvasBoardID))
		}
		if strings.TrimSpace(wctx.ProjectID) != "" {
			parts = append(parts, "project_id="+strings.TrimSpace(wctx.ProjectID))
		}
		if strings.TrimSpace(wctx.TopicID) != "" {
			parts = append(parts, "topic_id="+strings.TrimSpace(wctx.TopicID))
		}
		if len(parts) > 0 {
			b.WriteString("\n\nActive Workspace Focus: " + strings.Join(parts, ", "))
		}
	}

	if proj != nil {
		b.WriteString(fmt.Sprintf("\n\nActive Project: %s (id=%s, stage=%s, assets=%d)\nSummary: %s", proj.Title, proj.ID, proj.Stage, len(proj.Assets), proj.Summary))
		if doc := strings.TrimSpace(proj.MarkdownDoc); doc != "" {
			if len(doc) > 1200 {
				doc = doc[:1200] + "\n..."
			}
			b.WriteString("\nMarkdown Excerpt:\n" + doc)
		}
	}

	if len(assets) > 0 {
		b.WriteString(fmt.Sprintf("\n\nReferenced Assets (%d):\n", len(assets)))
		for _, a := range assets {
			b.WriteString(fmt.Sprintf("- [%s] %s (stage=%s): %s\n", a.ID, domain.RedactSensitiveText(a.Title), a.Stage, cleanAssetSummaryForAgent(a, locale)))
			b.WriteString(attachmentContext(m.dataDir, a))
		}
	}

	b.WriteString(m.assetRegionContext(ctx, prompt, assets))

	// Auto-ground built-in Agent with personal Taste Memory (TASTE.md) and live focus telemetry.
	if m.tools != nil && ctx.Err() == nil {
		tasteArgs, _ := json.Marshal(map[string]any{
			"target":          "taste_md",
			"include_private": true,
		})
		if out, isErr := m.tools.CallTool(ctx, "weft_playbook_query", tasteArgs); !isErr && strings.TrimSpace(out) != "" {
			var parsed struct {
				Markdown string `json:"markdown"`
				TasteMD  string `json:"taste_md"`
			}
			tasteText := strings.TrimSpace(out)
			if json.Unmarshal([]byte(out), &parsed) == nil {
				if strings.TrimSpace(parsed.Markdown) != "" {
					tasteText = strings.TrimSpace(parsed.Markdown)
				} else if strings.TrimSpace(parsed.TasteMD) != "" {
					tasteText = strings.TrimSpace(parsed.TasteMD)
				}
			}
			if tasteText != "" && !strings.HasPrefix(tasteText, "{") {
				b.WriteString("\n\nPersonal Taste Guardrails (TASTE.md):\n" + truncateRunes(tasteText, 900))
			}
		}
	}
	if m.tools != nil && wctx != nil && ctx.Err() == nil {
		if strings.TrimSpace(wctx.PrototypeID) != "" {
			args, _ := json.Marshal(map[string]any{
				"action":       "observe",
				"prototype_id": wctx.PrototypeID,
				"screen_id":    wctx.ScreenID,
			})
			if out, isErr := m.tools.CallTool(ctx, "weft_prototype_manage", args); !isErr && out != "" {
				b.WriteString("\n\nActive Prototype Observation:\n" + truncateRunes(out, 1600))
			}
		} else if strings.TrimSpace(wctx.CanvasBoardID) != "" {
			args, _ := json.Marshal(map[string]any{
				"action":   "get_board",
				"board_id": wctx.CanvasBoardID,
			})
			if out, isErr := m.tools.CallTool(ctx, "weft_canvas_manage", args); !isErr && out != "" {
				b.WriteString("\n\nActive Canvas Snapshot:\n" + truncateRunes(out, 1200))
			}
		}
	}

	if isChineseLocale(locale) {
		b.WriteString("\n\nPlease respond in natural Simplified Chinese.")
	}
	return b.String()
}

// runBYOKToolLoop executes a multi-step native tool-calling loop across OpenAI, OpenAI-compatible,
// Anthropic Messages API, and Google Gemini API providers with multi-turn conversation memory,
// multimodal Vision image mounting, and Approve-Before-Apply write gating. When the first round of one
// provider does not get through, the next one is tried with its tools; target then says which answered.
func (m *Manager) runBYOKToolLoop(ctx context.Context, target *turnTarget, approvalMode ApprovalMode, locale, system, prompt string, history []chatTurn, imgs []VisionImage, emit func(StreamChunk)) (string, bool, []domain.AgentProposal, []domain.AgentToolCall, error) {
	if m.tools == nil || len(target.providers) == 0 {
		return "", false, nil, nil, nil
	}
	reviewCtx, collectProposals := gateContext(ctx, approvalMode)
	schemas := m.tools.ListTools()
	job := toolJob{readOnly: map[string]bool{}, closing: closingFor(locale)}
	for _, sc := range schemas {
		job.readOnly[sc.Name] = sc.ReadOnly
	}

	client := http.Client{Timeout: 90 * time.Second}
	if m.httpClient != nil {
		client = *m.httpClient
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }

	for _, entry := range target.providers {
		provider := entry.AgentProvider
		apiKey, keyErr := m.creds.GetToken(entry.CredentialRef)
		if keyErr != nil || (apiKey == "" && provider.Kind != "openai_compatible") {
			continue
		}
		var d dialect
		switch provider.Kind {
		case "anthropic":
			d = newAnthropicChat(client, provider, apiKey, system, prompt, history, imgs, schemas)
		case "gemini":
			if strings.ContainsAny(provider.DefaultModel, "/\\?#") {
				continue
			}
			d = newGeminiChat(client, provider, apiKey, system, prompt, history, imgs, schemas)
		default:
			d = newOpenAIChat(client, provider, apiKey, system, prompt, history, imgs, schemas)
		}
		job.key = apiKey
		reply, used, calls, err := m.runToolRounds(reviewCtx, d, job, emit)
		if errors.Is(err, errNextProvider) {
			continue
		}
		if used {
			target.agent.ProviderID, target.agent.Model = provider.ID, provider.DefaultModel
		}
		return reply, used, collectProposals(), calls, err
	}
	return "", false, nil, nil, nil
}

// openAIChat speaks the chat completions API that most servers offer.
type openAIChat struct {
	client              http.Client
	url, model, key     string
	tools               []map[string]any
	messages            []map[string]any
	withoutStreamOption bool // the server does not know stream_options
}

type openAIToolCall struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	Function struct {
		Name      string `json:"name"`
		Arguments string `json:"arguments"`
	} `json:"function"`
}

func newOpenAIChat(client http.Client, provider domain.AgentProvider, apiKey, system, prompt string, history []chatTurn, imgs []VisionImage, schemas []ToolSchema) *openAIChat {
	c := &openAIChat{client: client, url: provider.BaseURL + "/chat/completions", model: provider.DefaultModel, key: apiKey}
	for _, sc := range schemas {
		c.tools = append(c.tools, map[string]any{
			"type": "function",
			"function": map[string]any{
				"name":        sc.Name,
				"description": sc.Description,
				"parameters":  sc.InputSchema,
			},
		})
	}
	c.messages = append(c.messages, map[string]any{"role": "system", "content": system})
	for _, h := range history {
		c.messages = append(c.messages, map[string]any{"role": h.Role, "content": h.Content})
	}
	c.messages = append(c.messages, map[string]any{"role": "user", "content": buildOpenAIUserContent(prompt, imgs)})
	return c
}

func (c *openAIChat) send(ctx context.Context, closing string) (*http.Response, error) {
	body := map[string]any{"model": c.model, "messages": c.messages, "stream": true}
	post := func() (*http.Response, error) {
		return postChat(ctx, &c.client, c.url, c.key, "text/event-stream, application/json", body, &c.withoutStreamOption)
	}
	if closing == "" {
		body["tools"], body["tool_choice"] = c.tools, "auto"
		return post()
	}
	body["messages"] = append(slices.Clone(c.messages), map[string]any{"role": "user", "content": closing})
	resp, err := post()
	if err != nil || resp.StatusCode/100 != 4 {
		return resp, err
	}
	// Some gateways insist that tools are declared wherever there are results of them.
	resp.Body.Close()
	body["tools"], body["tool_choice"] = c.tools, "none"
	return post()
}

func (c *openAIChat) read(ctx context.Context, resp *http.Response, emit func(StreamChunk)) (modelReply, error) {
	defer resp.Body.Close()
	var reply modelReply
	var content string
	var calls []openAIToolCall

	if strings.Contains(strings.ToLower(resp.Header.Get("Content-Type")), "text/event-stream") {
		var contentBuf strings.Builder
		byIndex := map[int]*openAIToolCall{}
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
				Choices []struct {
					Delta struct {
						Content   string `json:"content"`
						ToolCalls []struct {
							Index    int    `json:"index"`
							ID       string `json:"id"`
							Type     string `json:"type"`
							Function struct {
								Name      string `json:"name"`
								Arguments string `json:"arguments"`
							} `json:"function"`
						} `json:"tool_calls"`
					} `json:"delta"`
				} `json:"choices"`
				Usage *openAIUsage `json:"usage"`
			}
			if json.Unmarshal([]byte(payload), &ev) != nil {
				continue
			}
			if ev.Usage != nil {
				reply.usage = ev.Usage.usage()
			}
			if len(ev.Choices) == 0 {
				continue
			}
			d := ev.Choices[0].Delta
			if d.Content != "" {
				delta := d.Content
				if c.key != "" {
					delta = strings.ReplaceAll(delta, c.key, "[REDACTED]")
				}
				contentBuf.WriteString(delta)
				emit(StreamChunk{Kind: "text", Content: delta})
				reply.streamed = true
			}
			for _, part := range d.ToolCalls {
				idx := max(part.Index, 0)
				entry, ok := byIndex[idx]
				if !ok {
					entry = &openAIToolCall{Type: "function"}
					byIndex[idx] = entry
				}
				maxIdx = max(maxIdx, idx)
				if part.ID != "" {
					entry.ID = part.ID
				}
				if part.Type != "" {
					entry.Type = part.Type
				}
				entry.Function.Name += part.Function.Name
				entry.Function.Arguments += part.Function.Arguments
			}
		}
		content = contentBuf.String()
		for idx := 0; idx <= maxIdx; idx++ {
			if tc, ok := byIndex[idx]; ok && strings.TrimSpace(tc.Function.Name) != "" {
				if tc.ID == "" {
					tc.ID = fmt.Sprintf("call_%d_%d", len(c.messages), idx)
				}
				calls = append(calls, *tc)
			}
		}
	} else {
		bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
		var parsed struct {
			Choices []struct {
				Message struct {
					Role      string           `json:"role"`
					Content   string           `json:"content"`
					ToolCalls []openAIToolCall `json:"tool_calls"`
				} `json:"message"`
			} `json:"choices"`
			Usage *openAIUsage `json:"usage"`
		}
		if err := json.Unmarshal(bodyBytes, &parsed); err != nil || len(parsed.Choices) == 0 {
			return reply, errors.New("invalid tool-loop response")
		}
		content = parsed.Choices[0].Message.Content
		calls = parsed.Choices[0].Message.ToolCalls
		if parsed.Usage != nil {
			reply.usage = parsed.Usage.usage()
		}
	}

	for _, tc := range calls {
		args := json.RawMessage(strings.TrimSpace(tc.Function.Arguments))
		if len(args) == 0 {
			args = json.RawMessage(`{}`)
		}
		reply.calls = append(reply.calls, askedTool{id: tc.ID, name: tc.Function.Name, args: args})
	}
	reply.text, reply.turn = content, calls
	return reply, nil
}

func (c *openAIChat) add(reply modelReply, results []toolResult) {
	c.messages = append(c.messages, map[string]any{"role": "assistant", "content": reply.text, "tool_calls": reply.turn})
	for i, r := range results {
		c.messages = append(c.messages, map[string]any{
			"role":         "tool",
			"tool_call_id": reply.calls[i].id,
			"content":      shortened(r.out),
		})
	}
}

func (m *Manager) invokeAndTraceTool(ctx context.Context, name string, rawArgs json.RawMessage, emit func(StreamChunk)) (string, domain.AgentToolCall) {
	return m.beginTool(ctx, name, rawArgs, emit)()
}

// beginTool announces a call and returns the function that makes it and reports how it went.
func (m *Manager) beginTool(ctx context.Context, name string, rawArgs json.RawMessage, emit func(StreamChunk)) func() (string, domain.AgentToolCall) {
	stepID := "tool_" + store.NewULID()
	var argsMap map[string]any
	_ = json.Unmarshal(rawArgs, &argsMap)
	argsSummary := summarizeToolArgs(rawArgs)
	label := toolStepLabel(name, argsMap)

	emit(StreamChunk{
		Kind:        "tool_start",
		ToolName:    name,
		StepID:      stepID,
		StepLabel:   label,
		Phase:       PhaseTools,
		ArgsSummary: argsSummary,
		Status:      "running",
	})

	return func() (string, domain.AgentToolCall) {
		t0 := time.Now()
		out, isErr := m.tools.CallTool(ctx, name, rawArgs)
		dur := time.Since(t0).Milliseconds()
		status := toolStatusFromOutput(out, isErr)
		if ctx.Err() != nil {
			status = "cancelled"
		}
		preview := summarizeToolOutput(name, argsMap, out, isErr)
		var artifacts []apitypes.AgentRunArtifactDTO
		if status != "cancelled" {
			artifacts = extractToolArtifacts(name, argsMap, out, isErr)
		}
		redactedOut := truncateRunes(domain.RedactSensitiveText(out), 360)

		meta := map[string]any{
			"status":         status,
			"duration_ms":    dur,
			"args":           argsMap,
			"args_summary":   argsSummary,
			"output_preview": redactedOut,
			"result_preview": preview,
		}
		if len(artifacts) > 0 {
			meta["artifacts"] = artifacts
		}

		emit(StreamChunk{
			Kind:          "tool",
			ToolName:      name,
			StepID:        stepID,
			StepLabel:     label,
			Phase:         PhaseTools,
			Content:       preview,
			ArgsSummary:   argsSummary,
			ResultPreview: preview,
			Status:        status,
			DurationMS:    dur,
			Artifacts:     artifacts,
			Metadata:      meta,
		})
		return out, domain.AgentToolCall{
			Tool:          name,
			ArgsSummary:   argsSummary,
			ResultPreview: preview,
			Status:        status,
			DurationMS:    dur,
		}
	}
}

func summarizeToolOutput(name string, args map[string]any, out string, isErr bool) string {
	action, _ := args["action"].(string)
	head := name
	if action != "" {
		head = name + ":" + action
	}
	if isErr {
		return head + " → error: " + truncateRunes(out, 140)
	}
	var obj map[string]any
	if json.Unmarshal([]byte(out), &obj) == nil {
		if crit, ok := obj["critique"].(map[string]any); ok {
			if comp, ok := crit["composite"].(float64); ok {
				issCount := 0
				if issues, ok := crit["issues"].([]any); ok {
					issCount = len(issues)
				}
				return fmt.Sprintf("%s → score %.1f/10 (%d issues)", head, comp, issCount)
			}
		}
		if before, ok := obj["before_score"].(float64); ok {
			after, _ := obj["after_score"].(float64)
			fixes := 0
			if af, ok := obj["applied_fixes"].([]any); ok {
				fixes = len(af)
			}
			return fmt.Sprintf("%s → fixed %d issue(s), %.1f → %.1f", head, fixes, before, after)
		}
		if diag, ok := obj["diagnostics"].(map[string]any); ok {
			nc, _ := diag["node_count"].(float64)
			ov, _ := diag["overlap_count"].(float64)
			return fmt.Sprintf("%s → %d nodes, %d overlaps", head, int(nc), int(ov))
		}
		if tot, ok := obj["total"].(float64); ok {
			return fmt.Sprintf("%s → %d item(s)", head, int(tot))
		}
	}
	return head + " → " + truncateRunes(out, 120)
}

var uncheckedTaskLineRe = regexp.MustCompile(`(?m)^\s*[-*]\s+\[\s\]\s+(.+)$`)
var checkedTaskLineRe = regexp.MustCompile(`(?m)^\s*[-*]\s+\[[xX]\]\s+(.+)$`)
var markdownHeadingRe = regexp.MustCompile(`(?m)^#{1,3}\s+(.+)$`)

// runNativeToolOrchestrator powers Weft's built-in Agent with REAL native tool calls,
// produced artifacts, and context-aware Approve-Before-Apply proposals even when no cloud LLM API key is configured.
func (m *Manager) runNativeToolOrchestrator(
	ctx context.Context,
	approvalMode ApprovalMode,
	locale, userPrompt string,
	assets []domain.Asset,
	proj *domain.CreatorProject,
	wctx *apitypes.WorkspaceContextDTO,
	emit func(StreamChunk),
) (string, []domain.AgentProposal, []domain.AgentToolCall) {
	words := wordsFor(locale)
	low := strings.ToLower(userPrompt)
	var calls []domain.AgentToolCall
	var proposals []domain.AgentProposal
	var b strings.Builder
	blocked := false

	toolCtx, collectIntercepted := gateContext(ctx, approvalMode)

	callTool := func(name string, args map[string]any) (map[string]any, string, bool) {
		if toolCtx.Err() != nil {
			return nil, "", true
		}
		raw, _ := json.Marshal(args)
		out, rec := m.invokeAndTraceTool(toolCtx, name, raw, emit)
		calls = append(calls, rec)
		var parsed map[string]any
		_ = json.Unmarshal([]byte(out), &parsed)
		blocked = blocked || rec.Status == toolStatusDenied
		return parsed, out, rec.Status == "error"
	}
	// A refused write is not a result: the reply must not say it happened.
	refused := func(data map[string]any) bool { return data["status"] == StatusBlockedReadOnly }

	handledFocus := false

	// 1. Prototype Studio focus or explicit prototype intent
	protoID := ""
	screenID := ""
	if wctx != nil {
		protoID = strings.TrimSpace(wctx.PrototypeID)
		screenID = strings.TrimSpace(wctx.ScreenID)
	}
	if protoID != "" {
		handledFocus = true
		obsData, _, isErr := callTool("weft_prototype_manage", map[string]any{
			"action":       "observe",
			"prototype_id": protoID,
			"screen_id":    screenID,
		})
		if !isErr && obsData != nil {
			title, _ := obsData["screen_title"].(string)
			sid, _ := obsData["screen_id"].(string)
			crit, _ := obsData["critique"].(map[string]any)
			score, _ := crit["composite"].(float64)
			issues, _ := crit["issues"].([]any)
			liveObs, _ := obsData["live_observation"].(map[string]any)
			queuedPins, _ := obsData["queued_annotations"].([]any)

			wantsDirectFix := containsAny(low, "autofix", "auto-fix", "自动修复", "立即修复", "修复问题", "fix issues", "heal")
			if wantsDirectFix && len(issues) > 0 {
				fixData, _, fixErr := callTool("weft_prototype_manage", map[string]any{
					"action":            "autofix",
					"prototype_id":      protoID,
					"screen_id":         sid,
					"apply_queued_pins": len(queuedPins) > 0,
				})
				if !fixErr && fixData != nil && !refused(fixData) {
					if st, _ := fixData["status"].(string); st == "queued_for_approval" {
						proposals = append(proposals, collectIntercepted()...)
						return words.waits(), proposals, calls
					}
					beforeScore, _ := fixData["before_score"].(float64)
					afterScore, _ := fixData["after_score"].(float64)
					applied, _ := fixData["applied_fixes"].([]any)
					rem, _ := fixData["remaining_issues"].([]any)
					return words.screenMended(title, beforeScore, afterScore, len(applied), len(rem)), proposals, calls
				}
			}

			b.WriteString(words.screenSeen(title, score, len(issues), len(queuedPins), liveObs))
			if len(issues) > 0 {
				proposals = append(proposals, domain.AgentProposal{
					ID:         "prop_" + store.NewULID(),
					Kind:       "prototype_autofix",
					Title:      fmt.Sprintf(words.say("修好「%s」里查出的 %d 处问题", "Mend what was found wrong in “%s” (%d)"), title, len(issues)),
					Summary:    words.say("改完是一个新版本，旧的留着。", "The result is a new version. The old one is kept."),
					TargetRef:  title,
					BeforeText: fmt.Sprintf("Score %.1f/10 · %d issues", score, len(issues)),
					AfterText:  words.say("新的一版", "A new version"),
					PatchPayload: map[string]any{
						"prototype_id":        protoID,
						"screen_id":           sid,
						"resolve_queued_pins": len(queuedPins) > 0,
					},
				})
			}
		}
	}

	// 2. Spatial Canvas focus or explicit canvas intent
	canvasBoardID := ""
	if wctx != nil && strings.TrimSpace(wctx.CanvasBoardID) != "" {
		canvasBoardID = strings.TrimSpace(wctx.CanvasBoardID)
	} else if !handledFocus && containsAny(low, "canvas", "画布", "白板", "排版", "重叠", "overlap", "arrange") {
		canvasBoardID = "default"
	}
	if canvasBoardID != "" && toolCtx.Err() == nil {
		handledFocus = true
		boardData, _, isErr := callTool("weft_canvas_manage", map[string]any{
			"action":   "get_board",
			"board_id": canvasBoardID,
		})
		if !isErr && boardData != nil {
			diag, _ := boardData["diagnostics"].(map[string]any)
			nodeCnt, _ := diag["node_count"].(float64)
			edgeCnt, _ := diag["edge_count"].(float64)
			ovCnt, _ := diag["overlap_count"].(float64)
			orpCnt, _ := diag["orphan_count"].(float64)
			b.WriteString(words.canvas(int(nodeCnt), int(edgeCnt), int(ovCnt), int(orpCnt)))
			if int(nodeCnt) > 0 && (int(ovCnt) > 0 || containsAny(low, "layout", "arrange", "tidy", "整理", "排版", "布局")) {
				proposals = append(proposals, domain.AgentProposal{
					ID:           "prop_" + store.NewULID(),
					Kind:         "canvas_auto_layout",
					Title:        words.say("把画布上的卡片摆整齐", "Tidy the cards on the canvas"),
					TargetRef:    "canvas:" + canvasBoardID,
					BeforeText:   fmt.Sprintf("%d overlaps", int(ovCnt)),
					AfterText:    words.say("没有叠在一起的", "Nothing overlaps"),
					PatchPayload: map[string]any{"board_id": canvasBoardID},
				})
			}
			if int(nodeCnt) > 0 && containsAny(low, "export", "project", "doc", "导出", "文档", "项目", "总结") {
				proposals = append(proposals, domain.AgentProposal{
					ID:           "prop_" + store.NewULID(),
					Kind:         "canvas_export_project",
					Title:        words.say("把画布写成一篇新文档", "Write the canvas into a new document"),
					TargetRef:    "canvas:" + canvasBoardID,
					BeforeText:   fmt.Sprintf("%d spatial cards", int(nodeCnt)),
					AfterText:    words.say("一篇新文档", "A new document"),
					PatchPayload: map[string]any{"board_id": canvasBoardID},
				})
			}
		}
	}

	// 3. Active Project / Build Doc focus (inspect, summarize, or edit/append)
	if proj != nil && toolCtx.Err() == nil {
		handledFocus = true
		projData, _, projErr := callTool("weft_project_manage", map[string]any{
			"action":     "get",
			"project_id": proj.ID,
		})
		docText := proj.MarkdownDoc
		if !projErr && projData != nil {
			if md, ok := projData["markdown_doc"].(string); ok && md != "" {
				docText = md
			}
		}
		unchecked := uncheckedTaskLineRe.FindAllStringSubmatch(docText, -1)
		checked := checkedTaskLineRe.FindAllStringSubmatch(docText, -1)
		headings := markdownHeadingRe.FindAllStringSubmatch(docText, -1)
		tasksData, _, _ := callTool("weft_task_manage", map[string]any{
			"action":     "list",
			"project_id": proj.ID,
		})
		taskTotal := 0
		if tasksData != nil {
			if t, ok := tasksData["total"].(float64); ok {
				taskTotal = int(t)
			}
		}

		wantsDocEdit := containsAny(low,
			"edit doc", "update doc", "append to doc", "add section", "append section", "write section",
			"编辑文档", "更新文档", "补充文档", "追加到文档", "写入文档", "添加章节", "补充章节",
		)
		if wantsDocEdit {
			appendText := extractPromptPayload(userPrompt,
				"编辑文档", "更新文档", "补充文档", "追加到文档", "写入文档", "添加章节", "补充章节",
				"edit doc", "update doc", "append to doc", "add section", "append section", "write section",
			)
			if appendText == "" {
				appendText = words.say("## 接下来\n\n- [ ] 对一遍目标和怎样算完成\n", "## Next steps\n\n- [ ] Go over the goals and what counts as done\n")
			} else if !strings.HasPrefix(appendText, "#") && !strings.HasPrefix(appendText, "-") {
				appendText = words.say("## 补充\n\n", "## Added\n\n") + appendText + "\n"
			}
			patchRes, _, patchErr := callTool("weft_project_manage", map[string]any{
				"action":     "patch_doc",
				"project_id": proj.ID,
				"append_md":  appendText,
				"reason":     "agent_native_edit",
			})
			if !patchErr && patchRes != nil && !refused(patchRes) {
				if st, _ := patchRes["status"].(string); st == "queued_for_approval" {
					b.WriteString(words.waits() + "\n")
				} else {
					b.WriteString(words.docAdded(proj.Title))
				}
			}
		}

		b.WriteString(words.doc(proj, docText, len(checked), len(unchecked), taskTotal, headings))
		if len(unchecked) > 0 {
			proposals = append(proposals, domain.AgentProposal{
				ID:           "prop_" + store.NewULID(),
				Kind:         "project_sync_checklist",
				Title:        fmt.Sprintf(words.say("把「%s」里没做完的清单变成任务（%d 条）", "Turn the open checklist of “%s” into tasks (%d)"), proj.Title, len(unchecked)),
				TargetRef:    proj.Title,
				BeforeText:   fmt.Sprintf("%d markdown checklist items", len(unchecked)),
				AfterText:    words.say("在任务里", "On your task list"),
				PatchPayload: map[string]any{"project_id": proj.ID, "sync_back": true},
			})
		}
		if containsAny(low, "prototype", "screen", "mockup", "wireframe", "原型", "页面", "界面", "可交互") {
			proposals = append(proposals, domain.AgentProposal{
				ID:           "prop_" + store.NewULID(),
				Kind:         "project_to_prototype",
				Title:        fmt.Sprintf(words.say("照「%s」做一个能点的原型", "Make a clickable prototype from “%s”"), proj.Title),
				TargetRef:    proj.Title,
				BeforeText:   words.say("一篇文档", "A document"),
				AfterText:    words.say("每一章一个界面", "One screen for each part"),
				PatchPayload: map[string]any{"project_id": proj.ID, "device_type": "desktop"},
			})
		}
	}

	// 4. Unified Vault & Workspace Search intent
	if toolCtx.Err() == nil && containsAny(low, "search", "find ", "lookup", "搜索", "查找", "检索", "搜一下") {
		handledFocus = true
		query := extractPromptPayload(userPrompt,
			"搜索素材", "搜索项目", "搜索工作台", "搜一下", "搜索", "查找", "检索",
			"search vault for", "search vault", "search for", "search", "find in vault", "find", "lookup",
		)
		if query == "" {
			query = strings.TrimSpace(userPrompt)
		}
		searchData, _, isErr := callTool("weft_search", map[string]any{
			"q":     query,
			"scope": "all",
			"limit": 10,
		})
		if !isErr && searchData != nil {
			hits, _ := searchData["hits"].([]any)
			if b.Len() > 0 {
				b.WriteString("\n")
			}
			b.WriteString(words.found(query, len(hits)))
			if len(hits) > 0 {
				for i, rawHit := range hits {
					if i >= 8 {
						break
					}
					hit, ok := rawHit.(map[string]any)
					if !ok {
						continue
					}
					kind := strFromMap(hit, "entity_kind")
					id := strFromMap(hit, "id")
					title := firstNonEmpty(strFromMap(hit, "title"), id)
					snippet := truncateRunes(strFromMap(hit, "snippet"), 90)
					schemeKind := kind
					if schemeKind == "" {
						schemeKind = "asset"
					}
					line := fmt.Sprintf("- @[%s](weft://%s/%s)", assetLinkTitle(title), schemeKind, id)
					if snippet != "" {
						line += " · " + snippet
					}
					b.WriteString(line + "\n")
				}
			}
		}
	}

	// 5. Explicit folder / collection creation intent (REAL native tool execution + folder artifact)
	if toolCtx.Err() == nil && containsAny(low, "创建文件夹", "新建文件夹", "建个文件夹", "创建分组", "新建目录", "create folder", "new folder", "make folder", "create collection") {
		handledFocus = true
		folderName := extractPromptPayload(userPrompt,
			"创建文件夹", "新建文件夹", "建个文件夹", "创建分组", "新建目录",
			"create folder", "new folder", "make folder", "create collection",
		)
		if folderName == "" {
			folderName = words.say("新文件夹", "New folder")
		}
		folderName = truncateRunes(folderName, 64)
		colData, _, colErr := callTool("weft_collection_manage", map[string]any{
			"action": "create",
			"kind":   "folder",
			"name":   folderName,
		})
		if !colErr && colData != nil && !refused(colData) {
			if b.Len() > 0 {
				b.WriteString("\n")
			}
			if st, _ := colData["status"].(string); st == "queued_for_approval" {
				b.WriteString(words.waits())
			} else {
				b.WriteString(words.folderMade(folderName))
			}
		}
	}

	// 6. Explicit task creation intent (REAL native tool execution + task artifact, review-gated in confirm_all mode)
	if toolCtx.Err() == nil && containsAny(low, "创建任务", "新建任务", "加个任务", "create task", "add task", "new task") {
		handledFocus = true
		taskTitle := extractPromptPayload(userPrompt,
			"创建任务", "新建任务", "加个任务", "create task", "add task", "new task",
		)
		if taskTitle == "" {
			taskTitle = words.say("新任务", "New task")
		}
		taskTitle = truncateRunes(taskTitle, 72)
		args := map[string]any{
			"action":   "create",
			"title":    taskTitle,
			"priority": "medium",
			"status":   "todo",
		}
		if proj != nil {
			args["project_id"] = proj.ID
		}
		tkData, _, tkErr := callTool("weft_task_manage", args)
		if !tkErr && tkData != nil && !refused(tkData) {
			if b.Len() > 0 {
				b.WriteString("\n")
			}
			if st, _ := tkData["status"].(string); st == "queued_for_approval" {
				b.WriteString(words.waits())
			} else {
				b.WriteString(words.taskMade(taskTitle))
			}
		}
	}

	// 7. Standalone prototype creation intent (when not synthesizing from an active Build project)
	if toolCtx.Err() == nil && proj == nil && protoID == "" && containsAny(low, "创建原型", "新建原型", "create prototype", "new prototype") {
		handledFocus = true
		protoTitle := extractPromptPayload(userPrompt,
			"创建原型", "新建原型", "create prototype", "new prototype",
		)
		if protoTitle == "" {
			protoTitle = words.say("新原型", "New prototype")
		}
		protoTitle = truncateRunes(protoTitle, 72)
		protoData, _, pErr := callTool("weft_prototype_manage", map[string]any{
			"action":      "create",
			"title":       protoTitle,
			"device_type": "desktop",
			"locale":      locale,
		})
		if !pErr && protoData != nil && !refused(protoData) {
			if b.Len() > 0 {
				b.WriteString("\n")
			}
			b.WriteString(words.prototypeMade(protoTitle))
		}
	}

	// 8. General workspace snapshot & overview if no specific focus or user asked for workspace overview
	if toolCtx.Err() == nil && (!handledFocus || containsAny(low, "workspace", "overview", "insights", "工作台", "全局", "概览", "现状", "统计")) {
		snapArgs := map[string]any{}
		if proj != nil {
			snapArgs["project_id"] = proj.ID
		}
		if protoID != "" {
			snapArgs["prototype_id"] = protoID
		}
		snap, _, isErr := callTool("weft_workspace_snapshot", snapArgs)
		if !isErr && snap != nil {
			vaultInfo, _ := snap["vault"].(map[string]any)
			projInfo, _ := snap["projects"].(map[string]any)
			protoInfo, _ := snap["prototypes"].(map[string]any)
			taskInfo, _ := snap["tasks"].(map[string]any)
			totalAssets, _ := vaultInfo["total_assets"].(float64)
			untagged, _ := vaultInfo["untagged_count"].(float64)
			projTotal, _ := projInfo["total"].(float64)
			protoTotal, _ := protoInfo["total"].(float64)
			openTasks, _ := taskInfo["open_count"].(float64)
			if b.Len() > 0 {
				b.WriteString("\n")
			}
			b.WriteString(words.overview(int(totalAssets), int(untagged), int(projTotal), int(protoTotal), int(openTasks)))
		}
		if len(assets) > 0 {
			b.WriteString("\n")
			for _, a := range assets {
				b.WriteString(fmt.Sprintf("- @[%s](weft://asset/%s) · %s\n", assetLinkTitle(a.Title), a.ID, cleanAssetSummaryForAgent(a, locale)))
			}
		}
	}

	if intercepted := collectIntercepted(); len(intercepted) > 0 {
		proposals = append(intercepted, proposals...)
	}
	if blocked {
		if b.Len() > 0 {
			b.WriteString("\n")
		}
		b.WriteString(words.readOnly())
	}

	if b.Len() == 0 {
		return synthesizeOfflineAgentReply(locale, assets), proposals, calls
	}
	return b.String(), proposals, calls
}

func extractPromptPayload(prompt string, prefixes ...string) string {
	trimmed := strings.TrimSpace(prompt)
	low := strings.ToLower(trimmed)
	for _, p := range prefixes {
		lp := strings.ToLower(p)
		if idx := strings.Index(low, lp); idx >= 0 {
			after := strings.TrimSpace(trimmed[idx+len(p):])
			after = strings.TrimLeft(after, ":：-—\"'“”「」 ")
			after = strings.TrimRight(after, "\"'“”「」 ")
			if after != "" {
				return after
			}
		}
	}
	return ""
}

func containsAny(s string, subs ...string) bool {
	for _, sub := range subs {
		if strings.Contains(s, sub) {
			return true
		}
	}
	return false
}
