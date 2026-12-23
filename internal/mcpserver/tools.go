package mcpserver

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	ToolAssetCompare      = "weft_asset_compare"
	ToolAssetGet          = "weft_asset_get"
	ToolCanvasManage      = "weft_canvas_manage"
	ToolCapture           = "weft_capture"
	ToolCollectionManage  = "weft_collection_manage"
	ToolDesignSystem      = "weft_design_system"
	ToolFind              = "weft_find"
	ToolHistoryUndo       = "weft_history_undo"
	ToolInsights          = "weft_insights"
	ToolPackExport        = "weft_pack_export"
	ToolPlaybookDistill   = "weft_playbook_distill"
	ToolPlaybookQuery     = "weft_playbook_query"
	ToolProjectGet        = "weft_project_get"
	ToolProjectManage     = "weft_project_manage"
	ToolPrototypeManage   = "weft_prototype_manage"
	ToolSearch            = "weft_search"
	ToolSkillRun          = "weft_skill_run"
	ToolTagList           = "weft_tag_list"
	ToolTagMutate         = "weft_tag_mutate"
	ToolTaskManage        = "weft_task_manage"
	ToolTopicManage       = "weft_topic_manage"
	ToolWorkspaceSnapshot = "weft_workspace_snapshot"
	ErrCodeWriteDisabled  = "MCP_WRITE_DISABLED"
)

// ToolAnnotations follows the MCP 2025/2026 tool safety annotation spec.
type ToolAnnotations struct {
	Title           string `json:"title,omitempty"`
	ReadOnlyHint    bool   `json:"readOnlyHint"`
	DestructiveHint bool   `json:"destructiveHint"`
	IdempotentHint  bool   `json:"idempotentHint"`
	OpenWorldHint   bool   `json:"openWorldHint"`
}

type ToolSchema struct {
	Name        string           `json:"name"`
	Description string           `json:"description"`
	ReadOnly    bool             `json:"read_only,omitempty"`
	Annotations *ToolAnnotations `json:"annotations,omitempty"`
	InputSchema map[string]any   `json:"inputSchema"`
}

type ToolContent struct {
	Type     string `json:"type"`
	Text     string `json:"text,omitempty"`
	Data     string `json:"data,omitempty"`
	MimeType string `json:"mimeType,omitempty"`
}

