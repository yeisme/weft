package mcpserver

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image"
	_ "image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	xdraw "golang.org/x/image/draw"
	_ "golang.org/x/image/webp"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/evidence"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/store"
)

// Original Vault tool names remain stable across transports.
const (
	ToolAssetGet       = "weft_asset_get"
	ToolAssetIngest    = "weft_asset_ingest"
	ToolAssetSearch    = "weft_asset_search"
	ToolEvidenceRecord = "weft_evidence_record"
	ToolKitResolve     = "weft_kit_resolve"
	ToolTemplateAssets = "weft_template_assets"

	// ErrCodeWriteDisabled is returned when a write MCP tool is invoked without --allow-write.
	ErrCodeWriteDisabled = "WRITE_DISABLED"
)

// ToolAnnotations communicates MCP read-only/destructive hints cleanly.
type ToolAnnotations struct {
	ReadOnlyHint    bool  `json:"readOnlyHint"`
	DestructiveHint *bool `json:"destructiveHint,omitempty"`
	IdempotentHint  bool  `json:"idempotentHint,omitempty"`
	OpenWorldHint   *bool `json:"openWorldHint,omitempty"`
}

// ToolDescriptor matches the MCP tools/list descriptor schema and is also
// serialized directly by `weft mcp --list-tools --json`.
type ToolDescriptor struct {
	Name        string          `json:"name"`
	Description string          `json:"description"`
	InputSchema map[string]any  `json:"inputSchema"`
	Annotations ToolAnnotations `json:"annotations"`
}

// ContentItem represents one MCP CallToolResult content element (text or image).
type ContentItem struct {
	Type     string `json:"type"`
	Text     string `json:"text,omitempty"`
	Data     string `json:"data,omitempty"`
	MIMEType string `json:"mimeType,omitempty"`
}

// ToolResult is returned by MCP tools/call.
type ToolResult struct {
	Content           []ContentItem `json:"content"`
	StructuredContent any           `json:"structuredContent,omitempty"`
	IsError           bool          `json:"isError,omitempty"`
}

var allCanonicalSlots = []domain.AssetSlot{
	domain.SlotHeadCore,
	domain.SlotBodyCore,
	domain.SlotSurfaceCoat,
	domain.SlotWearable,
	domain.SlotAccessory,
	domain.SlotExtensionPart,
	domain.SlotSemanticObject,
	domain.SlotEnvironmentShell,
	domain.SlotPreview,
}

