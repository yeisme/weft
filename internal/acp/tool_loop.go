package acp

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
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
// multimodal Vision image mounting, and Approve-Before-Apply write gating.
func (m *Manager) runBYOKToolLoop(ctx context.Context, ps []store.ProviderRecord, approvalMode ApprovalMode, system, prompt string, history []chatTurn, imgs []VisionImage, emit func(StreamChunk)) (string, bool, []domain.AgentProposal, []domain.AgentToolCall, error) {
	if m.tools == nil || len(ps) == 0 {
		return "", false, nil, nil, nil
	}
	provider := ps[0].AgentProvider
	apiKey, keyErr := m.creds.GetToken(ps[0].CredentialRef)
	if keyErr != nil || (apiKey == "" && provider.Kind != "openai_compatible") {
		return "", false, nil, nil, keyErr
	}

	reviewCtx, collectProposals := gateContext(ctx, approvalMode)
	schemas := m.tools.ListTools()
	switch provider.Kind {
	case "anthropic":
		reply, used, calls, runErr := m.runAnthropicToolLoop(reviewCtx, provider, apiKey, system, prompt, history, imgs, schemas, emit)
		return reply, used, collectProposals(), calls, runErr
	case "gemini":
		reply, used, calls, runErr := m.runGeminiToolLoop(reviewCtx, provider, apiKey, system, prompt, history, imgs, schemas, emit)
		return reply, used, collectProposals(), calls, runErr
	}

	openAITools := make([]map[string]any, 0, len(schemas))
	for _, sc := range schemas {
		openAITools = append(openAITools, map[string]any{
			"type": "function",
			"function": map[string]any{
				"name":        sc.Name,
				"description": sc.Description,
				"parameters":  sc.InputSchema,
			},
		})
	}

	messages := make([]map[string]any, 0, len(history)+2)
	messages = append(messages, map[string]any{"role": "system", "content": system})
	for _, h := range history {
		messages = append(messages, map[string]any{"role": h.Role, "content": h.Content})
	}
	messages = append(messages, map[string]any{"role": "user", "content": buildOpenAIUserContent(prompt, imgs)})

	client := http.Client{Timeout: 90 * time.Second}
	if m.httpClient != nil {
		client = *m.httpClient
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }

	var recordedCalls []domain.AgentToolCall
	const maxRounds = 40
	deadline := time.Now().Add(20 * time.Minute)

	for round := 0; round < maxRounds; round++ {
		if time.Now().After(deadline) {
			break
		}
		if reviewCtx.Err() != nil {
			return "", true, collectProposals(), recordedCalls, reviewCtx.Err()
		}
		if round > 0 {
			emit(StreamChunk{Kind: "phase", Phase: PhaseThinking, StepID: "thinking", StepLabel: "Analyzing tool results"})
		}
		reqBody := map[string]any{
			"model":       provider.DefaultModel,
			"messages":    messages,
			"tools":       openAITools,
			"tool_choice": "auto",
			"stream":      true,
		}
		raw, err := json.Marshal(reqBody)
		if err != nil {
			return "", false, collectProposals(), recordedCalls, err
		}
		httpReq, err := http.NewRequestWithContext(reviewCtx, http.MethodPost, provider.BaseURL+"/chat/completions", bytes.NewReader(raw))
		if err != nil {
			return "", false, collectProposals(), recordedCalls, err
		}
		httpReq.Header.Set("Content-Type", "application/json")
		httpReq.Header.Set("Accept", "text/event-stream, application/json")
		if apiKey != "" {
			httpReq.Header.Set("Authorization", "Bearer "+apiKey)
		}
		resp, err := client.Do(httpReq)
		if err != nil {
			if reviewCtx.Err() != nil {
				return "", true, collectProposals(), recordedCalls, reviewCtx.Err()
			}
			if round == 0 {
				return "", false, nil, nil, nil
			}
			return "", true, collectProposals(), recordedCalls, err
		}

		if resp.StatusCode/100 != 2 {
			resp.Body.Close()
			// If first call rejected multimodal or `tools` parameter, fall back gracefully.
			if round == 0 {
				return "", false, nil, nil, nil
			}
			return "", true, collectProposals(), recordedCalls, errors.New("model provider rejected tool-loop step")
		}

		type openAIToolCall struct {
			ID       string `json:"id"`
			Type     string `json:"type"`
			Function struct {
				Name      string `json:"name"`
				Arguments string `json:"arguments"`
			} `json:"function"`
		}
		var msgContent string
		var msgToolCalls []openAIToolCall
		streamedText := false

		if strings.Contains(strings.ToLower(resp.Header.Get("Content-Type")), "text/event-stream") {
			var contentBuf strings.Builder
			tcByIndex := map[int]*openAIToolCall{}
			maxIdx := -1
			scanner := bufio.NewScanner(io.LimitReader(resp.Body, 8<<20))
			scanner.Buffer(make([]byte, 0, 64*1024), 1<<20)
			for scanner.Scan() {
				if reviewCtx.Err() != nil {
					resp.Body.Close()
					return contentBuf.String(), true, collectProposals(), recordedCalls, reviewCtx.Err()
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
				}
				if json.Unmarshal([]byte(payload), &ev) != nil || len(ev.Choices) == 0 {
					continue
				}
				d := ev.Choices[0].Delta
				if d.Content != "" {
					delta := d.Content
					if apiKey != "" {
						delta = strings.ReplaceAll(delta, apiKey, "[REDACTED]")
					}
					contentBuf.WriteString(delta)
					emit(StreamChunk{Kind: "text", Content: delta})
					streamedText = true
				}
				for _, dtc := range d.ToolCalls {
					idx := dtc.Index
					if idx < 0 {
						idx = 0
					}
					entry, ok := tcByIndex[idx]
					if !ok {
						entry = &openAIToolCall{Type: "function"}
						tcByIndex[idx] = entry
					}
					if idx > maxIdx {
						maxIdx = idx
					}
					if dtc.ID != "" {
						entry.ID = dtc.ID
					}
					if dtc.Type != "" {
						entry.Type = dtc.Type
					}
					if dtc.Function.Name != "" {
						entry.Function.Name += dtc.Function.Name
					}
					if dtc.Function.Arguments != "" {
						entry.Function.Arguments += dtc.Function.Arguments
					}
				}
			}
			resp.Body.Close()
			msgContent = contentBuf.String()
			for idx := 0; idx <= maxIdx; idx++ {
				if tc, ok := tcByIndex[idx]; ok && strings.TrimSpace(tc.Function.Name) != "" {
					if tc.ID == "" {
						tc.ID = fmt.Sprintf("call_%d_%d", round, idx)
					}
					msgToolCalls = append(msgToolCalls, *tc)
				}
			}
		} else {
			bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
			resp.Body.Close()
			var parsed struct {
				Choices []struct {
					Message struct {
						Role      string           `json:"role"`
						Content   string           `json:"content"`
						ToolCalls []openAIToolCall `json:"tool_calls"`
					} `json:"message"`
				} `json:"choices"`
			}
			if err := json.Unmarshal(bodyBytes, &parsed); err != nil || len(parsed.Choices) == 0 {
				if round == 0 {
					return "", false, nil, nil, nil
				}
				return "", true, collectProposals(), recordedCalls, errors.New("invalid tool-loop response")
			}
			msgContent = parsed.Choices[0].Message.Content
			msgToolCalls = parsed.Choices[0].Message.ToolCalls
		}

		if len(msgToolCalls) == 0 {
			reply := strings.TrimSpace(msgContent)
			if apiKey != "" {
				reply = strings.ReplaceAll(reply, apiKey, "[REDACTED]")
			}
			if reply == "" {
				return "", true, collectProposals(), recordedCalls, errors.New("empty tool-loop reply")
			}
			if !streamedText {
				emit(StreamChunk{Kind: "text", Content: reply})
			}
			return reply, true, collectProposals(), recordedCalls, nil
		}

		assistantEntry := map[string]any{
			"role":       "assistant",
			"content":    msgContent,
			"tool_calls": msgToolCalls,
		}
		messages = append(messages, assistantEntry)

		for _, tc := range msgToolCalls {
			rawArgs := json.RawMessage(strings.TrimSpace(tc.Function.Arguments))
			if len(rawArgs) == 0 {
				rawArgs = json.RawMessage(`{}`)
			}
			out, callRec := m.invokeAndTraceTool(reviewCtx, tc.Function.Name, rawArgs, emit)
			recordedCalls = append(recordedCalls, callRec)

			toolContent := out
			if len(toolContent) > 6000 {
				toolContent = toolContent[:6000] + "\n...[truncated]"
			}
			messages = append(messages, map[string]any{
				"role":         "tool",
				"tool_call_id": tc.ID,
				"content":      toolContent,
			})
		}
	}

	// Safety net if all rounds ended on tool calls
	fallbackText := toolLimitSummary(system)
	emit(StreamChunk{Kind: "text", Content: fallbackText})
	return fallbackText, true, collectProposals(), recordedCalls, nil
}