type ResourceTemplateEntry struct {
	URITemplate string `json:"uriTemplate"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	MimeType    string `json:"mimeType,omitempty"`
}

type ToolResult struct {
	Content []ToolContent `json:"content"`
	IsError bool          `json:"isError,omitempty"`
}

type ResourceEntry struct {
	URI      string `json:"uri"`
	Name     string `json:"name"`
	MimeType string `json:"mimeType"`
}

type PromptEntry struct {
	Name        string `json:"name"`
	Description string `json:"description"`
}

func WhitelistedToolNames() []string {
	return []string{
		ToolAssetCompare, ToolAssetGet, ToolCanvasManage, ToolCapture, ToolCollectionManage, ToolDesignSystem,
		ToolFind, ToolHistoryUndo, ToolInsights, ToolPackExport, ToolPlaybookDistill,
		ToolPlaybookQuery, ToolProjectGet, ToolProjectManage, ToolPrototypeManage,
		ToolSearch, ToolSkillRun, ToolTagList, ToolTagMutate, ToolTaskManage,
		ToolTopicManage, ToolWorkspaceSnapshot,
	}
}

func IsWhitelistedTool(name string) bool {
	for _, n := range WhitelistedToolNames() {
		if n == name {
			return true
		}
	}
	return false
}

func ListToolSchemas(_ bool) []ToolSchema {
	obj := func(props map[string]any, req ...string) map[string]any {
		m := map[string]any{"type": "object", "properties": props}
		if len(req) > 0 {
			m["required"] = req
		}
		return m
	}
	s := func(d string) map[string]any { return map[string]any{"type": "string", "description": d} }
	b := func(d string) map[string]any { return map[string]any{"type": "boolean", "description": d} }
	i := func(d string) map[string]any { return map[string]any{"type": "integer", "description": d} }
	arr := func(d string) map[string]any {
		return map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "description": d}
	}

	num := func(d string) map[string]any { return map[string]any{"type": "number", "description": d} }
	editsArr := func(d string) map[string]any {
		return map[string]any{
			"type":        "array",
			"description": d,
			"items": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"old_text":    s("Exact substring to replace"),
					"new_text":    s("Replacement text"),
					"replace_all": b("Replace all matches instead of single unique match"),
				},
				"required": []string{"old_text", "new_text"},
			},
		}
	}

	return []ToolSchema{
		assetCompareSchema(),
		{Name: ToolAssetGet, ReadOnly: true, Description: "Inspect metadata, tags, summary, excerpt, palette, and optional base64 image pixels for a Vault asset.", InputSchema: obj(map[string]any{"asset_id": s("Asset ID"), "include_image": b("When true and the asset is a bounded image, also return an MCP ImageContent block")}, "asset_id")},
		{Name: ToolCanvasManage, Description: "Inspect spatial Canvas boards (with overlap & orphan diagnostics), manage nodes/edges, run auto-layout, or export boards to Markdown/Projects.", InputSchema: obj(map[string]any{"action": s("list_boards|get_board|create_node|update_node|delete_node|create_edge|delete_edge|auto_layout|export_markdown|export_project"), "board_id": s("Canvas board ID (default: 'default')"), "node_id": s("Canvas node ID"), "edge_id": s("Canvas edge ID"), "kind": s("note|asset|project|task|group|prototype"), "ref_id": s("Referenced entity ID"), "title": s("Node or exported project title"), "body_md": s("Markdown note body"), "x": num("Canvas X coordinate"), "y": num("Canvas Y coordinate"), "w": num("Node width"), "h": num("Node height"), "color": s("Node or edge color"), "source_node_id": s("Edge source node ID"), "target_node_id": s("Edge target node ID"), "label": s("Edge label"), "style": s("solid|dashed|flow")}, "action")},
		{Name: ToolCapture, Description: "Capture a Spark from file, base64, URL (SSRF-guarded), AI thought, or code snippet.", InputSchema: obj(map[string]any{"mode": s("file|base64|url|thought|snippet"), "title": s("Title"), "content": s("Text or base64"), "url": s("Public http(s) URL"), "local_path": s("Allowlisted path"), "filename": s("Optional filename hint for base64"), "language": s("Code lang"), "tags": arr("Tags"), "stage": s("Lifecycle stage"), "auto_tag": b("Auto-tag")}, "mode")},
		{Name: ToolCollectionManage, Description: "Create/update/delete Folder or Smart Folder (with optional parent_id hierarchy), or add/remove items.", InputSchema: obj(map[string]any{"action": s("create|update|delete|add_item|remove_item"), "collection_id": s("ID"), "name": s("Name"), "kind": s("folder|smart"), "parent_id": s("Optional parent folder ID (empty string moves to root)"), "query_expr": s("SOOTY query"), "asset_id": s("Asset ID")}, "action")},
		{Name: ToolDesignSystem, Description: "List, inspect, extract (from Vault palettes or DESIGN.md), create, or export portable DESIGN.md design systems.", InputSchema: obj(map[string]any{"action": s("list|get|extract|create|export_md"), "design_system_id": s("ID or slug"), "name": s("Name"), "asset_ids": arr("Vault asset IDs for palette extraction"), "design_md": s("DESIGN.md content to import"), "locale": s("zh-CN|en")}, "action")},
		{Name: ToolFind, ReadOnly: true, Description: "Sub-millisecond SOOTY query-syntax search over the RAM bitset index.", InputSchema: obj(map[string]any{"query": s("SOOTY query"), "sort": s("newest|updated|rating|title|recent"), "limit": i("Max 50")})},
		{Name: ToolHistoryUndo, Description: "Inspect recent undoable workspace changes or undo/redo a specific change_id for safe self-recovery.", InputSchema: obj(map[string]any{"action": s("list|undo|redo"), "change_id": s("Change ID for undo/redo"), "limit": i("Max entries to list")}, "action")},
		{Name: ToolInsights, ReadOnly: true, Description: "Return the O(1) 3-in-1 Creator Insights snapshot.", InputSchema: obj(map[string]any{})},
		{Name: ToolPackExport, Description: "Export a Project or Collection as a privacy-filtered .weftpack.", InputSchema: obj(map[string]any{"project_id": s("Project ID"), "collection_id": s("Collection ID"), "include_private": b("Include private")})},
		{Name: ToolPlaybookDistill, Description: "Distill Vault assets or prototypes into Pattern Cards, Prompt Recipes, Taste Rules (Approve-Before-Apply inbox), reverse-prompt from visuals, or synthesize a domain Playbook.", InputSchema: obj(map[string]any{"action": s("distill|approve|reverse_prompt|synthesize"), "inbox_id": s("Inbox item ID to approve"), "asset_ids": arr("Asset IDs"), "prototype_id": s("Prototype ID"), "screen_id": s("Screen ID"), "tag": s("Scoped tag"), "query": s("SOOTY query"), "save_as_build": b("Save synthesis as Build project"), "locale": s("zh-CN|en")}, "action")},
		{Name: ToolPlaybookQuery, ReadOnly: true, Description: "Read-only query across Pattern/Feature Cards, Parameterized Prompt Recipes (with variable rendering), Taste Memory (TASTE.md), and 6-dim tag taxonomy.", InputSchema: obj(map[string]any{"target": s("patterns|prompts|taste|taste_md|taxonomy|inbox|render_prompt"), "id": s("Item ID"), "tag": s("Scoped tag"), "category": s("Prompt category"), "query": s("Search text"), "include_private": b("Include private taste rules (local only)")}, "target")},
		{Name: ToolProjectGet, ReadOnly: true, Description: "Inspect a Build/Realize/Monetize Creator Project and linked assets.", InputSchema: obj(map[string]any{"project_id": s("Project ID or omit to list")})},
		{Name: ToolProjectManage, Description: "Create or update Build/Realize/Monetize Projects, apply surgical revision-tracked Markdown doc edits, restore revisions, link assets, promote stages, or sync Markdown checklists into Tasks.", InputSchema: obj(map[string]any{"action": s("list|get|create|update|patch_doc|list_revisions|restore_revision|link_asset|unlink_asset|promote|sync_checklist"), "project_id": s("Project ID or slug"), "title": s("Project title"), "summary": s("Project summary"), "stage": s("idea|building|realized|monetized"), "markdown_doc": s("Full Markdown document"), "append_md": s("Markdown snippet to append"), "edits": editsArr("Surgical search/replace edits on markdown_doc"), "revision_id": s("Revision ID to restore"), "asset_id": s("Asset ID to link/unlink"), "asset_ids": arr("Initial linked asset IDs"), "role": s("reference|hero|deliverable"), "tags": arr("Project tags"), "cascade_assets": b("Cascade asset stage on promote"), "sync_back": b("Write task statuses back into markdown checklist"), "reason": s("Revision note")}, "action")},
		{Name: ToolPrototypeManage, Description: "Full Prototype Studio control: inspect, observe real rendered DOM telemetry, create, synthesize from a Build project PRD, add screens, direct/surgical HTML edits, deterministic auto-fix & re-verify, revision diff/restore, variants, promote, critique, annotations, tweaks, canvas sync, and engineering handoff.", InputSchema: obj(map[string]any{"action": s("list|get|observe|create|from_project|generate|add_screen|edit|autofix|diff_revisions|restore_revision|variants|promote|critique|annotate|list_annotations|list_revisions|update_tweaks|sync_canvas|handoff"), "prototype_id": s("Prototype ID or slug"), "project_id": s("Source Build project ID for from_project"), "screen_id": s("Screen ID"), "title": s("Title"), "slug": s("Optional screen slug"), "artifact_kind": s("prototype|deck|decision_room|visual_kit|micro_tool"), "device_type": s("desktop|mobile|tablet|slide_16_9|social_4_5"), "design_system_id": s("Design System ID"), "prompt": s("Generation or edit instruction"), "html": s("Direct HTML5 content for add_screen or edit"), "edits": editsArr("Surgical search/replace edits on screen HTML"), "revision_id": s("Revision ID to restore"), "revision_no": i("Revision number to restore"), "from_revision_no": i("Base revision number for diff_revisions"), "to_revision_no": i("Target revision number for diff_revisions"), "selector": s("CSS selector for annotation"), "element_label": s("Human label for annotation"), "body": s("Annotation comment body"), "tweaks_state": map[string]any{"type": "object", "description": "Map of tweak key/CSS var overrides"}, "creative_range": s("refine|explore|reimagine"), "count": i("Variant or screen count 1-4"), "apply_queued_pins": b("Resolve queued annotations")}, "action")},
		{Name: ToolSearch, ReadOnly: true, Description: "Unified cross-entity search across Vault assets, Projects, Prototypes, Tasks, Topics, Research Digests, and Tags.", InputSchema: obj(map[string]any{"query": s("Search keywords"), "scope": s("all|assets|projects|prototypes|tasks|topics|digests|tags"), "tag": s("Optional tag filter"), "limit": i("Max results (default 25)")})},
		{Name: ToolSkillRun, ReadOnly: true, Description: "Run a Creator Skill (preview proposals by default; apply:true requires write).", InputSchema: obj(map[string]any{"slug": s("Skill slug"), "prompt": s("Prompt"), "query": s("SOOTY query"), "asset_ids": arr("Asset IDs"), "project_id": s("Project ID"), "apply": b("Apply proposals")}, "slug")},
		{Name: ToolTagList, ReadOnly: true, Description: "List all tags, groups, live counts, and untagged count.", InputSchema: obj(map[string]any{})},
		{Name: ToolTagMutate, Description: "Preview (dry_run:true default) or apply undoable batch tag/stage updates or rename.", InputSchema: obj(map[string]any{"query": s("SOOTY query"), "asset_ids": arr("IDs"), "add_tags": arr("Add tags"), "remove_tags": arr("Remove tags"), "stage": s("Stage"), "rename_from": s("From tag"), "rename_to": s("To tag"), "dry_run": b("Preview only (default true)")})},
		{Name: ToolTaskManage, Description: "List, inspect, create, update, or delete Creator Tasks linked to projects, topics, or assets.", InputSchema: obj(map[string]any{"action": s("list|get|create|update|delete"), "task_id": s("Task ID"), "title": s("Task title"), "description_md": s("Task Markdown description"), "status": s("todo|in_progress|review|done"), "priority": s("p0|p1|p2|p3 (or urgent|high|medium|low)"), "project_id": s("Linked project ID"), "topic_id": s("Linked topic ID"), "assignee_kind": s("user|agent"), "assignee_agent_id": s("Assigned agent slug/ID"), "tags": arr("Task tags"), "asset_ids": arr("Linked asset IDs")}, "action")},
		{Name: ToolTopicManage, Description: "List, inspect, create, or update Topics, add Topic Modules, or inspect Research Digests.", InputSchema: obj(map[string]any{"action": s("list|get|create|update|add_module|list_digests"), "topic_id": s("Topic ID or slug"), "name": s("Topic or module name"), "description": s("Topic description"), "summary": s("Module summary"), "kind": s("Module kind (research|design|build|delivery)"), "status": s("active|paused|archived"), "project_id": s("Linked project ID"), "tags": arr("Tags"), "limit": i("Max digests to return")}, "action")},
		{Name: ToolWorkspaceSnapshot, ReadOnly: true, Description: "Return a live situational-awareness snapshot of the creator's workspace: active focus (project/prototype/screen/canvas), recent projects, prototypes with critique & queued pin counts, open tasks, canvas boards, and untagged inbox.", InputSchema: obj(map[string]any{"project_id": s("Focused project ID"), "prototype_id": s("Focused prototype ID"), "screen_id": s("Focused screen ID"), "canvas_board_id": s("Focused canvas board ID")})},
	}
}

func RequiresWrite(toolName string, rawArgs json.RawMessage) bool {
	switch toolName {
	case ToolAssetCompare, ToolAssetGet, ToolFind, ToolInsights, ToolPlaybookQuery, ToolProjectGet, ToolSearch, ToolTagList, ToolWorkspaceSnapshot:
		return false
	case ToolDesignSystem:
		var a struct {
			Action string `json:"action"`
		}
		_ = json.Unmarshal(rawArgs, &a)
		switch strings.ToLower(strings.TrimSpace(a.Action)) {
		case "list", "get", "export_md":
			return false
		default:
			return true
		}
	case ToolPrototypeManage:
		var a struct {
			Action string `json:"action"`
		}
		_ = json.Unmarshal(rawArgs, &a)
		switch strings.ToLower(strings.TrimSpace(a.Action)) {
		case "list", "get", "observe", "handoff", "list_revisions", "list_annotations", "diff_revisions":
			return false
		default:
			return true
		}
	case ToolProjectManage:
		var a struct {
			Action string `json:"action"`
		}
		_ = json.Unmarshal(rawArgs, &a)
		switch strings.ToLower(strings.TrimSpace(a.Action)) {
		case "list", "get", "list_revisions":
			return false
		default:
			return true
		}
	case ToolCanvasManage:
		var a struct {
			Action string `json:"action"`
		}
		_ = json.Unmarshal(rawArgs, &a)
		switch strings.ToLower(strings.TrimSpace(a.Action)) {
		case "list_boards", "get_board", "export_markdown":
			return false
		default:
			return true
		}
	case ToolTaskManage:
		var a struct {
			Action string `json:"action"`
		}
		_ = json.Unmarshal(rawArgs, &a)
		switch strings.ToLower(strings.TrimSpace(a.Action)) {
		case "list", "get":
			return false
		default:
			return true
		}
	case ToolTopicManage:
		var a struct {
			Action string `json:"action"`
		}
		_ = json.Unmarshal(rawArgs, &a)
		switch strings.ToLower(strings.TrimSpace(a.Action)) {
		case "list", "get", "list_digests":
			return false
		default:
			return true
		}
	case ToolHistoryUndo:
		var a struct {
			Action string `json:"action"`
		}
		_ = json.Unmarshal(rawArgs, &a)
		return strings.ToLower(strings.TrimSpace(a.Action)) != "list"
	case ToolPlaybookDistill:
		var a struct {
			Action      string `json:"action"`
			SaveAsBuild bool   `json:"save_as_build"`
		}
		_ = json.Unmarshal(rawArgs, &a)
		if strings.ToLower(strings.TrimSpace(a.Action)) == "synthesize" && !a.SaveAsBuild {
			return false
		}
		return true
	case ToolSkillRun:
		var a struct {
			Apply bool `json:"apply"`
		}
		_ = json.Unmarshal(rawArgs, &a)
		return a.Apply
	case ToolTagMutate:
		var a struct {
			DryRun *bool `json:"dry_run"`
		}
		_ = json.Unmarshal(rawArgs, &a)
		return a.DryRun != nil && !*a.DryRun
	default:
		return true
	}
}

func CallName(raw []byte) string {
	var req struct {
		Method string `json:"method"`
		Params struct {
			Name string `json:"name"`
		} `json:"params"`
	}
	if json.Unmarshal(raw, &req) == nil && req.Method == "tools/call" {
		return strings.TrimSpace(req.Params.Name)
	}
	return ""
}

func ReadOnlyRPC(raw []byte) bool {
	var req struct {
		Method string          `json:"method"`
		Params json.RawMessage `json:"params"`
	}
	if json.Unmarshal(raw, &req) != nil {
		return false
	}
	switch req.Method {
	case "initialize", "ping", "tools/list", "resources/list", "resources/templates/list", "resources/read", "prompts/list", "prompts/get", "notifications/initialized", "notifications/cancelled", "initialized":
		return true
	case "tools/call":
		var p struct {
			Name      string          `json:"name"`
			Arguments json.RawMessage `json:"arguments"`
		}
		if json.Unmarshal(req.Params, &p) != nil || !IsWhitelistedTool(strings.TrimSpace(p.Name)) {
			return false
		}
		return !RequiresWrite(strings.TrimSpace(p.Name), p.Arguments)
	default:
		return false
	}
}

func (s *Server) CallTool(ctx context.Context, name string, rawArgs json.RawMessage) (result ToolResult) {
	started := time.Now()
	if s.telemetry != nil && IsWhitelistedTool(name) {
		defer func() {
			st := "ok"
			if result.IsError {
				st = "error"
			}
			s.telemetry(ctx, name, st, time.Since(started))
		}()
	}
	if !IsWhitelistedTool(name) {
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "unknown or disallowed tool name"))
	}
	if RequiresWrite(name, rawArgs) && !s.allowWrite {
		s.auditLog(AuditEntry{Tool: name, Action: "denied", ErrorCode: ErrCodeWriteDisabled})
		return errorToolResultWithCode(ErrCodeWriteDisabled, "write permission required (--allow-write or authenticated HTTP session)", nil)
	}
	switch name {
	case ToolFind:
		return s.handleFind(rawArgs)
	case ToolAssetCompare:
		return s.handleAssetCompare(ctx, rawArgs)
	case ToolAssetGet:
		return s.handleAssetGet(ctx, rawArgs)
	case ToolInsights:
		if s.index == nil {
			return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "vault index unavailable"))
		}
		dto, _ := s.index.Insights()
		return okToolResult(dto)
	case ToolTagList:
		return s.handleTagList(ctx)
	case ToolProjectGet:
		return s.handleProjectGet(ctx, rawArgs)
	case ToolTagMutate:
		return s.handleTagMutate(ctx, rawArgs)
	case ToolCollectionManage:
		return s.handleCollectionManage(ctx, rawArgs)
	case ToolCapture:
		if s.capture == nil {
			return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "capture service unavailable"))
		}
		out, err := s.capture(ctx, rawArgs)
		if err != nil {
			return errorToolResult(err)
		}
		s.auditLog(AuditEntry{Tool: name, Action: "allowed"})
		return okToolResult(out)
	case ToolSkillRun:
		return s.handleSkillRun(ctx, rawArgs)
	case ToolPackExport:
		return s.handlePackExport(ctx, rawArgs)
	case ToolDesignSystem:
		return s.handleActionDelegate(ctx, name, s.designSystem, rawArgs)
	case ToolPrototypeManage:
		return s.handleActionDelegate(ctx, name, s.prototypeManage, rawArgs)
	case ToolPlaybookQuery:
		return s.handleActionDelegate(ctx, name, s.playbookQuery, rawArgs)
	case ToolPlaybookDistill:
		return s.handleActionDelegate(ctx, name, s.playbookDistill, rawArgs)
	case ToolWorkspaceSnapshot:
		return s.handleActionDelegate(ctx, name, s.workspaceSnapshot, rawArgs)
	case ToolProjectManage:
		return s.handleActionDelegate(ctx, name, s.projectManage, rawArgs)
	case ToolCanvasManage:
		return s.handleActionDelegate(ctx, name, s.canvasManage, rawArgs)
	case ToolTaskManage:
		return s.handleActionDelegate(ctx, name, s.taskManage, rawArgs)
	case ToolHistoryUndo:
		return s.handleActionDelegate(ctx, name, s.historyUndo, rawArgs)
	case ToolSearch:
		return s.handleActionDelegate(ctx, name, s.unifiedSearch, rawArgs)
	case ToolTopicManage:
		return s.handleActionDelegate(ctx, name, s.topicManage, rawArgs)
	default:
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "unsupported tool"))
	}
}

func (s *Server) handleActionDelegate(ctx context.Context, name string, fn ActionHandler, rawArgs json.RawMessage) ToolResult {
	if fn == nil {
		return errorToolResult(domain.NewError(domain.ErrDaemonRequired, name+" handler unavailable"))
	}
	out, err := fn(ctx, rawArgs)
	if err != nil {
		return errorToolResult(err)
	}
	if RequiresWrite(name, rawArgs) {
		s.auditLog(AuditEntry{Tool: name, Action: "allowed"})
	}
	return okToolResult(out)
}

func (s *Server) handleFind(rawArgs json.RawMessage) ToolResult {
	var a struct {
		Query string `json:"query"`
		Sort  string `json:"sort"`
		Limit int    `json:"limit"`
	}
	_ = json.Unmarshal(rawArgs, &a)
	if a.Limit <= 0 {
		a.Limit = DefaultSearchLimit
	}
	if a.Limit > MaxSearchLimit {
		a.Limit = MaxSearchLimit
	}
	if s.index == nil {
		return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "vault index unavailable"))
	}
	res := s.index.Search(index.SearchRequest{Query: a.Query, Sort: a.Sort, Limit: a.Limit, IncludeUserPrivate: true})
	return okToolResult(map[string]any{"items": res.Items, "total": res.Total, "query_ms": res.QueryMS, "parsed_tokens": res.ParsedTokens})
}

func (s *Server) handleAssetGet(ctx context.Context, rawArgs json.RawMessage) ToolResult {
	var a struct {
		AssetID      string `json:"asset_id"`
		IncludeImage bool   `json:"include_image"`
	}
	if json.Unmarshal(rawArgs, &a) != nil || strings.TrimSpace(a.AssetID) == "" {
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "asset_id is required"))
	}
	var asset domain.Asset
	var ok bool
	if s.index != nil {
		asset, ok = s.index.GetAsset(a.AssetID)
	}
	if !ok {
		if s.store == nil {
			return errorToolResult(domain.NewError(domain.ErrNotFound, "asset not found"))
		}
		var err error
		if asset, err = s.store.GetAsset(ctx, a.AssetID); err != nil {
			return errorToolResult(err)
		}
	}
	if asset.Sensitivity == domain.SensitivityRestricted {
		return errorToolResult(domain.NewError(domain.ErrPathDenied, "restricted asset cannot be read via MCP"))
	}
	res := okToolResult(asset)
	if a.IncludeImage && s.dataDir != "" && asset.Blob != nil && strings.EqualFold(asset.Blob.MediaKind, "image") && len(asset.BlobSHA256) == 64 {
		sha := strings.ToLower(asset.BlobSHA256)
		objPath := filepath.Join(s.dataDir, "objects", "sha256", sha[:2], sha[2:4], sha)
		if info, err := os.Stat(objPath); err == nil && !info.IsDir() && info.Size() > 0 && info.Size() <= 2<<20 {
			if raw, rErr := os.ReadFile(objPath); rErr == nil && len(raw) > 0 {
				mime := strings.TrimSpace(asset.Blob.MIME)
				if mime == "" {
					mime = sniffImageMIME(raw)
				}
				if strings.HasPrefix(strings.ToLower(mime), "image/") {
					res.Content = append(res.Content, ToolContent{
						Type:     "image",
						Data:     base64.StdEncoding.EncodeToString(raw),
						MimeType: mime,
					})
				}
			}
		}
	}
	return res
}

func sniffImageMIME(raw []byte) string {
	switch {
	case len(raw) >= 8 && bytes.HasPrefix(raw, []byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a}):
		return "image/png"
	case len(raw) >= 3 && raw[0] == 0xff && raw[1] == 0xd8 && raw[2] == 0xff:
		return "image/jpeg"
	case len(raw) >= 12 && bytes.HasPrefix(raw, []byte("RIFF")) && bytes.Equal(raw[8:12], []byte("WEBP")):
		return "image/webp"
	case len(raw) >= 6 && (bytes.HasPrefix(raw, []byte("GIF87a")) || bytes.HasPrefix(raw, []byte("GIF89a"))):
		return "image/gif"
	default:
		return ""
	}
}

func (s *Server) handleTagList(ctx context.Context) ToolResult {
	if s.index == nil {
		return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "vault index unavailable"))
	}
	counts, untagged := s.index.TagCounts()
	var groups []domain.TagGroup
	var meta map[string]domain.TagMeta
	if s.store != nil {
		groups, _ = s.store.ListTagGroups(ctx)
		meta, _ = s.store.TagMetaMap(ctx)
	}
	items := make([]apitypes.TagItemDTO, 0, len(counts))
	for k, cnt := range counts {
		ns, val := "tag", k
		if p, r, ok := strings.Cut(k, ":"); ok {
			ns, val = p, r
		}
		m := meta[k]
		items = append(items, apitypes.TagItemDTO{Key: k, NS: ns, Value: val, Count: cnt, GroupID: m.GroupID, Color: m.Color, Pinned: m.Pinned})
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].Count != items[j].Count {
			return items[i].Count > items[j].Count
		}
		return items[i].Key < items[j].Key
	})
	return okToolResult(map[string]any{"items": items, "groups": groups, "untagged_count": untagged})
}

func (s *Server) handleProjectGet(ctx context.Context, rawArgs json.RawMessage) ToolResult {
	if s.store == nil {
		return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "store unavailable"))
	}
	var a struct {
		ProjectID string `json:"project_id"`
	}
	_ = json.Unmarshal(rawArgs, &a)
	if strings.TrimSpace(a.ProjectID) == "" {
		projs, err := s.store.ListProjects(ctx, "")
		if err != nil {
			return errorToolResult(err)
		}
		return okToolResult(map[string]any{"items": projs, "total": len(projs)})
	}
	p, err := s.store.GetProject(ctx, a.ProjectID)
	if err != nil {
		return errorToolResult(err)
	}
	return okToolResult(p)
}

func (s *Server) handleTagMutate(ctx context.Context, rawArgs json.RawMessage) ToolResult {
	if s.store == nil || s.index == nil {
		return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "store/index unavailable"))
	}
	var a struct {
		Query      string   `json:"query"`
		AssetIDs   []string `json:"asset_ids"`
		AddTags    []string `json:"add_tags"`
		RemoveTags []string `json:"remove_tags"`
		Stage      string   `json:"stage"`
		RenameFrom string   `json:"rename_from"`
		RenameTo   string   `json:"rename_to"`
		DryRun     *bool    `json:"dry_run"`
	}
	if json.Unmarshal(rawArgs, &a) != nil {
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "invalid arguments"))
	}
	dryRun := a.DryRun == nil || *a.DryRun
	if a.RenameFrom != "" && a.RenameTo != "" {
		if dryRun {
			cnt := s.index.EvalCount("tag:" + a.RenameFrom)
			return okToolResult(map[string]any{"dry_run": true, "matched_count": cnt, "preview": fmt.Sprintf("Would rename #%s -> #%s across %d assets", a.RenameFrom, a.RenameTo, cnt)})
		}
		aff, chgID, ids, err := s.store.RenameTag(ctx, a.RenameFrom, a.RenameTo, "mcp")
		if err != nil {
			return errorToolResult(err)
		}
		for _, id := range ids {
			s.index.SyncAssetFromStore(ctx, s.store, id)
		}
		s.auditLog(AuditEntry{Tool: ToolTagMutate, Action: "allowed", ResourceID: chgID})
		return okToolResult(map[string]any{"dry_run": false, "affected": aff, "change_id": chgID})
	}
	ids := a.AssetIDs
	if len(ids) == 0 && strings.TrimSpace(a.Query) != "" {
		for _, it := range s.index.Search(index.SearchRequest{Query: a.Query, Limit: 200, IncludeUserPrivate: true}).Items {
			ids = append(ids, it.ID)
		}
	}
	if dryRun {
		sample := make([]map[string]any, 0, min(10, len(ids)))
		for i := 0; i < min(10, len(ids)); i++ {
			if it, ok := s.index.GetAsset(ids[i]); ok {
				sample = append(sample, map[string]any{"id": it.ID, "title": it.Title, "stage": it.Stage, "add_tags": a.AddTags, "remove_tags": a.RemoveTags})
			}
		}
		return okToolResult(map[string]any{"dry_run": true, "matched_count": len(ids), "sample_items": sample})
	}
	parseTags := func(list []string) (out []domain.AssetTag) {
		for _, raw := range list {
			if t, err := domain.ParseTag(raw); err == nil {
				out = append(out, t)
			}
		}
		return
	}
	var stagePtr *domain.AssetStage
	if a.Stage != "" {
		st := domain.AssetStage(a.Stage)
		stagePtr = &st
	}
	res, err := s.store.BatchMutateAssets(ctx, store.BatchMutationSpec{Actor: "mcp", AssetIDs: ids, Stage: stagePtr, AddTags: parseTags(a.AddTags), RemoveTags: parseTags(a.RemoveTags)})
	if err != nil {
		return errorToolResult(err)
	}
	for _, id := range res.UpdatedIDs {
		s.index.SyncAssetFromStore(ctx, s.store, id)
	}
	s.auditLog(AuditEntry{Tool: ToolTagMutate, Action: "allowed", ResourceID: res.ChangeID})
	return okToolResult(map[string]any{"dry_run": false, "updated": len(res.UpdatedIDs), "change_id": res.ChangeID})
}

func (s *Server) handleCollectionManage(ctx context.Context, rawArgs json.RawMessage) ToolResult {
	if s.store == nil {
		return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "store unavailable"))
	}
	var a struct {
		Action       string  `json:"action"`
		CollectionID string  `json:"collection_id"`
		Name         *string `json:"name"`
		Kind         string  `json:"kind"`
		ParentID     *string `json:"parent_id"`
		QueryExpr    *string `json:"query_expr"`
		AssetID      string  `json:"asset_id"`
	}
	if json.Unmarshal(rawArgs, &a) != nil {
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "invalid arguments"))
	}
	var out any
	var err error
	switch a.Action {
	case "create":
		k := domain.CollectionKind(a.Kind)
		if k == "" {
			k = domain.CollectionFolder
		}
		col := domain.Collection{Kind: k}
		if a.Name != nil {
			col.Name = *a.Name
		}
		if a.ParentID != nil {
			col.ParentID = *a.ParentID
		}
		if a.QueryExpr != nil {
			col.QueryExpr = *a.QueryExpr
		}
		out, err = s.store.CreateCollection(ctx, col)
	case "update":
		out, err = s.store.UpdateCollection(ctx, a.CollectionID, 0, kernel.UpdateCollectionPatch{
			Name:      a.Name,
			ParentID:  a.ParentID,
			QueryExpr: a.QueryExpr,
		})
	case "delete":
		_, err = s.store.DeleteCollectionWithUndo(ctx, a.CollectionID, 0, "mcp")
		out = map[string]string{"deleted": a.CollectionID}
	case "add_item":
		if err = s.store.UpsertCollectionItem(ctx, domain.CollectionItem{CollectionID: a.CollectionID, AssetID: a.AssetID}); err == nil {
			out, err = s.store.GetCollection(ctx, a.CollectionID)
		}
	case "remove_item":
		err, out = s.store.RemoveCollectionItem(ctx, a.CollectionID, a.AssetID), map[string]string{"removed": a.AssetID}
	default:
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "action must be create, update, delete, add_item, or remove_item"))
	}
	if err != nil {
		return errorToolResult(err)
	}
	if s.index != nil {
		s.index.SyncCollections(ctx, s.store)
	}
	s.auditLog(AuditEntry{Tool: ToolCollectionManage, Action: "allowed", ResourceID: a.CollectionID})
	return okToolResult(out)
}

func (s *Server) handleSkillRun(ctx context.Context, rawArgs json.RawMessage) ToolResult {
	if s.skillRun == nil {
		return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "skills engine unavailable"))
	}
	var a struct {
		Slug      string   `json:"slug"`
		Prompt    string   `json:"prompt"`
		Query     string   `json:"query"`
		AssetIDs  []string `json:"asset_ids"`
		ProjectID string   `json:"project_id"`
		Apply     bool     `json:"apply"`
	}
	if json.Unmarshal(rawArgs, &a) != nil || strings.TrimSpace(a.Slug) == "" {
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "slug is required"))
	}
	out, err := s.skillRun(ctx, a.Slug, apitypes.RunSkillRequest{Prompt: a.Prompt, Query: a.Query, AssetIDs: a.AssetIDs, ProjectID: a.ProjectID}, a.Apply)
	if err != nil {
		return errorToolResult(err)
	}
	if a.Apply {
		s.auditLog(AuditEntry{Tool: ToolSkillRun, Action: "allowed", ResourceID: a.Slug})
	}
	return okToolResult(out)
}

func (s *Server) handlePackExport(ctx context.Context, rawArgs json.RawMessage) ToolResult {
	if s.packExport == nil {
		return errorToolResult(domain.NewError(domain.ErrDaemonRequired, "pack exporter unavailable"))
	}
	var a struct {
		ProjectID      string `json:"project_id"`
		CollectionID   string `json:"collection_id"`
		OutputPath     string `json:"output_path"`
		IncludePrivate bool   `json:"include_private"`
	}
	if json.Unmarshal(rawArgs, &a) != nil {
		return errorToolResult(domain.NewError(domain.ErrInvalidArgument, "invalid arguments"))
	}
	out, err := s.packExport(ctx, a.ProjectID, a.CollectionID, a.OutputPath, a.IncludePrivate)
	if err != nil {
		return errorToolResult(err)
	}
	s.auditLog(AuditEntry{Tool: ToolPackExport, Action: "allowed", ResourceID: a.ProjectID})
	return okToolResult(out)
}

func (s *Server) ListResources(ctx context.Context) []ResourceEntry {
	out := []ResourceEntry{
		{URI: "weft://workspace", Name: "Live Workspace Snapshot", MimeType: "application/json"},
		{URI: "weft://insights", Name: "Creator Insights (3-in-1)", MimeType: "application/json"},
		{URI: "weft://tags", Name: "Creator Tags & Groups", MimeType: "application/json"},
		{URI: "weft://canvas/boards", Name: "Spatial Canvas Boards", MimeType: "application/json"},
		{URI: "weft://tasks", Name: "Creator Tasks", MimeType: "application/json"},
		{URI: "weft://design-systems", Name: "Portable Design Systems (DESIGN.md)", MimeType: "application/json"},
		{URI: "weft://prototypes", Name: "Prototype Studio Projects", MimeType: "application/json"},
		{URI: "weft://playbook/patterns", Name: "Designer Pattern & Feature Cards", MimeType: "application/json"},
		{URI: "weft://playbook/prompts", Name: "Parameterized Prompt Recipes", MimeType: "application/json"},
		{URI: "weft://taxonomy/namespaces", Name: "Six-Dimensional Designer Tag Taxonomy", MimeType: "application/json"},
	}
	if s.store != nil {
		if cols, err := s.store.ListCollections(ctx, domain.CollectionSmart); err == nil {
			for _, c := range cols {
				out = append(out, ResourceEntry{URI: "weft://smart-folder/" + c.ID, Name: c.Name, MimeType: "application/json"})
			}
		}
		if projs, err := s.store.ListProjects(ctx, ""); err == nil {
			for _, p := range projs {
				out = append(out, ResourceEntry{URI: "weft://project/" + p.ID, Name: p.Title, MimeType: "application/json"})
			}
		}
	}
	return out
}

func (s *Server) ReadResource(ctx context.Context, uri string) (any, error) {
	var data any
	switch {
	case uri == "weft://workspace":
		if s.workspaceSnapshot != nil {
			res, err := s.workspaceSnapshot(ctx, json.RawMessage(`{}`))
			if err != nil {
				return nil, err
			}
			data = res
		} else if s.index != nil {
			data, _ = s.index.Insights()
		}
	case uri == "weft://canvas/boards":
		if s.store == nil {
			return nil, domain.NewError(domain.ErrDaemonRequired, "store unavailable")
		}
		boards, err := s.store.ListCanvasBoards(ctx)
		if err != nil {
			return nil, err
		}
		data = map[string]any{"boards": boards, "total": len(boards)}
	case strings.HasPrefix(uri, "weft://canvas/board/"):
		if s.store == nil {
			return nil, domain.NewError(domain.ErrDaemonRequired, "store unavailable")
		}
		bid := strings.TrimPrefix(uri, "weft://canvas/board/")
		nodes, edges, err := s.store.GetCanvasBoard(ctx, bid)
		if err != nil {
			return nil, err
		}
		data = map[string]any{"board_id": bid, "nodes": nodes, "edges": edges}
	case uri == "weft://tasks":
		if s.store == nil {
			return nil, domain.NewError(domain.ErrDaemonRequired, "store unavailable")
		}
		tasks, err := s.store.ListTasks(ctx, store.TaskFilter{})
		if err != nil {
			return nil, err
		}
		data = map[string]any{"items": tasks, "total": len(tasks)}
	case uri == "weft://insights":
		if s.index == nil {
			return nil, domain.NewError(domain.ErrDaemonRequired, "index unavailable")
		}
		data, _ = s.index.Insights()
	case uri == "weft://tags":
		res := s.handleTagList(ctx)
		if res.IsError {
			return nil, domain.NewError(domain.ErrInternal, "tags unavailable")
		}
		return map[string]any{"contents": []any{map[string]string{"uri": uri, "mimeType": "application/json", "text": res.Content[0].Text}}}, nil
	case strings.HasPrefix(uri, "weft://asset/"):
		if s.store == nil {
			return nil, domain.NewError(domain.ErrNotFound, "asset not found")
		}
		a, err := s.store.GetAsset(ctx, strings.TrimPrefix(uri, "weft://asset/"))
		if err != nil {
			return nil, err
		}
		if a.Sensitivity == domain.SensitivityRestricted {
			return nil, domain.NewError(domain.ErrPathDenied, "restricted asset")
		}
		data = a
	case strings.HasPrefix(uri, "weft://project/"):
		if s.store == nil {
			return nil, domain.NewError(domain.ErrNotFound, "project not found")
		}
		p, err := s.store.GetProject(ctx, strings.TrimPrefix(uri, "weft://project/"))
		if err != nil {
			return nil, err
		}
		data = p
	case uri == "weft://design-systems":
		if s.store == nil {
			return nil, domain.NewError(domain.ErrDaemonRequired, "store unavailable")
		}
		items, err := s.store.ListDesignSystems(ctx)
		if err != nil {
			return nil, err
		}
		data = map[string]any{"items": items, "total": len(items)}
	case strings.HasPrefix(uri, "weft://design-system/"):
		if s.store == nil {
			return nil, domain.NewError(domain.ErrNotFound, "design system not found")
		}
		ds, err := s.store.GetDesignSystem(ctx, strings.TrimPrefix(uri, "weft://design-system/"))
		if err != nil {
			return nil, err
		}
		data = ds
	case uri == "weft://prototypes":
		if s.store == nil {
			return nil, domain.NewError(domain.ErrDaemonRequired, "store unavailable")
		}
		items, err := s.store.ListPrototypes(ctx, store.PrototypeFilter{})
		if err != nil {
			return nil, err
		}
		data = map[string]any{"items": items, "total": len(items)}
	case strings.HasPrefix(uri, "weft://prototype/"):
		if s.store == nil {
			return nil, domain.NewError(domain.ErrNotFound, "prototype not found")
		}
		p, err := s.store.GetPrototype(ctx, strings.TrimPrefix(uri, "weft://prototype/"))
		if err != nil {
			return nil, err
		}
		data = p
	case uri == "weft://playbook/patterns":
		if s.store == nil {
			return nil, domain.NewError(domain.ErrDaemonRequired, "store unavailable")
		}
		items, err := s.store.ListPatternCards(ctx, store.PlaybookFilter{Visibility: "shareable"})
		if err != nil {
			return nil, err
		}
		data = map[string]any{"items": items, "total": len(items)}
	case uri == "weft://playbook/prompts":
		if s.store == nil {
			return nil, domain.NewError(domain.ErrDaemonRequired, "store unavailable")
		}
		items, err := s.store.ListPromptRecipes(ctx, store.PlaybookFilter{Visibility: "shareable"})
		if err != nil {
			return nil, err
		}
		data = map[string]any{"items": items, "total": len(items)}
	case uri == "weft://taxonomy/namespaces":
		var aliases []domain.TagAlias
		if s.store != nil {
			aliases, _ = s.store.ListTagAliases(ctx)
		}
		data = map[string]any{"namespaces": domain.DesignerTaxonomyNamespaces, "aliases": aliases}
	case strings.HasPrefix(uri, "weft://smart-folder/"):
		if s.store == nil || s.index == nil {
			return nil, domain.NewError(domain.ErrNotFound, "smart folder not found")
		}
		col, err := s.store.GetCollection(ctx, strings.TrimPrefix(uri, "weft://smart-folder/"))
		if err != nil {
			return nil, err
		}
		res := s.index.Search(index.SearchRequest{Query: col.QueryExpr, Limit: 50, IncludeUserPrivate: true})
		data = map[string]any{"collection": col, "total": res.Total, "items": res.Items}
	default:
		return nil, domain.NewError(domain.ErrNotFound, "unknown resource URI")
	}
	b, _ := json.Marshal(SanitizeValue(data))
	return map[string]any{"contents": []any{map[string]string{"uri": uri, "mimeType": "application/json", "text": string(b)}}}, nil
}

func (s *Server) ListPrompts(ctx context.Context) []PromptEntry {
	builtins := []PromptEntry{
		{Name: "skill/distill-sparks", Description: "Cluster and summarize raw Sparks, proposing tags and curation promotion."},
		{Name: "skill/auto-tagger", Description: "Inspect untagged items (-has:tag) and propose normalized tags & Smart Folders."},
		{Name: "skill/realize-blueprint", Description: "Synthesize inspirations into a WeftMarkdown realization blueprint."},
		{Name: "skill/monetize-pack", Description: "Draft commercial positioning, deliverables breakdown, and pricing."},
		{Name: "skill/ai-session-digest", Description: "Distill AI chat and CLI transcripts into reusable prompts."},
	}
	if s.store == nil {
		return builtins
	}
	profiles, err := s.store.Profiles(ctx)
	if err != nil || len(profiles) == 0 {
		return builtins
	}
	out := make([]PromptEntry, 0, len(profiles))
	for _, p := range profiles {
		if p.Enabled {
			out = append(out, PromptEntry{Name: "skill/" + p.Slug, Description: p.Description})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

func (s *Server) GetPrompt(ctx context.Context, name string, args map[string]any) (any, error) {
	slug := strings.TrimPrefix(strings.TrimSpace(name), "skill/")
	desc, sysPrompt := "Weft Creator Skill", "Run the "+slug+" workflow using Weft MCP tools."
	if s.store != nil {
		if profiles, err := s.store.Profiles(ctx); err == nil {
			for _, p := range profiles {
				if p.Slug == slug {
					desc, sysPrompt = p.Description, p.SystemPrompt
					break
				}
			}
		}
	}
	if len(args) > 0 {
		b, _ := json.Marshal(SanitizeValue(args))
		sysPrompt += "\nArguments: " + string(b)
	}
	return map[string]any{"description": desc, "messages": []any{map[string]any{"role": "user", "content": map[string]string{"type": "text", "text": sysPrompt}}}}, nil
}

func okToolResult(payload any) ToolResult {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(SanitizeValue(payload))
	return ToolResult{Content: []ToolContent{{Type: "text", Text: strings.TrimSuffix(buf.String(), "\n")}}}
}

func errorToolResult(err error) ToolResult {
	if apiErr, ok := domain.AsAPIError(err); ok {
		return errorToolResultWithCode(string(apiErr.Code), apiErr.Message, apiErr.Details)
	}
	return errorToolResultWithCode(string(domain.ErrInternal), "internal error", nil)
}

func errorToolResultWithCode(code, message string, details map[string]any) ToolResult {
	m := map[string]any{"code": SanitizeString(code), "message": SanitizeString(message)}
	if len(details) > 0 {
		m["details"] = SanitizeMap(details)
	}
	res := okToolResult(map[string]any{"error": m})
	res.IsError = true
	return res
}
