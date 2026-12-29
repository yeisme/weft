package acp

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

// CompareAssets bypasses prompt routing, provider discovery, context expansion and
// external tool enumeration. The native tool owns argument and visibility checks.
func (m *Manager) CompareAssets(ctx context.Context, args json.RawMessage) (domain.AgentSession, error) {
	var empty domain.AgentSession
	if m == nil || m.tools == nil || m.store == nil || m.store.ReadOnly() {
		return empty, domain.NewError(domain.ErrDaemonRequired, "writable agent service required")
	}
	var req struct {
		AssetIDs []string `json:"asset_ids"`
		Locale   string   `json:"locale"`
	}
	if json.Unmarshal(args, &req) != nil || (req.Locale != "en" && req.Locale != "zh-CN") {
		return empty, domain.NewError(domain.ErrInvalidArgument, "asset_ids and locale (zh-CN or en) required")
	}
	ag, err := m.store.GetACPAgent(ctx, "weft-byok")
	if err != nil {
		return empty, err
	}
	if !ag.Enabled || !ag.Builtin || ag.Kind != domain.AgentKindBYOK {
		return empty, domain.NewError(domain.ErrInvalidArgument, "built-in agent unavailable")
	}
	const tool = "weft_asset_compare"
	start := time.Now().UTC()
	out, failed := m.tools.CallTool(ctx, tool, args)
	end := time.Now().UTC()
	if failed {
		var failure struct {
			Error struct {
				Code domain.ErrorCode `json:"code"`
			} `json:"error"`
		}
		_ = json.Unmarshal([]byte(out), &failure)
		switch code := failure.Error.Code; code {
		case domain.ErrInvalidArgument, domain.ErrNotFound, domain.ErrPathDenied, domain.ErrDaemonRequired:
			return empty, domain.NewError(code, "cannot compare the selected assets")
		default:
			return empty, domain.NewError(domain.ErrInternal, "asset comparison failed")
		}
	}
	var card struct {
		Kind  string
		Title string
		Items []struct{ ID, Title string }
	}
	invalid := domain.NewError(domain.ErrInternal, "invalid comparison result")
	if json.Unmarshal([]byte(out), &card) != nil || card.Kind != "asset-compare" || card.Title == "" || len(card.Items) != len(req.AssetIDs) || len(card.Items) < 2 || len(card.Items) > 6 {
		return empty, invalid
	}
	for i, item := range card.Items {
		if item.ID != req.AssetIDs[i] {
			return empty, invalid
		}
	}
	if err := domain.ValidatePublicData(out); err != nil {
		return empty, err
	}
	// Compact to a single JSON line and escape backticks even inside metadata.
	safe, err := json.Marshal(json.RawMessage(out))
	if err != nil {
		return empty, invalid
	}
	reply := "```weft-ui\n" + strings.ReplaceAll(string(safe), "`", `\u0060`) + "\n```"
	prompt := fmt.Sprintf("Compare these %d assets.", len(card.Items))
	if req.Locale == "zh-CN" {
		prompt = fmt.Sprintf("对比这 %d 份素材。", len(card.Items))
	}
	// Make separate comparisons recognizable in session history. Use only the
	// same sanitized metadata that was included in the tool response.
	title := card.Title
	var labels []string
	for _, item := range card.Items[:2] {
		label := strings.FieldsFunc(item.Title, func(r rune) bool { return r == '<' || r == '>' || r == '`' })
		if len(label) > 0 {
			labels = append(labels, truncateRunes(label[0], 20))
		}
	}
	if len(labels) > 0 {
		title += " · " + strings.Join(labels, " / ")
	}
	sess := domain.AgentSession{
		ID: store.NewAgentSessionID(), AgentID: ag.ID, AgentSlug: ag.Slug,
		Title: title, Status: "completed", AssetIDs: req.AssetIDs, Locale: req.Locale,
		TargetHash: targetHash(ag, nil), CreatedAt: start, UpdatedAt: end,
	}
	call := domain.AgentToolCall{
		Tool: tool, Status: "ok", ArgsSummary: summarizeToolArgs(args),
		ResultPreview: card.Title, DurationMS: end.Sub(start).Milliseconds(),
	}
	run := domain.AgentRun{
		ID: "run_" + store.NewULID(), AgentID: ag.Slug, ContextKind: "agent_session", ContextRef: sess.ID,
		Prompt: prompt, Mode: "native_tools", Status: "ok", ResponseMarkdown: reply,
		ToolCalls: []domain.AgentToolCall{call}, DurationMS: call.DurationMS, CreatedAt: start, CompletedAt: end,
	}
	return m.store.SaveAssetComparison(ctx, sess, run)
}