// ListToolSchemas returns the whitelisted Weft MCP tools sorted
// alphabetically by name (matching internal/mcpserver/testdata/tools.golden).
// The same descriptors drive stdio, HTTP and the Studio inspector.
func ListToolSchemas(allowWrite bool) []ToolDescriptor {
	f := false
	writeNote := " (write tool: requires --allow-write; currently disabled)"
	if allowWrite {
		writeNote = " (write tool: enabled via --allow-write)"
	}

	tools := []ToolDescriptor{
		{
			Name:        ToolAssetGet,
			Description: "Read-only lookup of a Vault asset by ID, returning sanitized metadata, opaque weft://asset/<id> URI, and optional <=256px thumbnail image (never original bytes or host paths).",
			InputSchema: map[string]any{
				"type":                 "object",
				"additionalProperties": false,
				"required":             []string{"asset_id"},
				"properties": map[string]any{
					"asset_id": map[string]any{
						"type":        "string",
						"description": "Vault asset identifier (ast_<ULID>).",
					},
					"include_thumbnail": map[string]any{
						"type":        "boolean",
						"description": "When true, include a <=256px PNG/JPEG thumbnail as an MCP image content block.",
						"default":     false,
					},
				},
			},
			Annotations: ToolAnnotations{
				ReadOnlyHint:    true,
				DestructiveHint: &f,
				IdempotentHint:  true,
				OpenWorldHint:   &f,
			},
		},
		{
			Name:        ToolAssetIngest,
			Description: "Ingest an image into the local Asset Vault from an explicitly allowlisted local directory or <=20 MiB base64 payload" + writeNote + ".",
			InputSchema: map[string]any{
				"type":                 "object",
				"additionalProperties": false,
				"properties": map[string]any{
					"local_path": map[string]any{
						"type":        "string",
						"description": "Path to a regular media file inside an allowlisted ingest directory (mutually exclusive with data_base64).",
					},
					"data_base64": map[string]any{
						"type":        "string",
						"description": "Base64-encoded image payload <=20 MiB (mutually exclusive with local_path).",
					},
					"kind": map[string]any{
						"type": "string",
						"enum": []string{"reference", "slot", "style_anchor", "pose", "audio_sample", "render"},
					},
					"slot": map[string]any{
						"type": "string",
						"enum": []string{"head_core", "body_core", "surface_coat", "wearable", "accessory", "extension_part", "semantic_object", "environment_shell", "preview"},
					},
					"view_id": map[string]any{
						"type": "string",
						"enum": []string{"detail_front", "front_left_three_quarter", "left_profile", "back", "right_profile", "front_right_three_quarter"},
					},
					"title":       map[string]any{"type": "string"},
					"note":        map[string]any{"type": "string"},
					"rights":      map[string]any{"type": "string", "enum": []string{"internal", "public-eval", "licensed", "user-private"}},
					"sensitivity": map[string]any{"type": "string", "enum": []string{"normal", "personal", "restricted"}},
					"tags": map[string]any{
						"type":        "array",
						"items":       map[string]any{"type": "string"},
						"description": "Namespaced snake_case tags in ns:value form.",
					},
				},
			},
			Annotations: ToolAnnotations{
				ReadOnlyHint:    false,
				DestructiveHint: &f,
				IdempotentHint:  true,
				OpenWorldHint:   &f,
			},
		},
		{
			Name:        ToolAssetSearch,
			Description: "Read-only search over Asset Vault assets (limit clamped <=50; excludes sensitivity != normal and rights == user-private by default).",
			InputSchema: map[string]any{
				"type":                 "object",
				"additionalProperties": false,
				"properties": map[string]any{
					"query": map[string]any{"type": "string", "description": "Substring or trigram search query (supports CJK and ASCII)."},
					"slot":  map[string]any{"type": "string"},
					"kind":  map[string]any{"type": "string"},
					"qa":    map[string]any{"type": "string", "enum": []string{"pending", "approved", "rejected"}},
					"tags": map[string]any{
						"type":        "array",
						"items":       map[string]any{"type": "string"},
						"description": "Optional ns:value tag filters.",
					},
					"limit": map[string]any{
						"type":    "integer",
						"minimum": 1,
						"maximum": MaxSearchLimit,
						"default": DefaultSearchLimit,
					},
					"cursor":             map[string]any{"type": "string"},
					"include_private":    map[string]any{"type": "boolean", "default": false},
					"include_non_normal": map[string]any{"type": "boolean", "default": false},
				},
			},
			Annotations: ToolAnnotations{
				ReadOnlyHint:    true,
				DestructiveHint: &f,
				IdempotentHint:  true,
				OpenWorldHint:   &f,
			},
		},
		{
			Name:        ToolEvidenceRecord,
			Description: "Append-only recording of immutable render_evidence lineage bound to a versioned promptrepo:// ref and template_digest with automatic variable redaction and preview canonical=false enforcement" + writeNote + ".",
			InputSchema: map[string]any{
				"type":                 "object",
				"additionalProperties": false,
				"required":             []string{"output_asset_id", "solution_ref", "role", "locale", "template_digest"},
				"properties": map[string]any{
					"output_asset_id":      map[string]any{"type": "string"},
					"solution_ref":         map[string]any{"type": "string", "description": "Versioned promptrepo:// reference."},
					"role":                 map[string]any{"type": "string"},
					"locale":               map[string]any{"type": "string"},
					"template_digest":      map[string]any{"type": "string", "description": "Expected template digest (sha256:<64hex>)."},
					"contract_digest":      map[string]any{"type": "string"},
					"variables":            map[string]any{"type": "object", "description": "Template input variables (sensitive values are redacted before storage; provider payloads are stripped/rejected)."},
					"sensitive_keys":       map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
					"input_asset_ids":      map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
					"provider":             map[string]any{"type": "string"},
					"model":                map[string]any{"type": "string"},
					"seed":                 map[string]any{"type": "string"},
					"run_id":               map[string]any{"type": "string"},
					"result_id":            map[string]any{"type": "string"},
					"registry_session_ref": map[string]any{"type": "string"},
					"canonical":            map[string]any{"type": "boolean", "default": false},
					"qa_status":            map[string]any{"type": "string", "enum": []string{"pending", "approved", "rejected"}},
					"failure_tags":         map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
					"parent_evidence_id":   map[string]any{"type": "string"},
					"force":                map[string]any{"type": "boolean", "default": false, "description": "Force recording when template_digest is stale (marks evidence as stale)."},
				},
			},
			Annotations: ToolAnnotations{
				ReadOnlyHint:    false,
				DestructiveHint: &f,
				IdempotentHint:  false,
				OpenWorldHint:   &f,
			},
		},
		{
			Name:        ToolKitResolve,
			Description: "Read-only expansion of a subject_kit collection into modular slot bindings and reference_bindings_json where all undeclared attributes are explicitly forbid.",
			InputSchema: map[string]any{
				"type":                 "object",
				"additionalProperties": false,
				"required":             []string{"kit"},
				"properties": map[string]any{
					"kit": map[string]any{
						"type":        "string",
						"description": "Subject kit collection ID (col_<ULID>) or name.",
					},
				},
			},
			Annotations: ToolAnnotations{
				ReadOnlyHint:    true,
				DestructiveHint: &f,
				IdempotentHint:  true,
				OpenWorldHint:   &f,
			},
		},
		{
			Name:        ToolTemplateAssets,
			Description: "Read-only query of template_asset_links by versioned promptrepo:// ref and optional role/locale, flagging template_digest drift.",
			InputSchema: map[string]any{
				"type":                 "object",
				"additionalProperties": false,
				"required":             []string{"solution_ref"},
				"properties": map[string]any{
					"solution_ref":            map[string]any{"type": "string", "description": "Versioned promptrepo:// reference."},
					"role":                    map[string]any{"type": "string"},
					"locale":                  map[string]any{"type": "string"},
					"purpose":                 map[string]any{"type": "string", "enum": []string{"cover", "example", "reference_binding", "fixture_visual"}},
					"current_template_digest": map[string]any{"type": "string", "description": "Optional authoritative current digest (sha256:<64hex>) for drift checks."},
				},
			},
			Annotations: ToolAnnotations{
				ReadOnlyHint:    true,
				DestructiveHint: &f,
				IdempotentHint:  true,
				OpenWorldHint:   &f,
			},
		},
	}

	tools = append(tools, studioTools...)
	sort.Slice(tools, func(i, j int) bool { return tools[i].Name < tools[j].Name })
	return tools
}

// IsVaultTool selects the original Vault/Evidence dispatch surface.
func IsVaultTool(name string) bool {
	switch name {
	case ToolAssetGet, ToolAssetIngest, ToolAssetSearch, ToolEvidenceRecord, ToolKitResolve, ToolTemplateAssets:
		return true
	}
	return false
}
func IsWhitelistedTool(name string) bool {
	if IsVaultTool(name) {
		return true
	}
	for _, tool := range studioTools {
		if tool.Name == name {
			return true
		}
	}
	return false
}

type assetView struct {
	URI         string                  `json:"uri"`
	ID          string                  `json:"id"`
	BlobSHA256  string                  `json:"blob_sha256"`
	Kind        domain.AssetKind        `json:"kind"`
	Slot        domain.AssetSlot        `json:"slot,omitempty"`
	ViewID      domain.AssetViewID      `json:"view_id,omitempty"`
	Title       string                  `json:"title"`
	Note        string                  `json:"note,omitempty"`
	Rights      domain.AssetRights      `json:"rights"`
	Sensitivity domain.AssetSensitivity `json:"sensitivity"`
	QAStatus    domain.QAStatus         `json:"qa_status"`
	SourceLabel string                  `json:"source_label,omitempty"`
	Tags        []domain.AssetTag       `json:"tags,omitempty"`
	Blob        *domain.BlobMeta        `json:"blob,omitempty"`
	Revision    int64                   `json:"revision"`
	CreatedAt   time.Time               `json:"created_at"`
	UpdatedAt   time.Time               `json:"updated_at"`
}

