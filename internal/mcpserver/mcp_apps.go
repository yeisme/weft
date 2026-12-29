package mcpserver

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

const (
	MCPAppProtocol         = "yeisme.mcp-app.v1"
	MCPAppExtensionKey     = "io.modelcontextprotocol/ui"
	MCPAppExtensionVersion = "2026-01-26"
	MCPAppMIMEType         = "text/html;profile=mcp-app"
	MCPAppSandbox          = "allow-scripts"

	MCPAppURIPrototypeStagePrefix = "ui://weft/prototype-stage/"
	MCPAppURILibraryPicker        = "ui://weft/library-picker"
	MCPAppURIAssetComparePrefix   = "ui://weft/asset-compare/"
	MCPAppURIPlaybookSpecPrefix   = "ui://weft/playbook-spec/"

	maxFallbackThumbnails     = 4
	maxFallbackThumbnailBytes = 256 << 10
)

// MCPAppUICSP declares the strict loopback-only Content Security Policy for MCP Apps.
type MCPAppUICSP struct {
	DefaultSrc []string `json:"defaultSrc"`
	ScriptSrc  []string `json:"scriptSrc"`
	StyleSrc   []string `json:"styleSrc"`
	ImgSrc     []string `json:"imgSrc"`
	ConnectSrc []string `json:"connectSrc"`
	FrameSrc   []string `json:"frameSrc"`
}

// MCPAppUIMeta is attached under `_meta.ui` on MCP App resources, templates, and read responses.
type MCPAppUIMeta struct {
	Protocol       string      `json:"protocol"`
	Sandbox        string      `json:"sandbox"`
	CSP            MCPAppUICSP `json:"csp"`
	AllowedMethods []string    `json:"allowedMethods"`
}

// MCPAppDescriptor describes a Weft MCP App resource for both MCP discovery and HTTP preview reuse.
type MCPAppDescriptor struct {
	ID          string         `json:"id"`
	URI         string         `json:"uri"`
	URITemplate string         `json:"uriTemplate"`
	Name        string         `json:"name"`
	Description string         `json:"description"`
	MimeType    string         `json:"mimeType"`
	Meta        map[string]any `json:"_meta"`
}

// MCPAppThumbnail is a bounded image/palette summary returned in progressive fallback mode.
type MCPAppThumbnail struct {
	AssetID    string   `json:"asset_id"`
	Title      string   `json:"title"`
	MimeType   string   `json:"mime_type,omitempty"`
	Width      int      `json:"width,omitempty"`
	Height     int      `json:"height,omitempty"`
	SizeBytes  int64    `json:"size_bytes,omitempty"`
	DataBase64 string   `json:"data_base64,omitempty"`
	Colors     []string `json:"colors,omitempty"`
}

// MCPAppFallback provides structured text and bounded thumbnail summaries when a host
// does not support the io.modelcontextprotocol/ui extension.
type MCPAppFallback struct {
	Schema         string            `json:"schema"`
	URI            string            `json:"uri"`
	AppID          string            `json:"app_id"`
	TargetID       string            `json:"target_id,omitempty"`
	Title          string            `json:"title"`
	Summary        string            `json:"summary"`
	StructuredData map[string]any    `json:"structured_data"`
	Thumbnails     []MCPAppThumbnail `json:"thumbnails,omitempty"`
	Hint           string            `json:"hint"`
}

// MCPAppAllowedMethods returns the strict JSON-RPC 2.0 method allowlist for iframe->host bridge calls.
func MCPAppAllowedMethods() []string {
	return []string{
		"ui/report-ready",
		"ui/update-model-context",
		"ui/message",
		"ui/request-action",
	}
}

// IsAllowedMCPAppMethod reports whether a bridge JSON-RPC method is in the strict allowlist.
func IsAllowedMCPAppMethod(method string) bool {
	switch strings.TrimSpace(method) {
	case "ui/report-ready", "ui/update-model-context", "ui/message", "ui/request-action":
		return true
	default:
		return false
	}
}

