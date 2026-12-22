package mcpserver

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

func assetCompareSchema() ToolSchema {
	return ToolSchema{
		Name: ToolAssetCompare, ReadOnly: true,
		Description: "Compare 2–6 distinct Vault assets in input order. Returns a weft-ui asset-compare object with metadata and palette only.",
		InputSchema: map[string]any{
			"type": "object", "additionalProperties": false, "required": []string{"asset_ids"},
			"properties": map[string]any{
				"asset_ids": map[string]any{
					"type": "array", "minItems": 2, "maxItems": 6, "uniqueItems": true,
					"items": map[string]any{"type": "string", "minLength": 1, "maxLength": 64, "pattern": "^[A-Za-z0-9][A-Za-z0-9._-]*$"},
				},
				"locale": map[string]any{"type": "string", "enum": []string{"zh-CN", "en"}},
			},
		},
	}
}

// Keep this projection separate from Asset so new Vault fields cannot leak into UI or model context.
type compareItem struct {
	ID     string            `json:"id"`
	Title  string            `json:"title"`
	Media  string            `json:"media"`
	Stage  domain.AssetStage `json:"stage"`
	Rating int               `json:"rating"`
	Tags   []string          `json:"tags"`
	Size   int64             `json:"size,omitempty"`
	Width  int               `json:"width,omitempty"`
	Height int               `json:"height,omitempty"`
	Colors []string          `json:"colors,omitempty"`
}

func (s *Server) handleAssetCompare(ctx context.Context, rawArgs json.RawMessage) ToolResult {
	fail := func(err error) ToolResult {
		code := string(domain.ErrInternal)
		if apiErr, ok := domain.AsAPIError(err); ok {
			code = string(apiErr.Code)
		}
		s.auditLog(AuditEntry{Tool: ToolAssetCompare, Action: "denied", ErrorCode: code})
		return errorToolResult(err)
	}
	var args map[string]json.RawMessage
	var ids []string
	if json.Unmarshal(rawArgs, &args) != nil || json.Unmarshal(args["asset_ids"], &ids) != nil || len(ids) < 2 || len(ids) > 6 {
		return fail(domain.NewError(domain.ErrInvalidArgument, "asset_ids must contain 2–6 distinct IDs"))
	}
	delete(args, "asset_ids")
	locale := "zh-CN"
	if raw, ok := args["locale"]; ok {
		locale = ""
		if json.Unmarshal(raw, &locale) != nil || (locale != "zh-CN" && locale != "en") {
			return fail(domain.NewError(domain.ErrInvalidArgument, "locale must be zh-CN or en"))
		}
		delete(args, "locale")
	}
	if len(args) != 0 {
		return fail(domain.NewError(domain.ErrInvalidArgument, "unexpected comparison arguments"))
	}
	seen := make(map[string]bool)
	for _, id := range ids {
		if id != strings.TrimSpace(id) || !domain.ValidSlug(id) || domain.RedactSensitiveText(id) != id || seen[id] {
			return fail(domain.NewError(domain.ErrInvalidArgument, "invalid or duplicate asset ID"))
		}
		seen[id] = true
	}
	if s.store == nil {
		return fail(domain.NewError(domain.ErrDaemonRequired, "store unavailable"))
	}
	items := make([]compareItem, 0, len(ids))
	for _, id := range ids {
		// Skip the RAM index: sensitivity and soft deletion may have changed.
		a, err := s.store.GetAsset(ctx, id)
		if err != nil {
			return fail(err)
		}
		if !a.Sensitivity.Valid() || a.Sensitivity == domain.SensitivityRestricted {
			return fail(domain.NewError(domain.ErrPathDenied, "restricted asset cannot be read via MCP"))
		}
		items = append(items, projectCompareItem(a))
	}
	title := "素材对照"
	if locale == "en" {
		title = "Asset comparison"
	}
	s.auditLog(AuditEntry{Tool: ToolAssetCompare, Action: "allowed", Details: map[string]any{"count": len(items)}})
	return okToolResult(map[string]any{"kind": "asset-compare", "title": title, "items": items})
}

var (
	compareColor   = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
	comparePrivate = regexp.MustCompile(`(?i)(?:[a-z][a-z0-9+.-]*://|www\.|mailto:|\bdata:|~/|(?:^|\s)/\S|\b(?:[\w-]*token|api[_-]?key|password|[\w-]*secret|authorization|cookie)['" ]*\s*[:=]).*`)
)

func compareLabel(value string, limit int) string {
	value = strings.Join(strings.Fields(domain.RedactSensitiveText(value)), " ")
	value = strings.TrimSpace(comparePrivate.ReplaceAllString(value, ""))
	for i := range value {
		if limit == 0 {
			return value[:i]
		}
		limit--
	}
	return value
}

func projectCompareItem(a domain.Asset) compareItem {
	item := compareItem{ID: a.ID, Title: compareLabel(a.Title, 120), Stage: a.Stage, Rating: a.Rating, Tags: []string{}}
	for _, tag := range a.Tags {
		if label := compareLabel(tag.Key(), 48); label != "" {
			item.Tags = append(item.Tags, label)
			if len(item.Tags) == 8 {
				break
			}
		}
	}
	if b := a.Blob; b != nil {
		item.Media, item.Size, item.Width, item.Height = b.MediaKind, max(0, b.Size), max(0, b.Width), max(0, b.Height)
		for _, c := range b.Palette {
			if compareColor.MatchString(c) {
				item.Colors = append(item.Colors, c)
				if len(item.Colors) == 6 {
					break
				}
			}
		}
	}
	return item
}