func toAssetView(a domain.Asset) assetView {
	var blobCopy *domain.BlobMeta
	if a.Blob != nil {
		cp := *a.Blob
		blobCopy = &cp
	}
	return assetView{
		URI:         "weft://asset/" + a.ID,
		ID:          a.ID,
		BlobSHA256:  a.BlobSHA256,
		Kind:        a.Kind,
		Slot:        a.Slot,
		ViewID:      a.ViewID,
		Title:       SanitizeString(a.Title),
		Note:        SanitizeString(a.Note),
		Rights:      a.Rights,
		Sensitivity: a.Sensitivity,
		QAStatus:    a.QAStatus,
		SourceLabel: store.SanitizeSourceLabel(SanitizeString(a.SourceLabel)),
		Tags:        a.Tags,
		Blob:        blobCopy,
		Revision:    a.Revision,
		CreatedAt:   a.CreatedAt,
		UpdatedAt:   a.UpdatedAt,
	}
}

func (s *Server) handleAssetGet(ctx context.Context, rawArgs json.RawMessage) ToolResult {
	if s.vault == nil {
		return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "vault store is not configured"))
	}
	var args struct {
		AssetID          string `json:"asset_id"`
		IncludeThumbnail bool   `json:"include_thumbnail"`
	}
	if err := decodeStrictArgs(rawArgs, &args); err != nil {
		return errorToolResult(err)
	}
	assetID := strings.TrimSpace(args.AssetID)
	if assetID == "" {
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "asset_id is required"))
	}

	asset, err := s.vault.GetAsset(ctx, assetID)
	if err != nil {
		return errorToolResult(err)
	}

	payload := map[string]any{
		"uri":                "weft://asset/" + asset.ID,
		"asset":              toAssetView(asset),
		"thumbnail_included": false,
	}

	var extraContent []ContentItem
	if args.IncludeThumbnail && (asset.Blob == nil || cas.IsRaster(asset.Blob.MIME)) {
		thumbBytes, thumbMIME, tErr := s.loadBoundedThumbnail256(ctx, asset.ID)
		if tErr != nil {
			return errorToolResult(tErr)
		}
		payload["thumbnail_included"] = true
		payload["thumbnail_mime"] = thumbMIME
		extraContent = append(extraContent, ContentItem{
			Type:     "image",
			MIMEType: thumbMIME,
			Data:     base64.StdEncoding.EncodeToString(thumbBytes),
		})
	}
	return okToolResult(payload, extraContent...)
}

func (s *Server) loadBoundedThumbnail256(ctx context.Context, assetID string) ([]byte, string, error) {
	rsc, mimeType, _, err := s.vault.OpenAssetContent(ctx, assetID, "thumb256")
	if err != nil {
		return nil, "", err
	}
	defer rsc.Close()

	// Cap read at 8 MiB to ensure original multi-hundred-MB files are never buffered.
	raw, err := io.ReadAll(io.LimitReader(rsc, (8<<20)+1))
	if err != nil {
		return nil, "", domain.WrapError(domain.ErrInternal, "failed to read asset thumbnail", err)
	}
	if len(raw) == 0 || len(raw) > 8<<20 {
		return nil, "", domain.NewError(domain.ErrPayloadTooLarge, "thumbnail payload out of bounds")
	}

	// Verify dimensions are strictly <= 256x256 and PNG/JPEG; downscale if fallback returned a larger image.
	cfg, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil {
		return nil, "", domain.WrapError(domain.ErrUnsupportedMedia, "invalid thumbnail image data", err)
	}
	if cfg.Width <= MaxThumbDim && cfg.Height <= MaxThumbDim && (format == "png" || format == "jpeg") {
		if mimeType == "" {
			if format == "png" {
				mimeType = "image/png"
			} else {
				mimeType = "image/jpeg"
			}
		}
		return raw, mimeType, nil
	}

	// Defense-in-depth: never leak original full-resolution bytes; scale down to <=256px.
	img, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, "", domain.WrapError(domain.ErrUnsupportedMedia, "failed to decode image for <=256px thumbnail", err)
	}
	b := img.Bounds()
	dw, dh := fitDims(b.Dx(), b.Dy(), MaxThumbDim)
	dst := image.NewNRGBA(image.Rect(0, 0, dw, dh))
	xdraw.CatmullRom.Scale(dst, dst.Bounds(), img, b, xdraw.Src, nil)

	hasAlpha := false
	for i := 3; i < len(dst.Pix); i += 4 {
		if dst.Pix[i] < 255 {
			hasAlpha = true
			break
		}
	}

	var out bytes.Buffer
	if hasAlpha {
		if err := png.Encode(&out, dst); err != nil {
			return nil, "", domain.WrapError(domain.ErrInternal, "failed to encode PNG thumbnail", err)
		}
		return out.Bytes(), "image/png", nil
	}
	if err := jpeg.Encode(&out, dst, &jpeg.Options{Quality: 82}); err != nil {
		return nil, "", domain.WrapError(domain.ErrInternal, "failed to encode JPEG thumbnail", err)
	}
	return out.Bytes(), "image/jpeg", nil
}

func fitDims(w, h, maxDim int) (int, int) {
	if w <= 0 || h <= 0 {
		return 1, 1
	}
	if w <= maxDim && h <= maxDim {
		return w, h
	}
	if w >= h {
		return maxDim, max(1, (h*maxDim+w/2)/w)
	}
	return max(1, (w*maxDim+h/2)/h), maxDim
}

