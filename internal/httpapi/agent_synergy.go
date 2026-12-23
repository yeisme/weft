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
	"github.com/yeisme/weft/pkg/apitypes"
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
		if acp.ApprovalModeFromContext(ctx) == acp.ApprovalModeReview && !b.srv.mcpClients.IsToolReadOnly(name) {
			var argsObj map[string]any
			_ = json.Unmarshal(rawArgs, &argsObj)
			if argsObj == nil {
				argsObj = map[string]any{}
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
	if acp.ApprovalModeFromContext(ctx) == acp.ApprovalModeReview && mcpserver.RequiresWrite(name, rawArgs) {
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

func buildInterceptedWriteProposal(toolName string, rawArgs json.RawMessage) (domain.AgentProposal, bool) {
	var args map[string]any
	if err := json.Unmarshal(rawArgs, &args); err != nil || args == nil {
		return domain.AgentProposal{}, false
	}
	str := func(key string) string {
		v, _ := args[key].(string)
		return strings.TrimSpace(v)
	}
	action := strings.ToLower(str("action"))
	switch toolName {
	case mcpserver.ToolTaskManage:
		if action == "create" && str("title") != "" {
			return domain.AgentProposal{
				ID:           "prop_" + store.NewULID(),
				Kind:         "task_create",
				Title:        "Create task: " + str("title"),
				Summary:      "Proposed by Agent via review gate",
				TargetRef:    "tasks",
				BeforeText:   "(new task)",
				AfterText:    str("title"),
				PatchPayload: args,
			}, true
		}
	case mcpserver.ToolCanvasManage:
		if action == "auto_layout" || action == "export_project" {
			boardID := str("board_id")
			if boardID == "" {
				boardID = "default"
			}
			kind := "canvas_auto_layout"
			title := fmt.Sprintf("Auto-layout Canvas %q", boardID)
			if action == "export_project" {
				kind = "canvas_export_project"
				title = fmt.Sprintf("Export Canvas %q into Build Project", boardID)
			}
			return domain.AgentProposal{
				ID:           "prop_" + store.NewULID(),
				Kind:         kind,
				Title:        title,
				Summary:      "Proposed by Agent via review gate",
				TargetRef:    "canvas:" + boardID,
				BeforeText:   boardID,
				AfterText:    action,
				PatchPayload: args,
			}, true
		}
	case mcpserver.ToolPrototypeManage:
		if action == "autofix" && str("prototype_id") != "" {
			return domain.AgentProposal{
				ID:           "prop_" + store.NewULID(),
				Kind:         "prototype_autofix",
				Title:        "Auto-fix prototype screen",
				Summary:      "Proposed by Agent via review gate",
				TargetRef:    str("prototype_id"),
				BeforeText:   "current screen",
				AfterText:    "auto-fixed revision",
				PatchPayload: args,
			}, true
		}
	case mcpserver.ToolProjectManage:
		if action == "sync_checklist" && str("project_id") != "" {
			return domain.AgentProposal{
				ID:           "prop_" + store.NewULID(),
				Kind:         "project_sync_checklist",
				Title:        "Sync project checklist to Tasks",
				Summary:      "Proposed by Agent via review gate",
				TargetRef:    str("project_id"),
				BeforeText:   "markdown checklist",
				AfterText:    "synced tasks",
				PatchPayload: args,
			}, true
		}
		if action == "patch_doc" && str("project_id") != "" && (str("markdown_doc") != "" || str("append_md") != "") {
			return domain.AgentProposal{
				ID:           "prop_" + store.NewULID(),
				Kind:         "project_doc_patch",
				Title:        "Update project Markdown blueprint",
				Summary:      "Proposed by Agent via review gate",
				TargetRef:    str("project_id"),
				BeforeText:   "existing document",
				AfterText:    "revised blueprint",
				PatchPayload: args,
			}, true
		}
	case mcpserver.ToolCollectionManage:
		if action == "create" && str("name") != "" {
			return domain.AgentProposal{
				ID:           "prop_" + store.NewULID(),
				Kind:         "collection_create",
				Title:        "Create folder: " + str("name"),
				Summary:      "Proposed by Agent via review gate",
				TargetRef:    "library",
				BeforeText:   "(new folder)",
				AfterText:    str("name"),
				PatchPayload: args,
			}, true
		}
	case mcpserver.ToolTagMutate:
		if rawIDs, ok := args["asset_ids"].([]any); ok && len(rawIDs) > 0 {
			return domain.AgentProposal{
				ID:           "prop_" + store.NewULID(),
				Kind:         "tag_batch",
				Title:        fmt.Sprintf("Batch update tags/stage for %d asset(s)", len(rawIDs)),
				Summary:      "Proposed by Agent via review gate",
				TargetRef:    "vault",
				BeforeText:   "current tags",
				AfterText:    "proposed tags/stage",
				PatchPayload: args,
			}, true
		}
	}
	return domain.AgentProposal{}, false
}

// wireAgentSynergy connects Weft's built-in Agent runtime (acp.Manager) to the live 19-tool MCP engine
// and enables cross-surface Approve-Before-Apply proposals (Prototype AutoFix, Canvas Auto-Layout,
// Canvas->Project Synthesis, Project Checklist->Task Sync, Task Create).
func (s *Server) wireAgentSynergy() {
	if s.acpMgr != nil {
		s.acpMgr.SetToolBridge(mcpToolBridge{srv: s})
	}
	if s.skills == nil {
		return
	}
	s.skills.SetProposalApplier(func(ctx context.Context, prop domain.AgentProposal) (string, string, bool, error) {
		st, err := s.metadataStore()
		if err != nil {
			return "", "", true, err
		}
		strField := func(key string) string {
			v, _ := prop.PatchPayload[key].(string)
			return strings.TrimSpace(v)
		}
		boolField := func(key string) bool {
			v, _ := prop.PatchPayload[key].(bool)
			return v
		}
		switch prop.Kind {
		case "external_mcp_call":
			if s.mcpClients == nil {
				return "", "", true, domain.NewError(domain.ErrDaemonRequired, "external MCP client manager unavailable")
			}
			tool := strField("tool")
			rawArgs, _ := json.Marshal(prop.PatchPayload["arguments"])
			out, isErr := s.mcpClients.CallPrefixedTool(ctx, tool, rawArgs)
			if isErr {
				return "", "", true, domain.NewError(domain.ErrInternal, out)
			}
			return "", fmt.Sprintf("Executed external MCP tool %s: %s", tool, out), true, nil

		case "prototype_autofix":
			if s.protoSvc == nil {
				return "", "", true, domain.NewError(domain.ErrDaemonRequired, "prototype service unavailable")
			}
			pid, sid := strField("prototype_id"), strField("screen_id")
			res, aErr := s.protoSvc.AutoFixScreen(ctx, pid, sid, boolField("resolve_queued_pins"))
			if aErr != nil {
				return "", "", true, aErr
			}
			msg := fmt.Sprintf("Auto-fixed %d issue(s) (%.1f → %.1f)", len(res.AppliedFixes), res.BeforeScore, res.AfterScore)
			return "", msg, true, nil

		case "prototype_edit":
			if s.protoSvc == nil {
				return "", "", true, domain.NewError(domain.ErrDaemonRequired, "prototype service unavailable")
			}
			pid, sid := strField("prototype_id"), strField("screen_id")
			raw, _ := json.Marshal(prop.PatchPayload)
			var req apitypes.EditPrototypeScreenRequest
			_ = json.Unmarshal(raw, &req)
			sc, resolved, _, eErr := s.protoSvc.EditScreen(ctx, pid, sid, req)
			if eErr != nil {
				return "", "", true, eErr
			}
			return "", fmt.Sprintf("Updated screen %q to v%d (resolved %d pins)", sc.Title, sc.Revision, resolved), true, nil

		case "canvas_auto_layout":
			boardID := strField("board_id")
			if boardID == "" {
				boardID = "default"
			}
			nodes, _, gErr := st.GetCanvasBoard(ctx, boardID)
			if gErr != nil {
				return "", "", true, gErr
			}
			updates := store.ComputeCanvasAutoLayout(nodes)
			if len(updates) > 0 {
				if _, uErr := st.BatchUpdateCanvasLayout(ctx, boardID, updates); uErr != nil {
					return "", "", true, uErr
				}
				s.publishEvent(ctx, domain.EventCanvasUpdated, map[string]any{"op": "auto_layout", "board_id": boardID, "updated": len(updates)})
			}
			return "", fmt.Sprintf("Arranged %d cards on Canvas %q", len(updates), boardID), true, nil

		case "canvas_export_project":
			boardID := strField("board_id")
			if boardID == "" {
				boardID = "default"
			}
			boardTitle, md, nodes, _, bErr := st.BuildCanvasBoardMarkdown(ctx, boardID)
			if bErr != nil {
				return "", "", true, bErr
			}
			title := strField("title")
			if title == "" {
				title = boardTitle
			}
			var assetIDs []string
			seen := map[string]bool{}
			for _, n := range nodes {
				if n.Kind == domain.CanvasNodeAsset && n.RefID != "" && !seen[n.RefID] {
					seen[n.RefID] = true
					assetIDs = append(assetIDs, n.RefID)
				}
			}
			p, cErr := st.CreateProject(ctx, domain.CreatorProject{
				Title: title, Summary: fmt.Sprintf("Synthesized from Canvas %q (%d nodes)", boardID, len(nodes)),
				Stage: domain.ProjectBuilding, MarkdownDoc: md,
			}, assetIDs)
			if cErr != nil {
				return "", "", true, cErr
			}
			if s.index != nil {
				s.index.SyncProjects(ctx, st)
			}
			s.publishEvent(ctx, domain.EventCreatorProject, map[string]string{"op": "created", "id": p.ID, "stage": string(p.Stage)})
			s.invalidateCacheDomains(projectMutationDomains...)
			return "", fmt.Sprintf("Created Build project %q from Canvas %q", p.Title, boardID), true, nil

		case "project_sync_checklist":
			projID := strField("project_id")
			res, sErr := st.SyncProjectChecklistTasks(ctx, projID, boolField("sync_back"))
			if sErr != nil {
				return "", "", true, sErr
			}
			s.publishEvent(ctx, domain.EventCreatorTask, map[string]any{"op": "checklist_synced", "project_id": projID})
			s.publishEvent(ctx, domain.EventCreatorProject, map[string]string{"op": "updated", "id": projID})
			return "", fmt.Sprintf("Synced checklist: %d created, %d updated", res.Created, res.Updated), true, nil

		case "project_to_prototype":
			if s.protoSvc == nil {
				return "", "", true, domain.NewError(domain.ErrDaemonRequired, "prototype service unavailable")
			}
			projID := strField("project_id")
			proto, pErr := s.protoSvc.SynthesizeFromProject(ctx, projID, apitypes.SynthesizePrototypeFromProjectRequest{
				Title:      strField("title"),
				DeviceType: strField("device_type"),
			})
			if pErr != nil {
				return "", "", true, pErr
			}
			return "", fmt.Sprintf("Synthesized Prototype %q (%d screens, id=%s)", proto.Title, len(proto.Screens), proto.ID), true, nil

		case "task_create":
			tk, cErr := st.CreateTask(ctx, domain.CreatorTask{
				Title:         strField("title"),
				DescriptionMD: strField("description_md"),
				Status:        normalizeTaskStatus(strField("status")),
				Priority:      normalizeTaskPriority(strField("priority")),
				ProjectID:     strField("project_id"),
				TopicID:       strField("topic_id"),
			})
			if cErr != nil {
				return "", "", true, cErr
			}
			s.publishEvent(ctx, domain.EventCreatorTask, map[string]string{"op": "created", "id": tk.ID})
			return "", fmt.Sprintf("Created task %q", tk.Title), true, nil

		case "collection_create":
			colKind := domain.CollectionKind(strField("kind"))
			if colKind == "" {
				colKind = domain.CollectionFolder
			}
			col, cErr := st.CreateCollection(ctx, domain.Collection{
				Name:      strField("name"),
				Kind:      colKind,
				ParentID:  strField("parent_id"),
				QueryExpr: strField("query_expr"),
			})
			if cErr != nil {
				return "", "", true, cErr
			}
			if s.index != nil {
				s.index.SyncCollections(ctx, st)
			}
			s.publishEvent(ctx, domain.EventVaultCollection, map[string]string{"op": "created", "id": col.ID})
			return "", fmt.Sprintf("Created folder %q", col.Name), true, nil

		default:
			return "", "", false, nil
		}
	})
}