// DefaultMCPAppUIMeta returns the canonical `_meta.ui` security envelope.
// It strictly enforces sandbox="allow-scripts" with zero allow-same-origin and zero external CDNs.
func DefaultMCPAppUIMeta() MCPAppUIMeta {
	return MCPAppUIMeta{
		Protocol: MCPAppProtocol,
		Sandbox:  MCPAppSandbox,
		CSP: MCPAppUICSP{
			DefaultSrc: []string{"'none'"},
			ScriptSrc:  []string{"'unsafe-inline'"},
			StyleSrc:   []string{"'unsafe-inline'"},
			ImgSrc:     []string{"data:", "http://127.0.0.1:*"},
			ConnectSrc: []string{"http://127.0.0.1:*"},
			FrameSrc:   []string{"'none'"},
		},
		AllowedMethods: MCPAppAllowedMethods(),
	}
}

// ListMCPApps returns the 4 Weft MCP App descriptors for MCP discovery and HTTP preview endpoints.
func ListMCPApps() []MCPAppDescriptor {
	meta := map[string]any{"ui": DefaultMCPAppUIMeta()}
	return []MCPAppDescriptor{
		{
			ID:          "prototype-stage",
			URI:         MCPAppURIPrototypeStagePrefix + "default",
			URITemplate: MCPAppURIPrototypeStagePrefix + "{id}",
			Name:        "Weft Prototype Stage",
			Description: "Shows a prototype as it runs: its screens, its states and its settings. Pressing a part of the screen tells the model which part is meant.",
			MimeType:    MCPAppMIMEType,
			Meta:        meta,
		},
		{
			ID:          "library-picker",
			URI:         MCPAppURILibraryPicker,
			URITemplate: MCPAppURILibraryPicker,
			Name:        "Weft Visual Library Picker",
			Description: "Shows the pictures of the library to choose from, by name and tag. What is chosen is told to the model as asset_ids.",
			MimeType:    MCPAppMIMEType,
			Meta:        meta,
		},
		{
			ID:          "asset-compare",
			URI:         MCPAppURIAssetComparePrefix + "default",
			URITemplate: MCPAppURIAssetComparePrefix + "{id}",
			Name:        "Weft Asset Compare",
			Description: "Shows 2–6 assets side by side with what differs between them, and tells the model which one is chosen.",
			MimeType:    MCPAppMIMEType,
			Meta:        meta,
		},
		{
			ID:          "playbook-spec",
			URI:         MCPAppURIPlaybookSpecPrefix + "default",
			URITemplate: MCPAppURIPlaybookSpecPrefix + "{id}",
			Name:        "Weft Playbook & DESIGN.md Specimen",
			Description: "Shows a design system by its colours and letters together with the patterns that are kept, and asks the model to build with it.",
			MimeType:    MCPAppMIMEType,
			Meta:        meta,
		},
	}
}

// ParseMCPAppURI validates and parses a Weft `ui://weft/...` URI into its app ID and target ID.
func ParseMCPAppURI(uri string) (appID, targetID string, ok bool) {
	u := strings.TrimSpace(uri)
	switch {
	case u == MCPAppURILibraryPicker:
		return "library-picker", "", true
	case strings.HasPrefix(u, MCPAppURIPrototypeStagePrefix):
		id := strings.TrimPrefix(u, MCPAppURIPrototypeStagePrefix)
		if !validMCPAppTargetID(id) {
			return "", "", false
		}
		return "prototype-stage", id, true
	case strings.HasPrefix(u, MCPAppURIAssetComparePrefix):
		id := strings.TrimPrefix(u, MCPAppURIAssetComparePrefix)
		if !validMCPAppCompareTarget(id) {
			return "", "", false
		}
		return "asset-compare", id, true
	case strings.HasPrefix(u, MCPAppURIPlaybookSpecPrefix):
		id := strings.TrimPrefix(u, MCPAppURIPlaybookSpecPrefix)
		if !validMCPAppTargetID(id) {
			return "", "", false
		}
		return "playbook-spec", id, true
	default:
		return "", "", false
	}
}

// IsMCPAppURI reports whether uri targets one of Weft's `ui://weft/...` MCP Apps.
func IsMCPAppURI(uri string) bool {
	_, _, ok := ParseMCPAppURI(uri)
	return ok
}

