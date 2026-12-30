package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpclient"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/vault/store"
)

type mcpToolBridge struct {
	srv *Server
}

func (b mcpToolBridge) ListTools() []acp.ToolSchema {
	raw := mcpserver.ListToolSchemas(true)
	out := make([]acp.ToolSchema, 0, len(raw)+8)
	for _, sc := range raw {
		out = append(out, acp.ToolSchema{
			Name:        sc.Name,
			Description: sc.Description,
			ReadOnly:    sc.ReadOnly,
			InputSchema: sc.InputSchema,
		})
	}
	if b.srv.mcpClients != nil {
		for _, ext := range b.srv.mcpClients.ListEnabledTools(context.Background()) {
			var schemaMap map[string]any
			if len(ext.InputSchema) > 0 {
				_ = json.Unmarshal(ext.InputSchema, &schemaMap)
			}
			if schemaMap == nil {
				schemaMap = map[string]any{"type": "object", "properties": map[string]any{}}
			}
			out = append(out, acp.ToolSchema{
				Name:        ext.FullName,
				Description: ext.Description,
				ReadOnly:    ext.ReadOnly,
				InputSchema: schemaMap,
			})
		}
	}
	return out
}

func (b mcpToolBridge) CallTool(ctx context.Context, name string, rawArgs json.RawMessage) (string, bool) {
	readOnly := acp.ApprovalModeFromContext(ctx) == acp.ApprovalModeReadOnly
	if serverID, toolName, isExt := mcpclient.ParsePrefixedToolName(name); isExt {
		if b.srv.mcpClients == nil {
			return `{"error":{"message":"external MCP client manager unavailable"}}`, true
		}
		if readOnly && !b.srv.mcpClients.IsToolReadOnly(name) {
			return acp.BlockedReadOnlyResult(name), false
		}
		if !b.srv.mcpClients.IsToolReadOnly(name) {
			if len(rawArgs) == 0 {
				rawArgs = json.RawMessage(`{}`)
			}
			var argsObj map[string]any
			if err := json.Unmarshal(rawArgs, &argsObj); err != nil || argsObj == nil {
				return `{"error":{"message":"external tool arguments must be a JSON object"}}`, true
			}
			prop := domain.AgentProposal{
				ID:         "prop_" + store.NewULID(),
				Kind:       "external_mcp_call",
				Title:      fmt.Sprintf("Run external tool %s/%s", serverID, toolName),
				Summary:    "External MCP write action intercepted by Approve-Before-Apply review gate",
				TargetRef:  "mcp:" + serverID,
				BeforeText: serverID + "/" + toolName,
				AfterText:  string(rawArgs),
				PatchPayload: map[string]any{
					"tool":      name,
					"server_id": serverID,
					"tool_name": toolName,
					"arguments": argsObj,
				},
			}
			acp.RecordInterceptedProposal(ctx, prop)
			out, _ := json.Marshal(map[string]any{
				"status":      "queued_for_approval",
				"proposal_id": prop.ID,
				"kind":        prop.Kind,
				"title":       prop.Title,
				"message":     "External MCP write action intercepted by Approve-Before-Apply review gate. Explain this proposal to the creator so they can approve it.",
			})
			return string(out), false
		}
		return b.srv.mcpClients.CallPrefixedTool(ctx, name, rawArgs)
	}
	if readOnly && mcpserver.RequiresWrite(name, rawArgs) {
		return acp.BlockedReadOnlyResult(name), false
	}
	if name == mcpserver.ToolCanvasManage && !readOnly {
		var a mcpCanvasArgs
		if json.Unmarshal(rawArgs, &a) == nil && strings.EqualFold(strings.TrimSpace(a.Action), "update_node") && a.BodyMD != nil && a.Title == nil && a.X == nil && a.Y == nil && a.W == nil && a.H == nil && a.Color == nil {
			st, err := b.srv.metadataStore()
			if err != nil {
				return `{"error":"store unavailable"}`, true
			}
			c, err := st.StartEval(ctx, store.EvalInput{Action: "canvas_note", Target: a.NodeID, After: *a.BodyMD})
			if err != nil {
				return `{"error":"note review failed"}`, true
			}
			b.srv.reviewChanged(ctx, st, &c)
			status := c.Status
			if status == "pending" {
				status = "queued_for_approval"
			}
			data, _ := json.Marshal(map[string]string{"status": status, "run_id": c.ID, "node_id": a.NodeID})
			return string(data), false
		}
	}
	if name == mcpserver.ToolProjectManage && !readOnly {
		var a mcpProjectArgs
		if json.Unmarshal(rawArgs, &a) != nil {
			return `{"error":"invalid project arguments"}`, true
		}
		a.Action = strings.ToLower(strings.TrimSpace(a.Action))
		if (a.Action == "patch_doc" || a.Action == "update") && a.Title == "" && a.Summary == "" && a.Stage == "" && a.Tags == nil && (a.MarkdownDoc != nil || a.AppendMD != "" || len(a.Edits) > 0) {
			return b.srv.evalDocument(ctx, a)
		}
	}
	if (acp.ApprovalModeFromContext(ctx) == acp.ApprovalModeReview || needsHumanReview(name, rawArgs)) && mcpserver.RequiresWrite(name, rawArgs) {
		if prop, ok := buildInterceptedWriteProposal(name, rawArgs); ok {
			acp.RecordInterceptedProposal(ctx, prop)
			out, _ := json.Marshal(map[string]any{
				"status":      "queued_for_approval",
				"proposal_id": prop.ID,
				"kind":        prop.Kind,
				"title":       prop.Title,
				"message":     "Write action intercepted by Approve-Before-Apply review gate. Explain this proposal to the creator so they can approve it.",
			})
			return string(out), false
		}
		out, _ := json.Marshal(map[string]any{
			"status":  "approval_required",
			"tool":    name,
			"message": "Direct write/destructive mutation is blocked in review mode. Summarize the recommended change for the creator instead.",
		})
		return string(out), false
	}
	mcpSrv, err := b.srv.newMCPServer(true)
	if err != nil {
		return fmt.Sprintf(`{"error":{"message":%q}}`, err.Error()), true
	}
	res := mcpSrv.CallTool(ctx, name, rawArgs)
	var text string
	if len(res.Content) > 0 {
		text = res.Content[0].Text
	}
	return text, res.IsError
}

