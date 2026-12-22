package mcpserver

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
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
			Description: "Interactive zero-CDN prototype preview shell with state switching (default/loading/empty/error), tweak panel, element pinning, and approval proposals.",
			MimeType:    MCPAppMIMEType,
			Meta:        meta,
		},
		{
			ID:          "library-picker",
			URI:         MCPAppURILibraryPicker,
			URITemplate: MCPAppURILibraryPicker,
			Name:        "Weft Visual Library Picker",
			Description: "Interactive visual inspiration search, tag filtering, and multi-asset selection grid reporting asset_ids to model context.",
			MimeType:    MCPAppMIMEType,
			Meta:        meta,
		},
		{
			ID:          "asset-compare",
			URI:         MCPAppURIAssetComparePrefix + "default",
			URITemplate: MCPAppURIAssetComparePrefix + "{id}",
			Name:        "Weft Asset Compare",
			Description: "Side-by-side 2–6 asset comparison micro-app with pair switching, diff-only toggle, and decision messaging.",
			MimeType:    MCPAppMIMEType,
			Meta:        meta,
		},
		{
			ID:          "playbook-spec",
			URI:         MCPAppURIPlaybookSpecPrefix + "default",
			URITemplate: MCPAppURIPlaybookSpecPrefix + "{id}",
			Name:        "Weft Playbook & DESIGN.md Specimen",
			Description: "Pattern Card and DESIGN.md color palette & type scale specimen card with one-click implementation instruction messaging.",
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
		return s.renderPrototypeStageHTML(ctx, cleanURI, targetID, nonce), nil
	case "library-picker":
		return s.renderLibraryPickerHTML(ctx, cleanURI, nonce), nil
	case "asset-compare":
		return s.renderAssetCompareHTML(ctx, cleanURI, targetID, nonce), nil
	case "playbook-spec":
		return s.renderPlaybookSpecHTML(ctx, cleanURI, targetID, nonce), nil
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
		data := s.loadPrototypeStageData(ctx, targetID)
		fb.Title = data.Title
		fb.Summary = fmt.Sprintf("Prototype %s (%s) with %d screens and states %s.", data.Title, data.ID, len(data.Screens), strings.Join(data.States, "/"))
		fb.StructuredData = map[string]any{
			"prototype_id": data.ID,
			"title":        data.Title,
			"states":       data.States,
			"screens":      data.Screens,
			"tweaks":       data.Tweaks,
		}
	case "library-picker":
		items, thumbs := s.loadLibraryPickerData(ctx)
		fb.Title = "Weft Visual Library Picker"
		fb.Summary = fmt.Sprintf("Showing %d visual inspiration items for search/tag selection.", len(items))
		fb.StructuredData = map[string]any{
			"items": items,
			"total": len(items),
		}
		fb.Thumbnails = thumbs
	case "asset-compare":
		items, thumbs := s.loadAssetCompareData(ctx, targetID)
		fb.Title = "Weft Asset Compare"
		fb.Summary = fmt.Sprintf("Comparing %d assets side-by-side.", len(items))
		fb.StructuredData = map[string]any{
			"compare_id": SanitizeString(targetID),
			"items":      items,
			"total":      len(items),
		}
		fb.Thumbnails = thumbs
	case "playbook-spec":
		spec := s.loadPlaybookSpecData(ctx, targetID)
		fb.Title = spec.Title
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

type protoStageViewData struct {
	ID       string            `json:"id"`
	Title    string            `json:"title"`
	Revision string            `json:"revision"`
	States   []string          `json:"states"`
	Screens  []string          `json:"screens"`
	Tweaks   map[string]string `json:"tweaks"`
}

func (s *Server) loadPrototypeStageData(ctx context.Context, id string) protoStageViewData {
	data := protoStageViewData{
		ID:       sanitizeAppText(id, 64),
		Title:    "Prototype Stage " + sanitizeAppText(id, 48),
		Revision: "rev-1",
		States:   []string{"default", "loading", "empty", "error"},
		Screens:  []string{"Overview", "Detail"},
		Tweaks: map[string]string{
			"--weft-accent":  "#2563eb",
			"--weft-radius":  "12px",
			"--weft-density": "comfortable",
		},
	}
	if s != nil && s.store != nil && id != "" && id != "default" {
		if p, err := s.store.GetPrototype(ctx, id); err == nil {
			data.ID = sanitizeAppText(p.ID, 64)
			if t := sanitizeAppText(p.Title, 80); t != "" {
				data.Title = t
			}
			data.Revision = fmt.Sprintf("rev-%d", max(int64(1), p.ActiveRevision))
			if len(p.Screens) > 0 {
				screens := make([]string, 0, min(len(p.Screens), 8))
				for _, sc := range p.Screens {
					if len(screens) >= 8 {
						break
					}
					screens = append(screens, sanitizeAppText(sc.Title, 64))
				}
				data.Screens = screens
			}
		}
	}
	return data
}

type pickerAssetItem struct {
	ID     string   `json:"id"`
	Title  string   `json:"title"`
	Stage  string   `json:"stage"`
	Tags   []string `json:"tags"`
	Colors []string `json:"colors"`
}

func (s *Server) loadLibraryPickerData(ctx context.Context) ([]pickerAssetItem, []MCPAppThumbnail) {
	items := []pickerAssetItem{}
	thumbs := []MCPAppThumbnail{}
	if s != nil && s.index != nil {
		res := s.index.Search(index.SearchRequest{Limit: 24, IncludeUserPrivate: false})
		for _, a := range res.Items {
			if a.Sensitivity == domain.SensitivityRestricted {
				continue
			}
			item := pickerAssetItem{
				ID:     sanitizeAppText(a.ID, 64),
				Title:  sanitizeAppText(a.Title, 80),
				Stage:  string(a.Stage),
				Tags:   extractCleanTags(a.Tags, 6),
				Colors: extractCleanPalette(a.Blob, 4),
			}
			items = append(items, item)
			if len(thumbs) < maxFallbackThumbnails {
				thumbs = append(thumbs, s.buildBoundedThumbnail(a))
			}
		}
	}
	if len(items) == 0 {
		items = []pickerAssetItem{
			{ID: "sample_editorial_01", Title: "Editorial Grid Specimen", Stage: "curated", Tags: []string{"layout:editorial", "mood:minimal"}, Colors: []string{"#111827", "#f8fafc", "#2563eb"}},
			{ID: "sample_dashboard_02", Title: "Telemetry Card System", Stage: "curated", Tags: []string{"ui:dashboard", "density:compact"}, Colors: []string{"#0f172a", "#1e293b", "#14b8a6"}},
			{ID: "sample_mobile_03", Title: "Mobile Checkout Flow", Stage: "spark", Tags: []string{"platform:mobile", "flow:checkout"}, Colors: []string{"#18181b", "#fafafa", "#f97316"}},
		}
	}
	return items, thumbs
}

func (s *Server) loadAssetCompareData(ctx context.Context, targetID string) ([]compareItem, []MCPAppThumbnail) {
	items := []compareItem{}
	thumbs := []MCPAppThumbnail{}
	if s != nil && s.store != nil && targetID != "" && targetID != "default" {
		ids := strings.Split(targetID, ",")
		for _, rawID := range ids {
			id := strings.TrimSpace(rawID)
			if id == "" || len(items) >= 6 {
				continue
			}
			a, err := s.store.GetAsset(ctx, id)
			if err != nil || a.Sensitivity == domain.SensitivityRestricted {
				continue
			}
			items = append(items, projectCompareItem(a))
			if len(thumbs) < maxFallbackThumbnails {
				thumbs = append(thumbs, s.buildBoundedThumbnail(a))
			}
		}
	}
	if len(items) < 2 {
		items = []compareItem{
			{ID: "cmp_a", Title: "Candidate A · Editorial", Media: "image", Stage: domain.StageCurated, Rating: 5, Tags: []string{"layout:editorial", "contrast:high"}, Width: 1440, Height: 900, Colors: []string{"#0f172a", "#f8fafc", "#2563eb"}},
			{ID: "cmp_b", Title: "Candidate B · Compact", Media: "image", Stage: domain.StageCurated, Rating: 4, Tags: []string{"layout:compact", "density:high"}, Width: 1440, Height: 900, Colors: []string{"#18181b", "#f4f4f5", "#0d9488"}},
		}
	}
	return items, thumbs
}

type playbookSpecViewData struct {
	ID         string            `json:"id"`
	Title      string            `json:"title"`
	Summary    string            `json:"summary"`
	Colors     map[string]string `json:"colors"`
	Typography map[string]string `json:"typography"`
	Patterns   []string          `json:"patterns"`
}

func (s *Server) loadPlaybookSpecData(ctx context.Context, id string) playbookSpecViewData {
	spec := playbookSpecViewData{
		ID:      sanitizeAppText(id, 64),
		Title:   "DESIGN.md & Pattern Specimen",
		Summary: "Portable design tokens and reusable interaction patterns.",
		Colors: map[string]string{
			"bg":      "#f8fafc",
			"surface": "#ffffff",
			"ink":     "#0f172a",
			"muted":   "#475569",
			"primary": "#2563eb",
			"accent":  "#0d9488",
		},
		Typography: map[string]string{
			"display_font": "Inter, system-ui, sans-serif",
			"body_font":    "Inter, system-ui, sans-serif",
			"mono_font":    "ui-monospace, SFMono-Regular, monospace",
			"scale":        "12 / 14 / 16 / 20 / 28 / 36 px",
		},
		Patterns: []string{"Four-State Stage (default/loading/empty/error)", "Approve-Before-Apply Action Envelope"},
	}
	if s != nil && s.store != nil {
		if id != "" && id != "default" {
			if ds, err := s.store.GetDesignSystem(ctx, id); err == nil {
				spec.ID = sanitizeAppText(ds.ID, 64)
				if name := sanitizeAppText(ds.Name, 80); name != "" {
					spec.Title = name
				}
				if sum := sanitizeAppText(ds.Summary, 200); sum != "" {
					spec.Summary = sum
				}
				if len(ds.Tokens.Colors) > 0 {
					cleanColors := map[string]string{}
					for k, v := range ds.Tokens.Colors {
						if ck := sanitizeAppText(k, 32); ck != "" {
							cleanColors[ck] = sanitizeAppText(v, 32)
						}
					}
					if len(cleanColors) > 0 {
						spec.Colors = cleanColors
					}
				}
				if len(ds.Tokens.Typography) > 0 {
					cleanTypo := map[string]string{}
					for k, v := range ds.Tokens.Typography {
						if ck := sanitizeAppText(k, 32); ck != "" {
							cleanTypo[ck] = sanitizeAppText(v, 80)
						}
					}
					if len(cleanTypo) > 0 {
						spec.Typography = cleanTypo
					}
				}
			}
		}
		if cards, err := s.store.ListPatternCards(ctx, store.PlaybookFilter{Visibility: "shareable"}); err == nil && len(cards) > 0 {
			patterns := make([]string, 0, min(len(cards), 6))
			for _, c := range cards {
				if len(patterns) >= 6 {
					break
				}
				patterns = append(patterns, sanitizeAppText(c.Title, 80))
			}
			spec.Patterns = patterns
		}
	}
	return spec
}

func (s *Server) buildBoundedThumbnail(a domain.Asset) MCPAppThumbnail {
	th := MCPAppThumbnail{
		AssetID: sanitizeAppText(a.ID, 64),
		Title:   sanitizeAppText(a.Title, 80),
		Colors:  extractCleanPalette(a.Blob, 4),
	}
	if a.Blob != nil {
		th.MimeType = sanitizeAppText(a.Blob.MIME, 48)
		th.Width = max(0, a.Blob.Width)
		th.Height = max(0, a.Blob.Height)
		th.SizeBytes = max(int64(0), a.Blob.Size)
	}
	if s != nil && s.dataDir != "" && a.Blob != nil && strings.EqualFold(a.Blob.MediaKind, "image") && len(a.BlobSHA256) == 64 {
		sha := strings.ToLower(a.BlobSHA256)
		objPath := filepath.Join(s.dataDir, "objects", "sha256", sha[:2], sha[2:4], sha)
		if info, err := os.Stat(objPath); err == nil && !info.IsDir() && info.Size() > 0 && info.Size() <= maxFallbackThumbnailBytes {
			if raw, rErr := os.ReadFile(objPath); rErr == nil && len(raw) > 0 && len(raw) <= maxFallbackThumbnailBytes {
				mime := strings.TrimSpace(a.Blob.MIME)
				if mime == "" {
					mime = sniffImageMIME(raw)
				}
				if strings.HasPrefix(strings.ToLower(mime), "image/") {
					th.MimeType = mime
					th.SizeBytes = int64(len(raw))
					th.DataBase64 = base64.StdEncoding.EncodeToString(raw)
				}
			}
		}
	}
	return th
}

func extractCleanTags(tags []domain.AssetTag, limit int) []string {
	out := make([]string, 0, min(len(tags), limit))
	for _, t := range tags {
		if len(out) >= limit {
			break
		}
		if k := sanitizeAppText(t.Key(), 48); k != "" {
			out = append(out, k)
		}
	}
	return out
}

func extractCleanPalette(b *domain.BlobMeta, limit int) []string {
	if b == nil {
		return nil
	}
	out := make([]string, 0, min(len(b.Palette), limit))
	for _, c := range b.Palette {
		if len(out) >= limit {
			break
		}
		if compareColor.MatchString(c) {
			out = append(out, c)
		}
	}
	return out
}

func sanitizeAppText(s string, maxRunes int) string {
	s = SanitizeString(domain.RedactSensitiveText(s))
	s = strings.Join(strings.Fields(s), " ")
	if maxRunes <= 0 {
		return s
	}
	r := []rune(s)
	if len(r) > maxRunes {
		return string(r[:maxRunes])
	}
	return s
}

func generateCapabilityNonce() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		sum := sha256.Sum256([]byte(MCPAppProtocol))
		return hex.EncodeToString(sum[:16])
	}
	return hex.EncodeToString(b[:])
}