func (m *Manager) invokeAndTraceTool(ctx context.Context, name string, rawArgs json.RawMessage, emit func(StreamChunk)) (string, domain.AgentToolCall) {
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
	isZH := isChineseLocale(locale)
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
			mode, _ := crit["mode"].(string)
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
						if isZH {
							b.WriteString(fmt.Sprintf("### 已生成原型「%s」自动修复待审批提案\n\n请在下方确认应用。\n", title))
						} else {
							b.WriteString(fmt.Sprintf("### Queued Auto-Fix Proposal for Screen %q\n\nApprove below to apply the revision.\n", title))
						}
						return b.String(), proposals, calls
					}
					beforeScore, _ := fixData["before_score"].(float64)
					afterScore, _ := fixData["after_score"].(float64)
					applied, _ := fixData["applied_fixes"].([]any)
					rem, _ := fixData["remaining_issues"].([]any)
					if isZH {
						b.WriteString(fmt.Sprintf("### 原型页面「%s」已完成自动修复并复验\n\n", title))
						b.WriteString(fmt.Sprintf("- **质量评分**：`%.1f` → **`%.1f / 10`**（已应用 %d 项修复，剩余 %d 项）\n", beforeScore, afterScore, len(applied), len(rem)))
						for _, fx := range applied {
							b.WriteString(fmt.Sprintf("  - %v\n", fx))
						}
						b.WriteString("\n> 已保存为新的可回退版本，可在右侧「代码 → 版本历史」中随时一键恢复。\n")
					} else {
						b.WriteString(fmt.Sprintf("### Prototype Screen %q Auto-Fixed & Re-Verified\n\n", title))
						b.WriteString(fmt.Sprintf("- **Quality Score**: `%.1f` → **`%.1f / 10`** (%d fixes applied, %d remaining)\n", beforeScore, afterScore, len(applied), len(rem)))
						for _, fx := range applied {
							b.WriteString(fmt.Sprintf("  - %v\n", fx))
						}
						b.WriteString("\n> Saved as a new non-destructive revision; restore any prior version from the Code tab.\n")
					}
					return b.String(), proposals, calls
				}
			}

			if isZH {
				b.WriteString(fmt.Sprintf("### 原型页面实时观察：%s\n\n", title))
				b.WriteString(fmt.Sprintf("- **综合评分**：`%.1f / 10`（模式：`%s`，发现 %d 项问题，待处理批注 %d 项）\n", score, mode, len(issues), len(queuedPins)))
			} else {
				b.WriteString(fmt.Sprintf("### Prototype Screen Observation: %s\n\n", title))
				b.WriteString(fmt.Sprintf("- **Composite Score**: `%.1f / 10` (mode: `%s`, %d findings, %d open pins)\n", score, mode, len(issues), len(queuedPins)))
			}
			if liveObs != nil {
				vw, _ := liveObs["viewport_width"].(float64)
				vh, _ := liveObs["viewport_height"].(float64)
				ov, _ := liveObs["horizontal_overflow"].(bool)
				rErrs, _ := liveObs["runtime_errors"].([]any)
				bImgs, _ := liveObs["broken_images"].([]any)
				if isZH {
					b.WriteString(fmt.Sprintf("- **实时 DOM 状态**：视口 `%dx%d`，JS 错误 `%d`，横向溢出 `%v`，失效图片 `%d`\n", int(vw), int(vh), len(rErrs), ov, len(bImgs)))
				} else {
					b.WriteString(fmt.Sprintf("- **Live DOM Telemetry**: viewport `%dx%d`, JS errors `%d`, horizontal overflow `%v`, broken images `%d`\n", int(vw), int(vh), len(rErrs), ov, len(bImgs)))
				}
			}
			for i, rawIss := range issues {
				if i >= 6 {
					break
				}
				if iss, ok := rawIss.(map[string]any); ok {
					b.WriteString(fmt.Sprintf("  - **[%v]** %v\n", iss["axis"], iss["message"]))
				}
			}
			if len(issues) > 0 {
				propTitle := fmt.Sprintf("Auto-fix %d issue(s) on screen %q", len(issues), title)
				propSummary := fmt.Sprintf("Apply deterministic security/a11y/token/layout fixes (current score %.1f/10)", score)
				if isZH {
					propTitle = fmt.Sprintf("自动修复页面「%s」的 %d 项问题", title, len(issues))
					propSummary = fmt.Sprintf("一键修复外链、无障碍、Design Token 与布局问题（当前 %.1f/10，生成新版本可回退）", score)
				}
				proposals = append(proposals, domain.AgentProposal{
					ID:         "prop_" + store.NewULID(),
					Kind:       "prototype_autofix",
					Title:      propTitle,
					Summary:    propSummary,
					TargetRef:  title,
					BeforeText: fmt.Sprintf("Score %.1f/10 · %d issues", score, len(issues)),
					AfterText:  "Auto-fixed & re-verified revision",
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
			if isZH {
				b.WriteString(fmt.Sprintf("### 空间画布诊断（`%s`）\n\n", canvasBoardID))
				b.WriteString(fmt.Sprintf("- 节点总数：**%d** · 连线：**%d** · 重叠节点对：**%d** · 孤立节点：**%d**\n", int(nodeCnt), int(edgeCnt), int(ovCnt), int(orpCnt)))
			} else {
				b.WriteString(fmt.Sprintf("### Spatial Canvas Diagnostics (`%s`)\n\n", canvasBoardID))
				b.WriteString(fmt.Sprintf("- Nodes: **%d** · Edges: **%d** · Overlapping pairs: **%d** · Unconnected nodes: **%d**\n", int(nodeCnt), int(edgeCnt), int(ovCnt), int(orpCnt)))
			}
			if int(nodeCnt) > 0 && (int(ovCnt) > 0 || containsAny(low, "layout", "arrange", "tidy", "整理", "排版", "布局")) {
				pTitle := fmt.Sprintf("Auto-layout Canvas board %q", canvasBoardID)
				pSummary := fmt.Sprintf("Resolve %d overlapping node pair(s) across %d cards", int(ovCnt), int(nodeCnt))
				if isZH {
					pTitle = fmt.Sprintf("自动整理画布「%s」布局", canvasBoardID)
					pSummary = fmt.Sprintf("重新排布 %d 个节点，消除 %d 处卡片重叠", int(nodeCnt), int(ovCnt))
				}
				proposals = append(proposals, domain.AgentProposal{
					ID:           "prop_" + store.NewULID(),
					Kind:         "canvas_auto_layout",
					Title:        pTitle,
					Summary:      pSummary,
					TargetRef:    "canvas:" + canvasBoardID,
					BeforeText:   fmt.Sprintf("%d overlaps", int(ovCnt)),
					AfterText:    "0 overlaps (clean grid)",
					PatchPayload: map[string]any{"board_id": canvasBoardID},
				})
			}
			if int(nodeCnt) > 0 && containsAny(low, "export", "project", "doc", "导出", "文档", "项目", "总结") {
				pTitle := fmt.Sprintf("Synthesize Canvas %q into a Build Project", canvasBoardID)
				if isZH {
					pTitle = fmt.Sprintf("将画布「%s」汇总生成项目文档", canvasBoardID)
				}
				proposals = append(proposals, domain.AgentProposal{
					ID:           "prop_" + store.NewULID(),
					Kind:         "canvas_export_project",
					Title:        pTitle,
					Summary:      fmt.Sprintf("Export %d canvas cards and linked assets into a Build Markdown document", int(nodeCnt)),
					TargetRef:    "canvas:" + canvasBoardID,
					BeforeText:   fmt.Sprintf("%d spatial cards", int(nodeCnt)),
					AfterText:    "New Build project",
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
				if isZH {
					appendText = "## 后续行动建议\n\n- [ ] 核对关键目标与验收标准\n"
				} else {
					appendText = "## Next Steps\n\n- [ ] Review key deliverables and acceptance criteria\n"
				}
			} else if !strings.HasPrefix(appendText, "#") && !strings.HasPrefix(appendText, "-") {
				if isZH {
					appendText = "## Agent 补充说明\n\n" + appendText + "\n"
				} else {
					appendText = "## Agent Notes\n\n" + appendText + "\n"
				}
			}
			patchRes, _, patchErr := callTool("weft_project_manage", map[string]any{
				"action":     "patch_doc",
				"project_id": proj.ID,
				"append_md":  appendText,
				"reason":     "agent_native_edit",
			})
			if !patchErr && patchRes != nil && !refused(patchRes) {
				if st, _ := patchRes["status"].(string); st == "queued_for_approval" {
					if isZH {
						b.WriteString(fmt.Sprintf("### 已生成项目文档「%s」的修改提案\n\n请在下方审阅并确认应用。\n\n", proj.Title))
					} else {
						b.WriteString(fmt.Sprintf("### Queued Edit Proposal for %q\n\nReview and approve the document update below.\n\n", proj.Title))
					}
				} else {
					revID, _ := patchRes["previous_revision_id"].(string)
					if isZH {
						b.WriteString(fmt.Sprintf("### 已更新项目文档：%s\n\n- 已追加内容并保存历史快照（`%s`），可随时在版本历史中回退。\n\n", proj.Title, firstNonEmpty(revID, "revision")))
					} else {
						b.WriteString(fmt.Sprintf("### Updated Build Document: %s\n\n- Appended the new section and preserved a rollback revision (`%s`).\n\n", proj.Title, firstNonEmpty(revID, "revision")))
					}
				}
			}
		}

		if isZH {
			b.WriteString(fmt.Sprintf("### 项目文档观察：%s\n\n", proj.Title))
			b.WriteString(fmt.Sprintf("- **阶段**：%s · **文档长度**：%d 字符 · **清单进度**：%d/%d · **关联素材**：%d 项 · **关联任务**：%d 项\n", localizeProjectStageZH(proj.Stage), len(docText), len(checked), len(checked)+len(unchecked), len(proj.Assets), taskTotal))
			if len(headings) > 0 {
				var hs []string
				for i, h := range headings {
					if i >= 6 {
						break
					}
					hs = append(hs, strings.TrimSpace(h[1]))
				}
				b.WriteString("- **文档结构**：" + strings.Join(hs, " → ") + "\n")
			}
			if len(unchecked) > 0 {
				b.WriteString(fmt.Sprintf("- 检测到文档内有 **%d** 条未完成 Markdown 清单项（`- [ ]`），可一键同步到任务看板。\n", len(unchecked)))
			}
		} else {
			b.WriteString(fmt.Sprintf("### Active Project Analysis: %s\n\n", proj.Title))
			b.WriteString(fmt.Sprintf("- **Stage**: `%s` · **Doc length**: %d chars · **Checklist**: %d/%d · **Linked assets**: %d · **Linked tasks**: %d\n", proj.Stage, len(docText), len(checked), len(checked)+len(unchecked), len(proj.Assets), taskTotal))
			if len(headings) > 0 {
				var hs []string
				for i, h := range headings {
					if i >= 6 {
						break
					}
					hs = append(hs, strings.TrimSpace(h[1]))
				}
				b.WriteString("- **Sections**: " + strings.Join(hs, " → ") + "\n")
			}
			if len(unchecked) > 0 {
				b.WriteString(fmt.Sprintf("- Detected **%d** unchecked Markdown checklist item(s) (`- [ ]`) ready to sync into Creator Tasks.\n", len(unchecked)))
			}
		}
		if len(unchecked) > 0 {
			pTitle := fmt.Sprintf("Sync %d checklist item(s) from %q to Tasks", len(unchecked), proj.Title)
			if isZH {
				pTitle = fmt.Sprintf("将「%s」中的 %d 条清单项同步为任务", proj.Title, len(unchecked))
			}
			proposals = append(proposals, domain.AgentProposal{
				ID:           "prop_" + store.NewULID(),
				Kind:         "project_sync_checklist",
				Title:        pTitle,
				Summary:      "Create/sync real Creator Tasks from Markdown checkboxes",
				TargetRef:    proj.Title,
				BeforeText:   fmt.Sprintf("%d markdown checklist items", len(unchecked)),
				AfterText:    "Synced to Tasks board",
				PatchPayload: map[string]any{"project_id": proj.ID, "sync_back": true},
			})
		}
		if containsAny(low, "prototype", "screen", "mockup", "wireframe", "原型", "页面", "界面", "可交互") {
			pTitle := fmt.Sprintf("Synthesize interactive Prototype from %q", proj.Title)
			pSummary := "Generate multi-screen navigable HTML prototype from this document's sections & linked assets"
			if isZH {
				pTitle = fmt.Sprintf("基于「%s」生成可交互多屏原型", proj.Title)
				pSummary = "按文档章节、清单与关联素材自动生成带流转连线和 Design Token 的可交互原型"
			}
			proposals = append(proposals, domain.AgentProposal{
				ID:           "prop_" + store.NewULID(),
				Kind:         "project_to_prototype",
				Title:        pTitle,
				Summary:      pSummary,
				TargetRef:    proj.Title,
				BeforeText:   fmt.Sprintf("Build doc (%d chars)", len(docText)),
				AfterText:    "Multi-screen Prototype",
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
			if isZH {
				b.WriteString(fmt.Sprintf("### 跨工作台检索结果：「%s」（共 %d 项）\n\n", query, len(hits)))
			} else {
				b.WriteString(fmt.Sprintf("### Vault & Workspace Search: %q (%d hits)\n\n", query, len(hits)))
			}
			if len(hits) == 0 {
				if isZH {
					b.WriteString("- 未找到直接匹配的实体，可尝试缩短关键词或先采集相关素材。\n")
				} else {
					b.WriteString("- No matching entities found for that query.\n")
				}
			} else {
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
					line := fmt.Sprintf("- @[%s](weft://%s/%s) (`%s`)", assetLinkTitle(title), schemeKind, id, schemeKind)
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
			if isZH {
				folderName = "新建素材文件夹"
			} else {
				folderName = "New Folder"
			}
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
				if isZH {
					b.WriteString(fmt.Sprintf("### 已生成创建文件夹提案：「%s」\n\n请在下方确认应用。\n", folderName))
				} else {
					b.WriteString(fmt.Sprintf("### Queued Folder Creation Proposal: %q\n\nApprove below to create this folder.\n", folderName))
				}
			} else {
				colID := strFromMap(colData, "id")
				if isZH {
					b.WriteString(fmt.Sprintf("### 已创建文件夹：「%s」\n\n- 文件夹 ID：`%s`（已同步到左侧素材库目录）\n", folderName, colID))
				} else {
					b.WriteString(fmt.Sprintf("### Created Folder: %q\n\n- Folder ID: `%s` (synced to your Library sidebar)\n", folderName, colID))
				}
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
			taskTitle = "Follow-up creator action"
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
				if isZH {
					b.WriteString(fmt.Sprintf("### 已生成创建任务提案：「%s」\n\n请在下方确认应用。\n", taskTitle))
				} else {
					b.WriteString(fmt.Sprintf("### Queued Task Creation Proposal: %q\n\nApprove below to add this task.\n", taskTitle))
				}
			} else {
				tkID := strFromMap(tkData, "id")
				if isZH {
					b.WriteString(fmt.Sprintf("### 已创建任务：「%s」\n\n- 任务 ID：`%s` · 状态：`todo` · 优先级：`medium`\n", taskTitle, tkID))
				} else {
					b.WriteString(fmt.Sprintf("### Created Task: %q\n\n- Task ID: `%s` · Status: `todo` · Priority: `medium`\n", taskTitle, tkID))
				}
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
			if isZH {
				protoTitle = "新建交互原型"
			} else {
				protoTitle = "Interactive Prototype"
			}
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
			pid := strFromMap(protoData, "id")
			if isZH {
				b.WriteString(fmt.Sprintf("### 已创建原型：「%s」\n\n- 原型 ID：`%s`（点击下方产物标签直接进入原型工作台）\n", protoTitle, pid))
			} else {
				b.WriteString(fmt.Sprintf("### Created Prototype: %q\n\n- Prototype ID: `%s` (click the artifact chip below to open Prototype Studio)\n", protoTitle, pid))
			}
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
			if isZH {
				b.WriteString("### 当前工作台实时全景\n\n")
				b.WriteString(fmt.Sprintf("- **素材库**：%d 项素材（%d 项待打标）\n- **项目文档**：%d 个 · **原型工作台**：%d 个 · **待办任务**：%d 项\n", int(totalAssets), int(untagged), int(projTotal), int(protoTotal), int(openTasks)))
			} else {
				b.WriteString("### Live Workspace Snapshot\n\n")
				b.WriteString(fmt.Sprintf("- **Vault**: %d assets (%d untagged)\n- **Projects**: %d · **Prototypes**: %d · **Open Tasks**: %d\n", int(totalAssets), int(untagged), int(projTotal), int(protoTotal), int(openTasks)))
			}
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
		if isZH {
			b.WriteString("> 当前 Agent 为只读模式，改动没有执行。需要改动时，请把它切换为「审阅」或「协作」。\n")
		} else {
			b.WriteString("> This agent is read-only, so nothing was changed. Switch it to Review or Collaborate to make changes.\n")
		}
	}

	if b.Len() == 0 {
		return synthesizeOfflineAgentReply(locale, userPrompt, assets, proj), proposals, calls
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