func validMCPAppTargetID(id string) bool {
	if id == "" || len(id) > 128 {
		return false
	}
	if strings.Contains(id, "/") || strings.Contains(id, "\\") || strings.Contains(id, "..") {
		return false
	}
	return domain.ValidSlug(id)
}

func validMCPAppCompareTarget(id string) bool {
	if id == "" || len(id) > 400 {
		return false
	}
	parts := strings.Split(id, ",")
	if len(parts) > 6 {
		return false
	}
	for _, p := range parts {
		if !validMCPAppTargetID(strings.TrimSpace(p)) {
			return false
		}
	}
	return true
}

// ListAllResourceTemplates returns standard weft:// templates plus the 4 ui:// MCP App templates
// enriched with `_meta.ui` security metadata.
func ListAllResourceTemplates() []any {
	base := ListResourceTemplates()
	out := make([]any, 0, len(base)+4)
	seen := make(map[string]bool, len(base)+4)
	appByTemplate := make(map[string]MCPAppDescriptor, 4)
	for _, app := range ListMCPApps() {
		appByTemplate[app.URITemplate] = app
	}
	for _, tpl := range base {
		seen[tpl.URITemplate] = true
		if app, ok := appByTemplate[tpl.URITemplate]; ok {
			out = append(out, map[string]any{
				"uriTemplate": app.URITemplate,
				"name":        app.Name,
				"description": app.Description,
				"mimeType":    app.MimeType,
				"_meta":       app.Meta,
			})
			continue
		}
		out = append(out, tpl)
	}
	for _, app := range ListMCPApps() {
		if seen[app.URITemplate] {
			continue
		}
		out = append(out, map[string]any{
			"uriTemplate": app.URITemplate,
			"name":        app.Name,
			"description": app.Description,
			"mimeType":    app.MimeType,
			"_meta":       app.Meta,
		})
	}
	return out
}

func (s *Server) listAllResources(ctx context.Context) []any {
	base := s.ListResources(ctx)
	apps := ListMCPApps()
	out := make([]any, 0, len(base)+len(apps))
	for _, r := range base {
		out = append(out, r)
	}
	for _, app := range apps {
		out = append(out, map[string]any{
			"uri":         app.URI,
			"name":        app.Name,
			"description": app.Description,
			"mimeType":    app.MimeType,
			"_meta":       app.Meta,
		})
	}
	return out
}

// ReadMCPAppResource renders an MCP App URI as an MCP resources/read payload with
// mimeType "text/html;profile=mcp-app" and `_meta.ui`.
func (s *Server) ReadMCPAppResource(ctx context.Context, uri string) (any, error) {
	htmlDoc, err := s.RenderMCPAppHTML(ctx, uri)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"contents": []any{
			map[string]any{
				"uri":      strings.TrimSpace(uri),
				"mimeType": MCPAppMIMEType,
				"text":     htmlDoc,
				"_meta":    map[string]any{"ui": DefaultMCPAppUIMeta()},
			},
		},
	}, nil
}

// RenderMCPAppHTML renders a standalone zero-CDN self-contained MCP App HTML document
// without requiring a live Server instance (convenient for HTTP preview routes).
func RenderMCPAppHTML(ctx context.Context, uri string) (string, error) {
	var nilSrv *Server
	return nilSrv.RenderMCPAppHTML(ctx, uri)
}

// RenderMCPAppHTML renders a zero-CDN self-contained HTML/CSS/JS MCP App document,
// optionally hydrated with sanitized data from the Server's store and index.
func (s *Server) RenderMCPAppHTML(ctx context.Context, uri string) (string, error) {
	appID, targetID, ok := ParseMCPAppURI(uri)
	if !ok {
		return "", domain.NewError(domain.ErrNotFound, "unknown MCP App URI")
	}
	nonce := generateCapabilityNonce()
	cleanURI := strings.TrimSpace(uri)

	switch appID {
	case "prototype-stage":
		return renderApp("stage.js", "Weft Prototype Stage", cleanURI, nonce, s.stageData(ctx, targetID)), nil
	case "library-picker":
		items, _ := s.pickerData(ctx, true)
		return renderApp("picker.js", "Weft Library", cleanURI, nonce, map[string]any{"items": items}), nil
	case "asset-compare":
		items, _ := s.compareData(ctx, targetID, true)
		return renderApp("compare.js", "Weft Compare", cleanURI, nonce, map[string]any{"items": items}), nil
	case "playbook-spec":
		return renderApp("playbook.js", "Weft Design System", cleanURI, nonce, s.specData(ctx, targetID)), nil
	default:
		return "", domain.NewError(domain.ErrNotFound, "unknown MCP App URI")
	}
}