func safeInlineJSON(v any) string {
	raw, err := json.Marshal(SanitizeValue(v))
	if err != nil {
		return "{}"
	}
	s := string(raw)
	s = strings.ReplaceAll(s, "</", `<\/`)
	s = strings.ReplaceAll(s, "<!--", `<\!--`)
	return s
}

func mcpAppBridgeScript(uri, nonce string) string {
	return fmt.Sprintf(`(function(){
  const PROTOCOL = %q;
  const APP_URI = %q;
  const CAP_NONCE = %q;
  const ALLOWED_METHODS = new Set(["ui/report-ready","ui/update-model-context","ui/message","ui/request-action"]);
  let seq = 1;
  window.weftBridge = {
    protocol: PROTOCOL,
    uri: APP_URI,
    nonce: CAP_NONCE,
    send: function(method, params) {
      if (!ALLOWED_METHODS.has(method)) {
        throw new Error("disallowed MCP App bridge method: " + method);
      }
      const payload = Object.assign({}, params || {}, {
        protocol: PROTOCOL,
        uri: APP_URI,
        capability_nonce: CAP_NONCE
      });
      const frame = { jsonrpc: "2.0", id: "weft-" + (seq++), method: method, params: payload };
      if (window.parent && typeof window.parent.postMessage === "function") {
        window.parent.postMessage(frame, "*");
      }
      return frame;
    }
  };
  window.addEventListener("DOMContentLoaded", function(){
    window.weftBridge.send("ui/report-ready", { ready: true });
  });
})();`, MCPAppProtocol, uri, nonce)
}

