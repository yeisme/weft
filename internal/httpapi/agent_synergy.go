package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

type mcpToolBridge struct {
	srv *Server
}

func (b mcpToolBridge) ListTools() []acp.ToolSchema {
	raw := mcpserver.ListToolSchemas(true)
	out := make([]acp.ToolSchema, len(raw))
	for i, sc := range raw {
		out[i] = acp.ToolSchema{
			Name:        sc.Name,
			Description: sc.Description,
			ReadOnly:    sc.ReadOnly,
			InputSchema: sc.InputSchema,
		}
	}
	return out
}

func (b mcpToolBridge) CallTool(ctx context.Context, name string, rawArgs json.RawMessage) (string, bool) {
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

		default:
			return "", "", false, nil
		}
	})
}