func (s *Server) handleAssetSearch(ctx context.Context, rawArgs json.RawMessage) ToolResult {
	if s.vault == nil {
		return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "vault store is not configured"))
	}
	var args struct {
		Query            string   `json:"query"`
		Slot             string   `json:"slot"`
		Kind             string   `json:"kind"`
		QA               string   `json:"qa"`
		Tags             []string `json:"tags"`
		Limit            int      `json:"limit"`
		Cursor           string   `json:"cursor"`
		IncludePrivate   bool     `json:"include_private"`
		IncludeNonNormal bool     `json:"include_non_normal"`
	}
	if err := decodeStrictArgs(rawArgs, &args); err != nil {
		return errorToolResult(err)
	}

	limit := args.Limit
	if limit <= 0 {
		limit = DefaultSearchLimit
	}
	if limit > MaxSearchLimit {
		limit = MaxSearchLimit
	}

	parsedTags, err := parseTagFilters(args.Tags)
	if err != nil {
		return errorToolResult(err)
	}

	q := kernel.ListAssetsQuery{
		Query:              strings.TrimSpace(args.Query),
		Kind:               domain.AssetKind(strings.TrimSpace(args.Kind)),
		Slot:               domain.AssetSlot(strings.TrimSpace(args.Slot)),
		QAStatus:           domain.QAStatus(strings.TrimSpace(args.QA)),
		IncludeRestricted:  args.IncludeNonNormal,
		IncludeUserPrivate: args.IncludePrivate,
		Cursor:             strings.TrimSpace(args.Cursor),
		Limit:              200,
	}
	if len(parsedTags) > 0 {
		q.TagNS = parsedTags[0].NS
		q.TagValue = parsedTags[0].Value
	}

	// Collect matching assets while strictly enforcing default sensitivity==normal
	// and rights!=user-private as well as multi-tag conjunctions.
	filtered := make([]assetView, 0, limit)
	cursor := q.Cursor
	for {
		q.Cursor = cursor
		page, lErr := s.vault.ListAssets(ctx, q)
		if lErr != nil {
			return errorToolResult(lErr)
		}
		for _, a := range page.Items {
			if !args.IncludeNonNormal && a.Sensitivity != domain.SensitivityNormal {
				continue
			}
			if !args.IncludePrivate && a.Rights == domain.RightsUserPrivate {
				continue
			}
			if len(parsedTags) > 1 && !assetHasAllTags(a.Tags, parsedTags) {
				continue
			}
			filtered = append(filtered, toAssetView(a))
		}
		if page.NextCursor == "" || len(page.Items) == 0 {
			break
		}
		cursor = page.NextCursor
	}

	total := len(filtered)
	if len(filtered) > limit {
		filtered = filtered[:limit]
	}

	return okToolResult(map[string]any{
		"items": filtered,
		"total": total,
		"limit": limit,
	})
}

func (s *Server) handleAssetIngest(ctx context.Context, rawArgs json.RawMessage) ToolResult {
	if !s.allowWrite {
		s.auditLog(AuditEntry{
			Tool:      ToolAssetIngest,
			Action:    "denied",
			ErrorCode: ErrCodeWriteDisabled,
			Details:   map[string]any{"reason": "allow_write_flag_required"},
		})
		return errorToolResultWithCode(ErrCodeWriteDisabled, "write tools are disabled; start weft mcp with --allow-write", nil)
	}
	if s.vault == nil {
		return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "vault store is not configured"))
	}

	var args struct {
		LocalPath   string   `json:"local_path"`
		DataBase64  string   `json:"data_base64"`
		Kind        string   `json:"kind"`
		Slot        string   `json:"slot"`
		ViewID      string   `json:"view_id"`
		Title       string   `json:"title"`
		Note        string   `json:"note"`
		Rights      string   `json:"rights"`
		Sensitivity string   `json:"sensitivity"`
		Tags        []string `json:"tags"`
	}
	if err := decodeStrictArgs(rawArgs, &args); err != nil {
		s.auditLog(AuditEntry{Tool: ToolAssetIngest, Action: "error", ErrorCode: string(domain.ErrInvalidArgument)})
		return errorToolResult(err)
	}

	hasPath := strings.TrimSpace(args.LocalPath) != ""
	hasB64 := strings.TrimSpace(args.DataBase64) != ""
	if hasPath == hasB64 {
		s.auditLog(AuditEntry{Tool: ToolAssetIngest, Action: "denied", ErrorCode: string(domain.ErrInvalidArgument)})
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "provide exactly one of local_path or data_base64"))
	}

	parsedTags, err := parseTagFilters(args.Tags)
	if err != nil {
		s.auditLog(AuditEntry{Tool: ToolAssetIngest, Action: "denied", ErrorCode: string(domain.ErrInvalidArgument)})
		return errorToolResult(err)
	}

	var (
		reader       io.Reader
		closeFn      func()
		sourceKind   string
		sourceLabel  string
		defaultName  string
		filenameHint string
	)

	if hasPath {
		realPath, vErr := ValidateIngestLocalPath(args.LocalPath, s.allowedIngestDirs)
		if vErr != nil {
			code := string(domain.ErrPathDenied)
			if apiErr, ok := domain.AsAPIError(vErr); ok {
				code = string(apiErr.Code)
			}
			s.auditLog(AuditEntry{
				Tool:      ToolAssetIngest,
				Action:    "denied",
				ErrorCode: code,
				Details:   map[string]any{"source_kind": "allowlisted_file"},
			})
			return errorToolResult(vErr)
		}
		f, openErr := os.Open(realPath)
		if openErr != nil {
			s.auditLog(AuditEntry{
				Tool:      ToolAssetIngest,
				Action:    "error",
				ErrorCode: string(domain.ErrPathDenied),
				Details:   map[string]any{"source_kind": "allowlisted_file"},
			})
			return errorToolResult(domain.NewError(domain.ErrPathDenied, "allowlisted file could not be opened"))
		}
		info, statErr := f.Stat()
		if statErr != nil || !info.Mode().IsRegular() || info.Size() > cas.DefaultMaxBlobBytes {
			_ = f.Close()
			s.auditLog(AuditEntry{
				Tool:      ToolAssetIngest,
				Action:    "denied",
				ErrorCode: string(domain.ErrPayloadTooLarge),
				Details:   map[string]any{"source_kind": "allowlisted_file"},
			})
			return errorToolResult(domain.NewError(domain.ErrPayloadTooLarge, "file is not a valid regular media file within size limit"))
		}
		reader = f
		closeFn = func() { _ = f.Close() }
		sourceKind = "allowlisted_file"
		sourceLabel = "mcp_local_import"
		base := filepath.Base(realPath)
		filenameHint = base
		defaultName = strings.TrimSuffix(base, filepath.Ext(base))
	} else {
		decoded, bErr := DecodeBoundedBase64(args.DataBase64, MaxBase64IngestBytes)
		if bErr != nil {
			code := string(domain.ErrInvalidArgument)
			if apiErr, ok := domain.AsAPIError(bErr); ok {
				code = string(apiErr.Code)
			}
			s.auditLog(AuditEntry{
				Tool:      ToolAssetIngest,
				Action:    "denied",
				ErrorCode: code,
				Details:   map[string]any{"source_kind": "base64"},
			})
			return errorToolResult(bErr)
		}
		reader = bytes.NewReader(decoded)
		sourceKind = "base64"
		sourceLabel = "mcp_base64"
		defaultName = "mcp_upload"
	}
	if closeFn != nil {
		defer closeFn()
	}

	title := SanitizeString(strings.TrimSpace(args.Title))
	if title == "" {
		title = SanitizeString(defaultName)
	}

	asset, dedupeHit, err := s.vault.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: filenameHint,
		Reader:      reader,
		Kind:        domain.AssetKind(strings.TrimSpace(args.Kind)),
		Slot:        domain.AssetSlot(strings.TrimSpace(args.Slot)),
		ViewID:      domain.AssetViewID(strings.TrimSpace(args.ViewID)),
		Title:       title,
		Note:        SanitizeString(strings.TrimSpace(args.Note)),
		Rights:      domain.AssetRights(strings.TrimSpace(args.Rights)),
		Sensitivity: domain.AssetSensitivity(strings.TrimSpace(args.Sensitivity)),
		SourceLabel: sourceLabel,
		Tags:        parsedTags,
	})
	if err != nil {
		code := string(domain.ErrInternal)
		if apiErr, ok := domain.AsAPIError(err); ok {
			code = string(apiErr.Code)
		}
		s.auditLog(AuditEntry{
			Tool:      ToolAssetIngest,
			Action:    "error",
			ErrorCode: code,
			Details:   map[string]any{"source_kind": sourceKind},
		})
		return errorToolResult(err)
	}

	s.auditLog(AuditEntry{
		Tool:       ToolAssetIngest,
		Action:     "allowed",
		ResourceID: asset.ID,
		Details: map[string]any{
			"source_kind": sourceKind,
			"blob_sha256": asset.BlobSHA256,
			"dedupe_hit":  dedupeHit,
		},
	})

	return okToolResult(map[string]any{
		"uri":        "weft://asset/" + asset.ID,
		"asset":      toAssetView(asset),
		"dedupe_hit": dedupeHit,
	})
}