// BuildMCPAppFallback builds a progressive fallback payload (structured text + bounded thumbnails)
// for hosts that do not support the io.modelcontextprotocol/ui extension.
func BuildMCPAppFallback(ctx context.Context, uri string) (MCPAppFallback, error) {
	var nilSrv *Server
	return nilSrv.BuildMCPAppFallback(ctx, uri)
}

// BuildMCPAppFallback builds a progressive fallback payload hydrated from the Server's store/index.
func (s *Server) BuildMCPAppFallback(ctx context.Context, uri string) (MCPAppFallback, error) {
	appID, targetID, ok := ParseMCPAppURI(uri)
	if !ok {
		return MCPAppFallback{}, domain.NewError(domain.ErrNotFound, "unknown MCP App URI")
	}
	fb := MCPAppFallback{
		Schema:         MCPAppProtocol,
		URI:            strings.TrimSpace(uri),
		AppID:          appID,
		TargetID:       SanitizeString(targetID),
		StructuredData: map[string]any{},
		Hint:           "Host does not advertise io.modelcontextprotocol/ui; use structured_data and standard Weft MCP tools as fallback.",
	}
	switch appID {
	case "prototype-stage":
		data := s.stageData(ctx, targetID)
		names, states := make([]string, 0, len(data.Screens)), []string{}
		for _, screen := range data.Screens {
			names = append(names, screen.Title)
			for _, state := range screen.States {
				if !slices.Contains(states, state) {
					states = append(states, state)
				}
			}
		}
		fb.Title = firstText(data.Title, "Weft Prototype Stage")
		fb.Summary = fmt.Sprintf("Prototype %q (%s) with %d screens and states %s.", data.Title, data.ID, len(names), strings.Join(states, "/"))
		if data.ID == "" {
			fb.Summary = "There is no prototype yet."
		}
		fb.StructuredData = map[string]any{
			"prototype_id": data.ID,
			"title":        data.Title,
			"states":       states,
			"screens":      names,
			"tweaks":       data.Values,
		}
	case "library-picker":
		items, thumbs := s.pickerData(ctx, false)
		fb.Title = "Weft Visual Library Picker"
		fb.Summary = fmt.Sprintf("Showing %d visual inspiration items for search/tag selection.", len(items))
		fb.StructuredData = map[string]any{
			"items": items,
			"total": len(items),
		}
		fb.Thumbnails = thumbs
	case "asset-compare":
		items, thumbs := s.compareData(ctx, targetID, false)
		fb.Title = "Weft Asset Compare"
		fb.Summary = fmt.Sprintf("Comparing %d assets side-by-side.", len(items))
		fb.StructuredData = map[string]any{
			"compare_id": SanitizeString(targetID),
			"items":      items,
			"total":      len(items),
		}
		fb.Thumbnails = thumbs
	case "playbook-spec":
		spec := s.specData(ctx, targetID)
		fb.Title = firstText(spec.Title, "Weft Design System")
		fb.Summary = spec.Summary
		fb.StructuredData = map[string]any{
			"spec_id":    spec.ID,
			"title":      spec.Title,
			"colors":     spec.Colors,
			"typography": spec.Typography,
			"patterns":   spec.Patterns,
		}
	}
	fb.Title = sanitizeAppText(fb.Title, 120)
	fb.Summary = sanitizeAppText(fb.Summary, 320)
	if sanitized, ok := SanitizeValue(fb.StructuredData).(map[string]any); ok {
		fb.StructuredData = sanitized
	}
	return fb, nil
}