// A review uses trimmed display values, but approval must receive the original
// arguments, including Markdown whitespace and any optional fields.
type proposalFields map[string]any

func (args proposalFields) text(key string) string {
	v, _ := args[key].(string)
	return strings.TrimSpace(v)
}

func (args proposalFields) flag(key string) bool {
	v, _ := args[key].(bool)
	return v
}

func (args proposalFields) boardID() string {
	if id := args.text("board_id"); id != "" {
		return id
	}
	return "default"
}

func buildInterceptedWriteProposal(toolName string, rawArgs json.RawMessage) (domain.AgentProposal, bool) {
	var args proposalFields
	if err := json.Unmarshal(rawArgs, &args); err != nil || args == nil {
		return domain.AgentProposal{}, false
	}
	proposal := args.preview(toolName)
	if proposal.Kind == "" {
		return domain.AgentProposal{}, false
	}
	proposal.ID = "prop_" + store.NewULID()
	proposal.Summary = "Proposed by Agent via review gate"
	proposal.PatchPayload = args
	return proposal, true
}

func (args proposalFields) preview(toolName string) domain.AgentProposal {
	action := strings.ToLower(args.text("action"))
	switch toolName {
	case mcpserver.ToolTaskManage:
		if action == "create" && args.text("title") != "" {
			return domain.AgentProposal{
				Kind:       "task_create",
				Title:      "Create task: " + args.text("title"),
				TargetRef:  "tasks",
				BeforeText: "(new task)",
				AfterText:  args.text("title"),
			}
		}
	case mcpserver.ToolCanvasManage:
		if action == "auto_layout" || action == "export_project" {
			boardID := args.boardID()
			kind := "canvas_auto_layout"
			title := fmt.Sprintf("Auto-layout Canvas %q", boardID)
			if action == "export_project" {
				kind = "canvas_export_project"
				title = fmt.Sprintf("Export Canvas %q into Build Project", boardID)
			}
			return domain.AgentProposal{
				Kind:       kind,
				Title:      title,
				TargetRef:  "canvas:" + boardID,
				BeforeText: boardID,
				AfterText:  action,
			}
		}
	case mcpserver.ToolPrototypeManage:
		if action == "autofix" && args.text("prototype_id") != "" {
			return domain.AgentProposal{
				Kind:       "prototype_autofix",
				Title:      "Auto-fix prototype screen",
				TargetRef:  args.text("prototype_id"),
				BeforeText: "current screen",
				AfterText:  "auto-fixed revision",
			}
		}
	case mcpserver.ToolProjectManage:
		project := args.text("project_id")
		if project == "" {
			return domain.AgentProposal{}
		}
		if action == "sync_checklist" {
			return domain.AgentProposal{
				Kind:       "project_sync_checklist",
				Title:      "Sync project checklist to Tasks",
				TargetRef:  project,
				BeforeText: "markdown checklist",
				AfterText:  "synced tasks",
			}
		}
		if action == "patch_doc" && (args.text("markdown_doc") != "" || args.text("append_md") != "") {
			return domain.AgentProposal{
				Kind:       "project_doc_patch",
				Title:      "Update project Markdown blueprint",
				TargetRef:  project,
				BeforeText: "existing document",
				AfterText:  "revised blueprint",
			}
		}
	case mcpserver.ToolCollectionManage:
		if action == "create" && args.text("name") != "" {
			return domain.AgentProposal{
				Kind:       "collection_create",
				Title:      "Create folder: " + args.text("name"),
				TargetRef:  "library",
				BeforeText: "(new folder)",
				AfterText:  args.text("name"),
			}
		}
	case mcpserver.ToolTagMutate:
		if rawIDs, ok := args["asset_ids"].([]any); ok && len(rawIDs) > 0 {
			return domain.AgentProposal{
				Kind:       "tag_batch",
				Title:      fmt.Sprintf("Batch update tags/stage for %d asset(s)", len(rawIDs)),
				TargetRef:  "vault",
				BeforeText: "current tags",
				AfterText:  "proposed tags/stage",
			}
		}
	}
	return domain.AgentProposal{}
}