func (s *Server) handleEvidenceRecord(ctx context.Context, rawArgs json.RawMessage) ToolResult {
	if !s.allowWrite {
		s.auditLog(AuditEntry{
			Tool:      ToolEvidenceRecord,
			Action:    "denied",
			ErrorCode: ErrCodeWriteDisabled,
			Details:   map[string]any{"reason": "allow_write_flag_required"},
		})
		return errorToolResultWithCode(ErrCodeWriteDisabled, "write tools are disabled; start weft mcp with --allow-write", nil)
	}
	if s.evidence == nil {
		return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "evidence store is not configured"))
	}

	// Inspect raw top-level keys first so raw provider payloads and credentials
	// are explicitly rejected with a clear privacy error (AGENTS.md:31).
	if len(bytes.TrimSpace(rawArgs)) > 0 {
		var rawMap map[string]json.RawMessage
		if err := json.Unmarshal(rawArgs, &rawMap); err != nil {
			s.auditLog(AuditEntry{Tool: ToolEvidenceRecord, Action: "error", ErrorCode: string(domain.ErrInvalidArgument)})
			return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "arguments must be a valid JSON object"))
		}
		for k := range rawMap {
			if evidence.IsForbiddenTopLevelField(k) {
				s.auditLog(AuditEntry{
					Tool:      ToolEvidenceRecord,
					Action:    "denied",
					ErrorCode: string(domain.ErrInvalidArgument),
					Details:   map[string]any{"rejected_reason": "forbidden_provider_payload_or_credential"},
				})
				return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "provider payloads and credentials are forbidden in render evidence"))
			}
		}
	}

	var args struct {
		OutputAssetID      string         `json:"output_asset_id"`
		SolutionRef        string         `json:"solution_ref"`
		Role               string         `json:"role"`
		Locale             string         `json:"locale"`
		TemplateDigest     string         `json:"template_digest"`
		ContractDigest     string         `json:"contract_digest"`
		Variables          map[string]any `json:"variables"`
		SensitiveKeys      []string       `json:"sensitive_keys"`
		InputAssetIDs      []string       `json:"input_asset_ids"`
		Provider           string         `json:"provider"`
		Model              string         `json:"model"`
		Seed               string         `json:"seed"`
		RunID              string         `json:"run_id"`
		ResultID           string         `json:"result_id"`
		RegistrySessionRef string         `json:"registry_session_ref"`
		Canonical          bool           `json:"canonical"`
		QAStatus           string         `json:"qa_status"`
		FailureTags        []string       `json:"failure_tags"`
		ParentEvidenceID   string         `json:"parent_evidence_id"`
		Force              bool           `json:"force"`
	}
	if err := decodeStrictArgs(rawArgs, &args); err != nil {
		s.auditLog(AuditEntry{Tool: ToolEvidenceRecord, Action: "error", ErrorCode: string(domain.ErrInvalidArgument)})
		return errorToolResult(err)
	}

	var (
		recorded domain.RenderEvidence
		err      error
	)
	if concrete, ok := s.evidence.(*evidence.Store); ok {
		recorded, err = concrete.Record(ctx, evidence.RecordInput{
			OutputAssetID:      args.OutputAssetID,
			SolutionRef:        args.SolutionRef,
			Role:               args.Role,
			Locale:             args.Locale,
			TemplateDigest:     args.TemplateDigest,
			ContractDigest:     args.ContractDigest,
			Variables:          args.Variables,
			SensitiveKeys:      args.SensitiveKeys,
			InputAssetIDs:      args.InputAssetIDs,
			Provider:           args.Provider,
			Model:              args.Model,
			Seed:               args.Seed,
			RunID:              args.RunID,
			ResultID:           args.ResultID,
			RegistrySessionRef: args.RegistrySessionRef,
			Canonical:          args.Canonical,
			QAStatus:           domain.QAStatus(strings.TrimSpace(args.QAStatus)),
			FailureTags:        args.FailureTags,
			ParentEvidenceID:   args.ParentEvidenceID,
			Force:              args.Force,
		})
	} else {
		redacted, rErr := evidence.RedactVariables(args.Variables, args.SensitiveKeys)
		if rErr != nil {
			s.auditLog(AuditEntry{Tool: ToolEvidenceRecord, Action: "denied", ErrorCode: string(domain.ErrInvalidArgument)})
			return errorToolResult(rErr)
		}
		recorded, err = s.evidence.RecordEvidence(ctx, domain.RenderEvidence{
			OutputAssetID:         args.OutputAssetID,
			SolutionRef:           args.SolutionRef,
			Role:                  args.Role,
			Locale:                args.Locale,
			TemplateDigest:        args.TemplateDigest,
			ContractDigest:        args.ContractDigest,
			VariablesRedactedJSON: redacted.RedactedJSON,
			VariablesDigest:       redacted.Digest,
			InputAssetIDs:         args.InputAssetIDs,
			Provider:              args.Provider,
			Model:                 args.Model,
			Seed:                  args.Seed,
			RunID:                 args.RunID,
			ResultID:              args.ResultID,
			RegistrySessionRef:    args.RegistrySessionRef,
			Canonical:             args.Canonical,
			QAStatus:              domain.QAStatus(strings.TrimSpace(args.QAStatus)),
			FailureTags:           args.FailureTags,
			ParentEvidenceID:      args.ParentEvidenceID,
		}, args.Force)
	}
	if err != nil {
		code := string(domain.ErrInternal)
		if apiErr, ok := domain.AsAPIError(err); ok {
			code = string(apiErr.Code)
		}
		s.auditLog(AuditEntry{
			Tool:      ToolEvidenceRecord,
			Action:    "denied",
			ErrorCode: code,
			Details: map[string]any{
				"solution_ref":    SanitizeString(args.SolutionRef),
				"output_asset_id": SanitizeString(args.OutputAssetID),
			},
		})
		return errorToolResult(err)
	}

	s.auditLog(AuditEntry{
		Tool:       ToolEvidenceRecord,
		Action:     "allowed",
		ResourceID: recorded.ID,
		Details: map[string]any{
			"output_asset_id": recorded.OutputAssetID,
			"solution_ref":    recorded.SolutionRef,
			"template_digest": recorded.TemplateDigest,
			"canonical":       recorded.Canonical,
			"stale_digest":    recorded.StaleDigest,
		},
	})

	return okToolResult(map[string]any{
		"uri":              "weft://evidence/" + recorded.ID,
		"output_asset_uri": "weft://asset/" + recorded.OutputAssetID,
		"evidence":         recorded,
	})
}