const mcpAppBaseCSS = `
:root{--bg:#f8fafc;--surface:#ffffff;--ink:#0f172a;--muted:#475569;--line:#e2e8f0;--accent:#2563eb;--radius:12px;--pad:14px}
*{box-sizing:border-box}
body{margin:0;padding:16px;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:var(--bg);color:var(--ink);font-size:14px;line-height:1.45}
.shell{max-width:960px;margin:0 auto;display:grid;gap:12px}
.bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:12px 14px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius)}
.title{font-weight:600;font-size:15px}
.muted{color:var(--muted);font-size:12px}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.btn{border:1px solid var(--line);background:var(--surface);color:var(--ink);padding:6px 10px;border-radius:8px;cursor:pointer;font-size:12px;font-weight:500}
.btn.active,.btn.primary{background:var(--accent);color:#fff;border-color:var(--accent)}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:var(--pad)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}
.chip{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;background:#f1f5f9;color:var(--muted);font-size:11px;border:1px solid var(--line);cursor:pointer}
.chip.active{background:var(--accent);color:#fff;border-color:var(--accent)}
.swatch{display:inline-block;width:16px;height:16px;border-radius:4px;border:1px solid rgba(15,23,42,.15)}
input[type="search"],input[type="text"]{padding:7px 10px;border:1px solid var(--line);border-radius:8px;font-size:13px;min-width:200px}
`