// wireAgentSynergy connects Weft's built-in Agent runtime (acp.Manager) to the live 19-tool MCP engine
// and enables cross-surface Approve-Before-Apply proposals (Prototype AutoFix, Canvas Auto-Layout,
// Canvas->Project Synthesis, Project Checklist->Task Sync, Task Create).
func (s *Server) wireAgentSynergy() {
	if s.acpMgr != nil {
		s.acpMgr.SetToolBridge(mcpToolBridge{srv: s})
	}
	if s.skills != nil {
		s.skills.SetProposalApplier(s.applyAgentProposal)
		s.skills.SetLocalProposalApplier(s.applyLocalProposal)
	}
}

// Destructive operations, remote writes and whole-workspace changes never
// inherit the direct-write shortcut. Unknown proposal types stay blocked.
func needsHumanReview(name string, raw json.RawMessage) bool {
	var a proposalFields
	if json.Unmarshal(raw, &a) != nil {
		return true
	}
	action := strings.ToLower(a.text("action"))
	switch action {
	case "delete", "delete_node", "delete_edge", "clear", "restore_revision", "auto_layout", "generate", "variants", "publish", "deploy":
		return true
	}
	if name == mcpserver.ToolProjectManage && (action == "patch_doc" || action == "update") {
		return a["markdown_doc"] != nil || a["edits"] != nil || a["append_md"] != nil
	}
	ids, _ := a["asset_ids"].([]any)
	return len(ids) >= 5
}