func (s *Server) handleKitResolve(ctx context.Context, rawArgs json.RawMessage) ToolResult {
	if s.vault == nil {
		return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "vault store is not configured"))
	}
	var args struct {
		Kit string `json:"kit"`
	}
	if err := decodeStrictArgs(rawArgs, &args); err != nil {
		return errorToolResult(err)
	}
	kitQuery := strings.TrimSpace(args.Kit)
	if kitQuery == "" {
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "kit id or name is required"))
	}

	col, err := s.resolveSubjectKit(ctx, kitQuery)
	if err != nil {
		return errorToolResult(err)
	}
	if col.Kind != domain.CollectionSubjectKit {
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "collection is not a subject_kit"))
	}

	type slotBinding struct {
		Slot             string          `json:"slot"`
		AssetID          string          `json:"asset_id"`
		AssetURI         string          `json:"asset_uri"`
		Title            string          `json:"title"`
		ViewID           string          `json:"view_id,omitempty"`
		QAStatus         domain.QAStatus `json:"qa_status"`
		Position         float64         `json:"position"`
		BindingRole      string          `json:"binding_role"`
		Inherit          []string        `json:"inherit"`
		Forbid           []string        `json:"forbid"`
		UndeclaredPolicy string          `json:"undeclared_policy"`
	}

	bindings := make([]slotBinding, 0, len(col.Items))
	boundSlots := make(map[domain.AssetSlot]struct{})

	for _, item := range col.Items {
		asset, aErr := s.vault.GetAsset(ctx, item.AssetID)
		if aErr != nil {
			continue
		}
		if asset.Sensitivity == domain.SensitivityRestricted {
			continue
		}
		slotName := string(asset.Slot)
		if slotName == "" {
			slotName = "unassigned"
		} else {
			boundSlots[asset.Slot] = struct{}{}
		}

		bindingRole := SanitizeString(strings.TrimSpace(item.BindingRole))
		if bindingRole == "" {
			bindingRole = defaultBindingRoleForSlot(asset.Slot)
		}

		inherit, forbid := resolveInheritForbid(bindingRole, item.InheritJSON, item.ForbidJSON)
		bindings = append(bindings, slotBinding{
			Slot:             slotName,
			AssetID:          asset.ID,
			AssetURI:         "weft://asset/" + asset.ID,
			Title:            SanitizeString(asset.Title),
			ViewID:           string(asset.ViewID),
			QAStatus:         asset.QAStatus,
			Position:         item.Position,
			BindingRole:      bindingRole,
			Inherit:          inherit,
			Forbid:           forbid,
			UndeclaredPolicy: "forbid",
		})
	}

	unboundSlots := make([]string, 0)
	for _, sl := range allCanonicalSlots {
		if _, ok := boundSlots[sl]; !ok {
			unboundSlots = append(unboundSlots, string(sl))
		}
	}

	refBindingsDoc := map[string]any{
		"schema":               "weft.reference_bindings.v1",
		"kit_id":               col.ID,
		"kit_name":             SanitizeString(col.Name),
		"undeclared_policy":    "forbid",
		"unbound_slots_policy": "forbid",
		"unbound_slots":        unboundSlots,
		"bindings":             bindings,
	}
	var refBuf bytes.Buffer
	enc := json.NewEncoder(&refBuf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(refBindingsDoc); err != nil {
		return errorToolResult(domain.WrapError(domain.ErrInternal, "failed to serialize reference_bindings_json", err))
	}
	refBindingsJSON := strings.TrimSuffix(refBuf.String(), "\n")

	return okToolResult(map[string]any{
		"kit_id":                  col.ID,
		"kit_name":                SanitizeString(col.Name),
		"kind":                    string(col.Kind),
		"undeclared_policy":       "forbid",
		"slot_bindings":           bindings,
		"unbound_slots":           unboundSlots,
		"reference_bindings":      refBindingsDoc,
		"reference_bindings_json": refBindingsJSON,
	})
}