func (s *Server) renderPrototypeStageHTML(ctx context.Context, uri, targetID, nonce string) string {
	data := s.loadPrototypeStageData(ctx, targetID)
	payloadJSON := safeInlineJSON(data)
	bridge := mcpAppBridgeScript(uri, nonce)
	return fmt.Sprintf(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>%s</title>
<style>%s
.stage-canvas{min-height:180px;display:grid;place-items:center;border:1px dashed var(--line);border-radius:var(--radius);padding:20px;background:#fff}
.pin-target{padding:12px 16px;border:1px solid var(--line);border-radius:var(--radius);cursor:crosshair}
.pin-target.pinned{outline:2px solid var(--accent)}
.tweaks{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px}
</style>
</head>
<body>
<div class="shell">
  <div class="bar">
    <div>
      <div class="title" id="stage-title">%s</div>
      <div class="muted">Weft Prototype Stage · %s · %s</div>
    </div>
    <div class="row" id="state-tabs">
      <button class="btn active" data-state="default">default</button>
      <button class="btn" data-state="loading">loading</button>
      <button class="btn" data-state="empty">empty</button>
      <button class="btn" data-state="error">error</button>
    </div>
  </div>
  <div class="card">
    <div class="stage-canvas" id="stage-canvas">
      <div class="pin-target" id="pin-hero" data-selector="#pin-hero">Click to pin this element and report context</div>
    </div>
  </div>
  <div class="card">
    <div class="title" style="margin-bottom:8px">Tweak Panel Preview</div>
    <div class="tweaks">
      <label class="muted">Accent <input type="color" id="tw-accent" value="#2563eb"></label>
      <label class="muted">Radius <input type="range" id="tw-radius" min="0" max="24" value="12"></label>
      <label class="muted">Density
        <select id="tw-density"><option value="comfortable">comfortable</option><option value="compact">compact</option></select>
      </label>
    </div>
  </div>
  <div class="bar">
    <span class="muted" id="status-line">Ready · state=default</span>
    <div class="row">
      <button class="btn" id="btn-pin">Pin Selected Element</button>
      <button class="btn primary" id="btn-approve">Request Approval Proposal</button>
    </div>
  </div>
</div>
<script>%s</script>
<script>
(function(){
  const DATA = %s;
  let activeState = "default";
  let pinnedSelector = "#pin-hero";
  const canvas = document.getElementById("stage-canvas");
  const statusEl = document.getElementById("status-line");

  function renderState(st) {
    activeState = st;
    document.querySelectorAll("#state-tabs .btn").forEach(function(b){ b.classList.toggle("active", b.dataset.state === st); });
    if (st === "loading") {
      canvas.innerHTML = '<div class="muted">Loading prototype screen...</div>';
    } else if (st === "empty") {
      canvas.innerHTML = '<div class="muted">Empty state: no items yet.</div>';
    } else if (st === "error") {
      canvas.innerHTML = '<div style="color:#b91c1c">Error state: failed to load remote slice.</div>';
    } else {
      canvas.innerHTML = '<div class="pin-target" id="pin-hero" data-selector="#pin-hero">Interactive Preview · ' + DATA.title + '</div>';
    }
    statusEl.textContent = "state=" + st;
    window.weftBridge.send("ui/update-model-context", { prototype_id: DATA.id, state: st, revision: DATA.revision });
  }

  document.getElementById("state-tabs").addEventListener("click", function(e){
    if (e.target && e.target.dataset && e.target.dataset.state) renderState(e.target.dataset.state);
  });
  document.getElementById("tw-accent").addEventListener("input", function(e){
    document.documentElement.style.setProperty("--accent", e.target.value);
    window.weftBridge.send("ui/update-model-context", { prototype_id: DATA.id, tweaks: { "--weft-accent": e.target.value } });
  });
  document.getElementById("tw-radius").addEventListener("input", function(e){
    document.documentElement.style.setProperty("--radius", e.target.value + "px");
    window.weftBridge.send("ui/update-model-context", { prototype_id: DATA.id, tweaks: { "--weft-radius": e.target.value + "px" } });
  });
  document.getElementById("tw-density").addEventListener("change", function(e){
    document.documentElement.style.setProperty("--pad", e.target.value === "compact" ? "8px" : "14px");
    window.weftBridge.send("ui/update-model-context", { prototype_id: DATA.id, tweaks: { "--weft-density": e.target.value } });
  });
  document.getElementById("btn-pin").addEventListener("click", function(){
    const el = document.getElementById("pin-hero");
    if (el) el.classList.add("pinned");
    statusEl.textContent = "Pinned " + pinnedSelector;
    window.weftBridge.send("ui/update-model-context", { prototype_id: DATA.id, pinned_selector: pinnedSelector, state: activeState });
  });
  document.getElementById("btn-approve").addEventListener("click", function(){
    const proposal = {
      schema: "yeisme.approval.v1",
      target_app: "weft",
      action: "prototype.apply_tweaks",
      risk_level: "R2",
      confirm_mode: "host_confirmed",
      base_revision: DATA.revision,
      summary: "Apply staged prototype tweaks for " + DATA.id
    };
    statusEl.textContent = "Approval requested";
    window.weftBridge.send("ui/request-action", { approval: proposal });
  });
})();
</script>
</body>
</html>`, html.EscapeString(data.Title), mcpAppBaseCSS, html.EscapeString(data.Title), html.EscapeString(data.ID), html.EscapeString(data.Revision), bridge, payloadJSON)
}

func (s *Server) renderLibraryPickerHTML(ctx context.Context, uri, nonce string) string {
	items, _ := s.loadLibraryPickerData(ctx)
	payloadJSON := safeInlineJSON(items)
	bridge := mcpAppBridgeScript(uri, nonce)
	return fmt.Sprintf(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Weft Visual Library Picker</title>
<style>%s
.asset-card{cursor:pointer;transition:border-color .15s}
.asset-card.selected{border-color:var(--accent);box-shadow:0 0 0 2px rgba(37,99,235,.18)}
</style>
</head>
<body>
<div class="shell">
  <div class="bar">
    <div>
      <div class="title">Weft Visual Library Picker</div>
      <div class="muted">Filter inspirations and select multiple references to send asset_ids to model context</div>
    </div>
    <div class="row">
      <input type="search" id="search-input" placeholder="Search title or tag...">
      <button class="btn primary" id="btn-sync">Sync Selection (<span id="sel-count">0</span>)</button>
    </div>
  </div>
  <div class="row" id="tag-bar"></div>
  <div class="grid" id="asset-grid"></div>
</div>
<script>%s</script>
<script>
(function(){
  const ITEMS = %s;
  const selected = new Set();
  let activeTag = "";
  let query = "";
  const grid = document.getElementById("asset-grid");
  const tagBar = document.getElementById("tag-bar");
  const countEl = document.getElementById("sel-count");

  const allTags = Array.from(new Set(ITEMS.flatMap(function(it){ return it.tags || []; }))).slice(0, 12);
  function renderTags() {
    tagBar.innerHTML = '<span class="chip ' + (activeTag === "" ? "active" : "") + '" data-tag="">All</span>' +
      allTags.map(function(t){ return '<span class="chip ' + (activeTag === t ? "active" : "") + '" data-tag="' + t + '">' + t + '</span>'; }).join("");
  }
  function syncSelection() {
    const asset_ids = Array.from(selected);
    countEl.textContent = String(asset_ids.length);
    window.weftBridge.send("ui/update-model-context", { asset_ids: asset_ids, count: asset_ids.length });
  }
  function renderGrid() {
    const q = query.toLowerCase();
    const filtered = ITEMS.filter(function(it){
      const matchTag = !activeTag || (it.tags || []).includes(activeTag);
      const matchQ = !q || it.title.toLowerCase().includes(q) || (it.tags || []).some(function(t){ return t.toLowerCase().includes(q); });
      return matchTag && matchQ;
    });
    grid.innerHTML = filtered.map(function(it){
      const isSel = selected.has(it.id);
      const swatches = (it.colors || []).map(function(c){ return '<span class="swatch" style="background:' + c + '"></span>'; }).join(" ");
      const tags = (it.tags || []).map(function(t){ return '<span class="chip">' + t + '</span>'; }).join(" ");
      return '<div class="card asset-card ' + (isSel ? "selected" : "") + '" data-id="' + it.id + '">' +
        '<div class="title">' + it.title + '</div>' +
        '<div class="muted">' + it.id + ' · ' + it.stage + '</div>' +
        '<div class="row" style="margin:8px 0">' + swatches + '</div>' +
        '<div class="row">' + tags + '</div></div>';
    }).join("");
  }
  tagBar.addEventListener("click", function(e){
    if (e.target && e.target.dataset && typeof e.target.dataset.tag === "string") {
      activeTag = e.target.dataset.tag;
      renderTags();
      renderGrid();
    }
  });
  document.getElementById("search-input").addEventListener("input", function(e){
    query = e.target.value || "";
    renderGrid();
  });
  grid.addEventListener("click", function(e){
    const card = e.target.closest(".asset-card");
    if (!card) return;
    const id = card.dataset.id;
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    renderGrid();
    syncSelection();
  });
  document.getElementById("btn-sync").addEventListener("click", syncSelection);
  renderTags();
  renderGrid();
})();
</script>
</body>
</html>`, mcpAppBaseCSS, bridge, payloadJSON)
}

func (s *Server) renderAssetCompareHTML(ctx context.Context, uri, targetID, nonce string) string {
	items, _ := s.loadAssetCompareData(ctx, targetID)
	payloadJSON := safeInlineJSON(items)
	bridge := mcpAppBridgeScript(uri, nonce)
	return fmt.Sprintf(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Weft Asset Compare</title>
<style>%s
.diff-badge{font-size:11px;color:#b45309;background:#fef3c7;padding:2px 6px;border-radius:6px}
</style>
</head>
<body>
<div class="shell">
  <div class="bar">
    <div>
      <div class="title">Weft Asset Compare (2–6 Assets)</div>
      <div class="muted">Compare palette, tags, rating, and dimensions side-by-side</div>
    </div>
    <div class="row">
      <button class="btn" id="btn-pair">Switch Pair</button>
      <button class="btn" id="btn-diff">Diff Only: Off</button>
      <button class="btn primary" id="btn-decide">Send Decision</button>
    </div>
  </div>
  <div class="grid" id="compare-grid"></div>
</div>
<script>%s</script>
<script>
(function(){
  const ITEMS = %s;
  let pairOffset = 0;
  let diffOnly = false;
  let chosenId = ITEMS.length ? ITEMS[0].id : "";
  const grid = document.getElementById("compare-grid");
  const diffBtn = document.getElementById("btn-diff");

  function render() {
    const view = ITEMS.length > 2 ? [ITEMS[pairOffset %% ITEMS.length], ITEMS[(pairOffset + 1) %% ITEMS.length]] : ITEMS;
    const commonTags = new Set((view[0] && view[0].tags) || []);
    view.slice(1).forEach(function(it){
      const s = new Set(it.tags || []);
      commonTags.forEach(function(t){ if (!s.has(t)) commonTags.delete(t); });
    });
    grid.innerHTML = view.map(function(it){
      const tags = (it.tags || []).filter(function(t){ return !diffOnly || !commonTags.has(t); });
      const swatches = (it.colors || []).map(function(c){ return '<span class="swatch" style="background:' + c + '"></span>'; }).join(" ");
      return '<div class="card ' + (chosenId === it.id ? "active" : "") + '" data-id="' + it.id + '">' +
        '<div class="title">' + it.title + '</div>' +
        '<div class="muted">' + it.id + ' · rating ' + it.rating + ' · ' + (it.width || 0) + 'x' + (it.height || 0) + '</div>' +
        '<div class="row" style="margin:8px 0">' + swatches + '</div>' +
        '<div class="row">' + tags.map(function(t){ return '<span class="chip">' + t + '</span>'; }).join(" ") + '</div>' +
        '</div>';
    }).join("");
  }
  document.getElementById("btn-pair").addEventListener("click", function(){
    pairOffset = (pairOffset + 1) %% Math.max(1, ITEMS.length);
    render();
  });
  diffBtn.addEventListener("click", function(){
    diffOnly = !diffOnly;
    diffBtn.textContent = "Diff Only: " + (diffOnly ? "On" : "Off");
    diffBtn.classList.toggle("active", diffOnly);
    render();
  });
  grid.addEventListener("click", function(e){
    const card = e.target.closest(".card");
    if (!card) return;
    chosenId = card.dataset.id;
    window.weftBridge.send("ui/update-model-context", { selected_asset_id: chosenId, diff_only: diffOnly });
    render();
  });
  document.getElementById("btn-decide").addEventListener("click", function(){
    window.weftBridge.send("ui/message", {
      role: "user",
      text: "Adopt asset " + chosenId + " as primary visual direction from comparison."
    });
  });
  render();
})();
</script>
</body>
</html>`, mcpAppBaseCSS, bridge, payloadJSON)
}

func (s *Server) renderPlaybookSpecHTML(ctx context.Context, uri, targetID, nonce string) string {
	spec := s.loadPlaybookSpecData(ctx, targetID)
	payloadJSON := safeInlineJSON(spec)
	bridge := mcpAppBridgeScript(uri, nonce)

	colorKeys := make([]string, 0, len(spec.Colors))
	for k := range spec.Colors {
		colorKeys = append(colorKeys, k)
	}
	sort.Strings(colorKeys)
	var swatchesHTML strings.Builder
	for _, k := range colorKeys {
		val := spec.Colors[k]
		swatchesHTML.WriteString(fmt.Sprintf(`<div class="row"><span class="swatch" style="background:%s"></span><strong>%s</strong><span class="muted">%s</span></div>`, html.EscapeString(val), html.EscapeString(k), html.EscapeString(val)))
	}

	typoKeys := make([]string, 0, len(spec.Typography))
	for k := range spec.Typography {
		typoKeys = append(typoKeys, k)
	}
	sort.Strings(typoKeys)
	var typoHTML strings.Builder
	for _, k := range typoKeys {
		typoHTML.WriteString(fmt.Sprintf(`<div class="muted"><strong>%s:</strong> %s</div>`, html.EscapeString(k), html.EscapeString(spec.Typography[k])))
	}

	return fmt.Sprintf(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>%s</title>
<style>%s</style>
</head>
<body>
<div class="shell">
  <div class="bar">
    <div>
      <div class="title">%s</div>
      <div class="muted">%s</div>
    </div>
    <button class="btn primary" id="btn-implement">Send Implementation Instruction</button>
  </div>
  <div class="grid">
    <div class="card">
      <div class="title" style="margin-bottom:8px">Color Tokens</div>
      <div style="display:grid;gap:6px">%s</div>
    </div>
    <div class="card">
      <div class="title" style="margin-bottom:8px">Typography Scale</div>
      <div style="display:grid;gap:6px">%s</div>
    </div>
  </div>
  <div class="card">
    <div class="title" style="margin-bottom:8px">Pattern Cards</div>
    <div class="row" id="pattern-list"></div>
  </div>
</div>
<script>%s</script>
<script>
(function(){
  const SPEC = %s;
  const list = document.getElementById("pattern-list");
  list.innerHTML = (SPEC.patterns || []).map(function(p){ return '<span class="chip">' + p + '</span>'; }).join("");
  document.getElementById("btn-implement").addEventListener("click", function(){
    window.weftBridge.send("ui/message", {
      role: "user",
      text: "Implement UI following DESIGN.md specimen " + SPEC.title + " (" + SPEC.id + ") with its exact color tokens and typography scale."
    });
  });
})();
</script>
</body>
</html>`, html.EscapeString(spec.Title), mcpAppBaseCSS, html.EscapeString(spec.Title), html.EscapeString(spec.Summary), swatchesHTML.String(), typoHTML.String(), bridge, payloadJSON)
}