func (s *Server) resolveSubjectKit(ctx context.Context, idOrName string) (domain.Collection, error) {
	if col, err := s.vault.GetCollection(ctx, idOrName); err == nil {
		return col, nil
	}
	kits, err := s.vault.ListCollections(ctx, domain.CollectionSubjectKit)
	if err != nil {
		return domain.Collection{}, err
	}
	var ciMatch *domain.Collection
	for i := range kits {
		if kits[i].Name == idOrName {
			return kits[i], nil
		}
		if strings.EqualFold(kits[i].Name, idOrName) && ciMatch == nil {
			cp := kits[i]
			ciMatch = &cp
		}
	}
	if ciMatch != nil {
		return *ciMatch, nil
	}
	return domain.Collection{}, domain.NewError(domain.ErrNotFound, "subject_kit not found")
}

func (s *Server) handleTemplateAssets(ctx context.Context, rawArgs json.RawMessage) ToolResult {
	if s.vault == nil {
		return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "vault store is not configured"))
	}
	var args struct {
		SolutionRef           string `json:"solution_ref"`
		Role                  string `json:"role"`
		Locale                string `json:"locale"`
		Purpose               string `json:"purpose"`
		CurrentTemplateDigest string `json:"current_template_digest"`
	}
	if err := decodeStrictArgs(rawArgs, &args); err != nil {
		return errorToolResult(err)
	}
	solutionRef := strings.TrimSpace(args.SolutionRef)
	if !store.ValidateVersionedSolutionRef(solutionRef) {
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "solution_ref must be a valid versioned promptrepo:// reference"))
	}
	purposeFilter := strings.TrimSpace(args.Purpose)
	if purposeFilter != "" && !domain.LinkPurpose(purposeFilter).Valid() {
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "invalid template link purpose"))
	}

	links, err := s.vault.ListLinks(ctx, solutionRef, strings.TrimSpace(args.Role), strings.TrimSpace(args.Locale))
	if err != nil {
		return errorToolResult(err)
	}

	explicitDigest := strings.ToLower(strings.TrimSpace(args.CurrentTemplateDigest))
	digestCache := make(map[string]string)

	type templateAssetItem struct {
		LinkID                string          `json:"link_id"`
		AssetID               string          `json:"asset_id"`
		AssetURI              string          `json:"asset_uri"`
		RepoID                string          `json:"repo_id"`
		SolutionRef           string          `json:"solution_ref"`
		Role                  string          `json:"role"`
		Locale                string          `json:"locale"`
		Purpose               string          `json:"purpose"`
		PinnedTemplateDigest  string          `json:"pinned_template_digest,omitempty"`
		CurrentTemplateDigest string          `json:"current_template_digest,omitempty"`
		Drifted               bool            `json:"drifted"`
		BindingJSON           json.RawMessage `json:"binding_json,omitempty"`
		Asset                 *assetView      `json:"asset,omitempty"`
	}

	items := make([]templateAssetItem, 0, len(links))
	anyDrifted := false

	for _, lnk := range links {
		if purposeFilter != "" && string(lnk.Purpose) != purposeFilter {
			continue
		}
		var view *assetView
		if asset, aErr := s.vault.GetAsset(ctx, lnk.AssetID); aErr == nil {
			if asset.Sensitivity == domain.SensitivityRestricted {
				continue
			}
			av := toAssetView(asset)
			view = &av
		}

		curDigest := explicitDigest
		if curDigest == "" && s.resolver != nil {
			cacheKey := lnk.SolutionRef + "|" + lnk.Role + "|" + lnk.Locale
			if cached, ok := digestCache[cacheKey]; ok {
				curDigest = cached
			} else if resolved, rErr := s.resolver.ResolveTemplateDigest(ctx, lnk.SolutionRef, lnk.Role, lnk.Locale); rErr == nil {
				curDigest = strings.ToLower(strings.TrimSpace(resolved))
				digestCache[cacheKey] = curDigest
			}
		}

		pinned := strings.ToLower(strings.TrimSpace(lnk.PinnedTemplateDigest))
		drifted := lnk.TemplateDrifted
		if curDigest != "" && pinned != "" && curDigest != pinned {
			drifted = true
		}
		if drifted {
			anyDrifted = true
		}

		items = append(items, templateAssetItem{
			LinkID:                lnk.ID,
			AssetID:               lnk.AssetID,
			AssetURI:              "weft://asset/" + lnk.AssetID,
			RepoID:                SanitizeString(lnk.RepoID),
			SolutionRef:           lnk.SolutionRef,
			Role:                  SanitizeString(lnk.Role),
			Locale:                SanitizeString(lnk.Locale),
			Purpose:               string(lnk.Purpose),
			PinnedTemplateDigest:  lnk.PinnedTemplateDigest,
			CurrentTemplateDigest: curDigest,
			Drifted:               drifted,
			BindingJSON:           SanitizeRawJSON(lnk.BindingJSON),
			Asset:                 view,
		})
	}

	return okToolResult(map[string]any{
		"solution_ref": solutionRef,
		"any_drifted":  anyDrifted,
		"items":        items,
	})
}

func resolveInheritForbid(bindingRole string, inheritRaw, forbidRaw json.RawMessage) ([]string, []string) {
	defInherit, defForbid := store.DefaultBindingRules(bindingRole)
	if len(bytes.TrimSpace(inheritRaw)) == 0 {
		inheritRaw = defInherit
	}
	if len(bytes.TrimSpace(forbidRaw)) == 0 {
		forbidRaw = defForbid
	}

	inherit := decodeStringSlice(inheritRaw)
	forbid := decodeStringSlice(forbidRaw)

	inheritSet := make(map[string]struct{}, len(inherit))
	cleanInherit := make([]string, 0, len(inherit))
	for _, s := range inherit {
		v := SanitizeString(strings.TrimSpace(s))
		if v == "" {
			continue
		}
		if _, dup := inheritSet[v]; dup {
			continue
		}
		inheritSet[v] = struct{}{}
		cleanInherit = append(cleanInherit, v)
	}

	forbidSet := make(map[string]struct{}, len(forbid)+1)
	cleanForbid := make([]string, 0, len(forbid)+1)
	for _, s := range forbid {
		v := SanitizeString(strings.TrimSpace(s))
		if v == "" {
			continue
		}
		// Never forbid something explicitly declared in inherit.
		if _, inInherit := inheritSet[v]; inInherit {
			continue
		}
		if _, dup := forbidSet[v]; dup {
			continue
		}
		forbidSet[v] = struct{}{}
		cleanForbid = append(cleanForbid, v)
	}
	// Guarantee undeclared attributes are explicitly forbidden per modular-visual-assets-v2:132.
	if _, ok := forbidSet["undeclared_attributes"]; !ok {
		cleanForbid = append(cleanForbid, "undeclared_attributes")
	}
	return cleanInherit, cleanForbid
}

func defaultBindingRoleForSlot(slot domain.AssetSlot) string {
	switch slot {
	case domain.SlotHeadCore, domain.SlotBodyCore:
		return "identity_source"
	case domain.SlotSurfaceCoat:
		return "surface_coat_source"
	case domain.SlotWearable, domain.SlotAccessory:
		return "wardrobe_source"
	case domain.SlotEnvironmentShell:
		return "environment_source"
	default:
		return "reference_source"
	}
}

func decodeStringSlice(raw json.RawMessage) []string {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return nil
	}
	var out []string
	if err := json.Unmarshal(trimmed, &out); err != nil {
		return nil
	}
	return out
}

func parseTagFilters(rawTags []string) ([]domain.AssetTag, error) {
	if len(rawTags) == 0 {
		return nil, nil
	}
	out := make([]domain.AssetTag, 0, len(rawTags))
	for _, raw := range rawTags {
		for _, part := range strings.Split(raw, ",") {
			s := strings.TrimSpace(part)
			if s == "" {
				continue
			}
			ns, val, ok := strings.Cut(s, ":")
			if !ok {
				return nil, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("tag %q must use ns:value format", SanitizeString(s)))
			}
			tag, err := store.ValidateTag(domain.AssetTag{NS: ns, Value: val})
			if err != nil {
				return nil, err
			}
			out = append(out, tag)
		}
	}
	return out, nil
}

func assetHasAllTags(assetTags []domain.AssetTag, required []domain.AssetTag) bool {
	if len(required) == 0 {
		return true
	}
	set := make(map[string]struct{}, len(assetTags))
	for _, t := range assetTags {
		set[t.NS+":"+t.Value] = struct{}{}
	}
	for _, req := range required {
		if _, ok := set[req.NS+":"+req.Value]; !ok {
			return false
		}
	}
	return true
}

func decodeStrictArgs(raw json.RawMessage, dst any) error {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		trimmed = []byte(`{}`)
	}
	dec := json.NewDecoder(bytes.NewReader(trimmed))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return domain.NewError(domain.ErrInvalidArgument, "invalid tool arguments")
	}
	return nil
}

func okToolResult(payload any, extraContent ...ContentItem) ToolResult {
	sanitized := SanitizeValue(payload)
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(sanitized)
	text := strings.TrimSuffix(buf.String(), "\n")

	content := make([]ContentItem, 0, 1+len(extraContent))
	content = append(content, ContentItem{Type: "text", Text: text})
	content = append(content, extraContent...)
	return ToolResult{
		Content:           content,
		StructuredContent: sanitized,
		IsError:           false,
	}
}

func errorToolResult(err error) ToolResult {
	if err == nil {
		return okToolResult(map[string]any{"ok": true})
	}
	if apiErr, ok := domain.AsAPIError(err); ok {
		code := string(apiErr.Code)
		if code == "" {
			code = string(domain.ErrInternal)
		}
		return errorToolResultWithCode(code, SanitizeString(apiErr.Message), SanitizeMap(apiErr.Details))
	}
	// Never echo arbitrary OS errors (may contain host paths).
	return errorToolResultWithCode(string(domain.ErrInternal), "internal tool error", nil)
}

func errorToolResultWithCode(code, message string, details map[string]any) ToolResult {
	errObj := map[string]any{
		"code":    SanitizeString(code),
		"message": SanitizeString(message),
	}
	if clean := SanitizeMap(details); len(clean) > 0 {
		errObj["details"] = clean
	}
	payload := map[string]any{"error": errObj}

	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(payload)
	text := strings.TrimSuffix(buf.String(), "\n")

	return ToolResult{
		Content:           []ContentItem{{Type: "text", Text: text}},
		StructuredContent: payload,
		IsError:           true,
	}
}
