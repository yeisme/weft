package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/playbook"
	"github.com/yeisme/weft/internal/prototype"
	"github.com/yeisme/weft/internal/skills"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// MCPServiceDeps bundles shared runtime services so MCP tools observe the exact same live state
// (e.g. live Prototype DOM observations) and emit real SSE updates to connected Studio clients.
type MCPServiceDeps struct {
	VaultSvc        *ingest.Service
	Index           *index.Engine
	Capture         *capture.Service
	Skills          *skills.Engine
	ProtoSvc        *prototype.Service
	PlaybookSvc     *playbook.Service
	EventHub        kernel.EventHub
	AllowWrite      bool
	AllowIngestDirs []string
	DataDir         string
	Toolset         string
	Telemetry       mcpserver.TelemetryFunc
}

func emitMCPEvent(ctx context.Context, hub kernel.EventHub, ev domain.EventType, payload any) {
	if hub != nil {
		_, _ = hub.Publish(ctx, ev, payload)
	}
}

func makePrototypeManageHandler(st *store.Store, protoSvc *prototype.Service, hub kernel.EventHub) mcpserver.ActionHandler {
	return func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
		var a struct {
			Action          string                        `json:"action"`
			PrototypeID     string                        `json:"prototype_id"`
			ProjectID       string                        `json:"project_id"`
			ScreenID        string                        `json:"screen_id"`
			Title           string                        `json:"title"`
			Slug            string                        `json:"slug"`
			ArtifactKind    string                        `json:"artifact_kind"`
			DeviceType      string                        `json:"device_type"`
			DesignSystemID  string                        `json:"design_system_id"`
			Prompt          string                        `json:"prompt"`
			HTML            string                        `json:"html"`
			Edits           []apitypes.ScreenEditPatchDTO `json:"edits"`
			RevisionID      string                        `json:"revision_id"`
			RevisionNo      int64                         `json:"revision_no"`
			FromRevisionNo  int64                         `json:"from_revision_no"`
			ToRevisionNo    int64                         `json:"to_revision_no"`
			Selector        string                        `json:"selector"`
			ElementLabel    string                        `json:"element_label"`
			Body            string                        `json:"body"`
			Status          string                        `json:"status"`
			TweaksState     map[string]any                `json:"tweaks_state"`
			CreativeRange   string                        `json:"creative_range"`
			Aspects         []string                      `json:"aspects"`
			Count           int                           `json:"count"`
			ApplyQueuedPins bool                          `json:"apply_queued_pins"`
			Locale          string                        `json:"locale"`
		}
		if err := json.Unmarshal(rawArgs, &a); err != nil {
			return nil, domain.NewError(domain.ErrInvalidArgument, "invalid prototype_manage arguments")
		}
		switch strings.ToLower(strings.TrimSpace(a.Action)) {
		case "list":
			items, err := st.ListPrototypes(ctx, store.PrototypeFilter{ArtifactKind: a.ArtifactKind})
			if err != nil {
				return nil, err
			}
			return map[string]any{"items": items, "total": len(items)}, nil
		case "get":
			p, err := st.GetPrototype(ctx, a.PrototypeID)
			if err != nil {
				return nil, err
			}
			protoSvc.HydratePrototypeHTML(&p)
			return p, nil
		case "observe":
			sid := strings.TrimSpace(a.ScreenID)
			if sid == "" {
				p, err := st.GetPrototype(ctx, a.PrototypeID)
				if err != nil {
					return nil, err
				}
				if p.EntryScreenID != "" {
					sid = p.EntryScreenID
				} else if len(p.Screens) > 0 {
					sid = p.Screens[0].ID
				}
			}
			if sid == "" {
				return nil, domain.NewError(domain.ErrInvalidArgument, "screen_id is required (prototype has no screens)")
			}
			return protoSvc.ObserveScreen(ctx, a.PrototypeID, sid)
		case "create":
			return protoSvc.CreatePrototype(ctx, apitypes.CreatePrototypeRequest{
				Title: a.Title, ArtifactKind: a.ArtifactKind, DeviceType: a.DeviceType,
				DesignSystemID: a.DesignSystemID, Prompt: a.Prompt, Locale: a.Locale,
			})
		case "from_project":
			if strings.TrimSpace(a.ProjectID) == "" {
				return nil, domain.NewError(domain.ErrInvalidArgument, "project_id is required for from_project")
			}
			return protoSvc.SynthesizeFromProject(ctx, a.ProjectID, apitypes.SynthesizePrototypeFromProjectRequest{
				Title: a.Title, DeviceType: a.DeviceType, ArtifactKind: a.ArtifactKind,
				DesignSystemID: a.DesignSystemID, Locale: a.Locale,
			})
		case "diff_revisions":
			sid := strings.TrimSpace(a.ScreenID)
			if sid == "" {
				if p, err := st.GetPrototype(ctx, a.PrototypeID); err == nil && len(p.Screens) > 0 {
					sid = p.EntryScreenID
					if sid == "" {
						sid = p.Screens[0].ID
					}
				}
			}
			return protoSvc.DiffRevisions(ctx, a.PrototypeID, sid, a.FromRevisionNo, a.ToRevisionNo)
		case "generate":
			p, mode, err := protoSvc.GenerateScreens(ctx, a.PrototypeID, apitypes.GeneratePrototypeRequest{
				Prompt: a.Prompt, ScreenCount: a.Count, Locale: a.Locale,
			})
			if err != nil {
				return nil, err
			}
			return map[string]any{"prototype": p, "mode": mode}, nil
		case "add_screen":
			return protoSvc.AddScreen(ctx, a.PrototypeID, apitypes.CreatePrototypeScreenRequest{
				Title: a.Title, Slug: a.Slug, DeviceType: a.DeviceType, HTML: a.HTML, Prompt: a.Prompt,
			})
		case "edit":
			sc, res, mode, err := protoSvc.EditScreen(ctx, a.PrototypeID, a.ScreenID, apitypes.EditPrototypeScreenRequest{
				Prompt: a.Prompt, HTML: a.HTML, Edits: a.Edits,
				ApplyQueuedPins: a.ApplyQueuedPins, AgentID: "mcp", Locale: a.Locale,
			})
			if err != nil {
				return nil, err
			}
			return map[string]any{"screen": sc, "resolved_annotations": res, "mode": mode}, nil
		case "autofix":
			sid := strings.TrimSpace(a.ScreenID)
			if sid == "" {
				if p, err := st.GetPrototype(ctx, a.PrototypeID); err == nil && len(p.Screens) > 0 {
					sid = p.EntryScreenID
					if sid == "" {
						sid = p.Screens[0].ID
					}
				}
			}
			return protoSvc.AutoFixScreen(ctx, a.PrototypeID, sid, a.ApplyQueuedPins)
		case "restore_revision":
			sc, rev, err := protoSvc.RestoreRevision(ctx, a.PrototypeID, a.ScreenID, a.RevisionID, a.RevisionNo)
			if err != nil {
				return nil, err
			}
			return map[string]any{"screen": sc, "revision": rev}, nil
		case "list_revisions":
			revs, err := st.ListPrototypeRevisions(ctx, a.ScreenID, 30)
			if err != nil {
				return nil, err
			}
			return map[string]any{"items": revs, "total": len(revs)}, nil
		case "list_annotations":
			anns, err := st.ListPrototypeAnnotations(ctx, a.PrototypeID, a.ScreenID)
			if err != nil {
				return nil, err
			}
			return map[string]any{"items": anns, "total": len(anns)}, nil
		case "annotate":
			status := domain.AnnotationStatus(strings.TrimSpace(a.Status))
			if !status.Valid() {
				status = domain.AnnotationQueued
			}
			ann, err := st.CreatePrototypeAnnotation(ctx, domain.PrototypeAnnotation{
				PrototypeID:  a.PrototypeID,
				ScreenID:     a.ScreenID,
				Selector:     a.Selector,
				ElementLabel: a.ElementLabel,
				Author:       "agent",
				Body:         a.Body,
				Status:       status,
			})
			if err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventPrototypeUpdated, map[string]any{"op": "annotation_created", "id": a.PrototypeID, "screen_id": a.ScreenID})
			return ann, nil
		case "update_tweaks":
			if len(a.TweaksState) == 0 {
				return nil, domain.NewError(domain.ErrInvalidArgument, "tweaks_state is required")
			}
			cur, err := st.GetPrototype(ctx, a.PrototypeID)
			if err != nil {
				return nil, err
			}
			merged := map[string]any{}
			for k, v := range cur.TweaksState {
				merged[k] = v
			}
			for k, v := range a.TweaksState {
				merged[k] = v
			}
			upd, err := st.UpdatePrototype(ctx, cur.ID, store.PrototypePatch{TweaksState: merged})
			if err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventPrototypeUpdated, map[string]any{"op": "updated", "id": upd.ID})
			return upd, nil
		case "variants":
			vars, err := protoSvc.GenerateVariants(ctx, a.PrototypeID, a.ScreenID, apitypes.GenerateVariantsRequest{
				Prompt: a.Prompt, Count: a.Count, CreativeRange: a.CreativeRange, Aspects: a.Aspects, Locale: a.Locale,
			})
			if err != nil {
				return nil, err
			}
			return map[string]any{"items": vars, "total": len(vars)}, nil
		case "promote":
			return protoSvc.PromoteVariant(ctx, a.PrototypeID, a.ScreenID)
		case "critique":
			return protoSvc.CritiqueScreen(ctx, a.PrototypeID, a.ScreenID)
		case "sync_canvas":
			p, err := st.GetPrototype(ctx, a.PrototypeID)
			if err != nil {
				return nil, err
			}
			boardID := p.CanvasBoardID
			if boardID == "" {
				boardID = "default"
			}
			nodeIDs := map[string]string{}
			createdNodes := 0
			for i, sc := range p.Screens {
				node, cErr := st.CreateCanvasNode(ctx, domain.CanvasNode{
					BoardID: boardID,
					Kind:    domain.CanvasNodePrototype,
					RefID:   p.ID + ":" + sc.ID,
					Title:   sc.Title,
					BodyMD:  fmt.Sprintf("`%s` · `%s`", p.ArtifactKind, sc.DeviceType),
					X:       float64(80 + i*340),
					Y:       120,
					W:       280,
					H:       190,
					Meta:    map[string]any{"prototype_id": p.ID, "screen_id": sc.ID, "device_type": string(sc.DeviceType), "slug": sc.Slug},
				})
				if cErr == nil {
					nodeIDs[sc.ID] = node.ID
					createdNodes++
				}
			}
			for _, edge := range p.Flow {
				if fromNode, ok1 := nodeIDs[edge.FromScreenID]; ok1 {
					if toNode, ok2 := nodeIDs[edge.ToScreenID]; ok2 {
						_, _ = st.CreateCanvasEdge(ctx, domain.CanvasEdge{
							BoardID: boardID, SourceNodeID: fromNode, TargetNodeID: toNode, Label: edge.Label, Style: domain.CanvasEdgeFlow,
						})
					}
				}
			}
			emitMCPEvent(ctx, hub, domain.EventCanvasUpdated, map[string]any{"board_id": boardID, "source": "prototype:" + p.ID})
			return map[string]any{"board_id": boardID, "created_nodes": createdNodes}, nil
		case "handoff":
			return protoSvc.ExportHandoff(ctx, a.PrototypeID, "")
		default:
			return nil, domain.NewError(domain.ErrInvalidArgument, "unsupported prototype_manage action")
		}
	}
}

func makeWorkspaceSnapshotHandler(st *store.Store, idx *index.Engine, protoSvc *prototype.Service) mcpserver.ActionHandler {
	return func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
		var a struct {
			ProjectID     string `json:"project_id"`
			PrototypeID   string `json:"prototype_id"`
			ScreenID      string `json:"screen_id"`
			CanvasBoardID string `json:"canvas_board_id"`
		}
		_ = json.Unmarshal(rawArgs, &a)

		snap := map[string]any{}
		if idx != nil {
			ins, _ := idx.Insights()
			_, untagged := idx.TagCounts()
			snap["vault"] = map[string]any{
				"total_assets":   ins.IndexStats.IndexedAssets,
				"untagged_count": untagged,
			}
		}

		// Projects overview
		if projs, err := st.ListProjects(ctx, ""); err == nil {
			pItems := make([]map[string]any, 0, min(10, len(projs)))
			for i, p := range projs {
				if i >= 10 {
					break
				}
				pItems = append(pItems, map[string]any{
					"id": p.ID, "title": p.Title, "stage": p.Stage,
					"doc_chars": len(p.MarkdownDoc), "linked_assets": len(p.Assets),
				})
			}
			snap["projects"] = map[string]any{"total": len(projs), "recent": pItems}
		}

		// Prototypes overview
		if protos, err := st.ListPrototypes(ctx, store.PrototypeFilter{}); err == nil {
			prItems := make([]map[string]any, 0, min(10, len(protos)))
			for i, p := range protos {
				if i >= 10 {
					break
				}
				entry := map[string]any{
					"id": p.ID, "title": p.Title, "artifact_kind": p.ArtifactKind,
					"device_type": p.DeviceType, "screen_count": len(p.Screens),
				}
				if anns, aErr := st.ListPrototypeAnnotations(ctx, p.ID, ""); aErr == nil {
					openPins := 0
					for _, an := range anns {
						if an.Status != domain.AnnotationResolved {
							openPins++
						}
					}
					entry["open_pins"] = openPins
				}
				prItems = append(prItems, entry)
			}
			snap["prototypes"] = map[string]any{"total": len(protos), "recent": prItems}
		}

		// Open tasks overview
		if tasks, err := st.ListTasks(ctx, store.TaskFilter{}); err == nil {
			openCount := 0
			openItems := make([]map[string]any, 0, 10)
			for _, tk := range tasks {
				if tk.Status != domain.TaskDone {
					openCount++
					if len(openItems) < 10 {
						openItems = append(openItems, map[string]any{
							"id": tk.ID, "title": tk.Title, "status": tk.Status,
							"priority": tk.Priority, "project_id": tk.ProjectID,
						})
					}
				}
			}
			snap["tasks"] = map[string]any{"total": len(tasks), "open_count": openCount, "open_sample": openItems}
		}

		// Canvas boards overview
		if boards, err := st.ListCanvasBoards(ctx); err == nil {
			snap["canvas_boards"] = boards
		}

		// Expand active focused item(s) if caller supplied them
		focus := map[string]any{}
		if pid := strings.TrimSpace(a.ProjectID); pid != "" {
			if p, err := st.GetProject(ctx, pid); err == nil {
				docPreview := p.MarkdownDoc
				if len(docPreview) > 1200 {
					docPreview = docPreview[:1200] + "\n..."
				}
				focus["project"] = map[string]any{
					"id": p.ID, "title": p.Title, "stage": p.Stage, "summary": p.Summary,
					"linked_assets": len(p.Assets), "markdown_preview": docPreview,
				}
			}
		}
		if prid := strings.TrimSpace(a.PrototypeID); prid != "" {
			if p, err := st.GetPrototype(ctx, prid); err == nil {
				sid := strings.TrimSpace(a.ScreenID)
				if sid == "" {
					if p.EntryScreenID != "" {
						sid = p.EntryScreenID
					} else if len(p.Screens) > 0 {
						sid = p.Screens[0].ID
					}
				}
				pf := map[string]any{
					"id": p.ID, "title": p.Title, "design_system_id": p.DesignSystemID,
					"screen_count": len(p.Screens), "active_screen_id": sid,
				}
				if sid != "" && protoSvc != nil {
					if obs, oErr := protoSvc.ObserveScreen(ctx, p.ID, sid); oErr == nil {
						pf["active_screen_observation"] = obs
					}
				}
				focus["prototype"] = pf
			}
		}
		if bid := strings.TrimSpace(a.CanvasBoardID); bid != "" {
			if nodes, edges, err := st.GetCanvasBoard(ctx, bid); err == nil {
				focus["canvas"] = map[string]any{
					"board_id":    bid,
					"node_count":  len(nodes),
					"edge_count":  len(edges),
					"diagnostics": analyzeCanvasBoardSpatial(nodes, edges),
				}
			}
		}
		if len(focus) > 0 {
			snap["focus"] = focus
		}
		return snap, nil
	}
}

func makeProjectManageHandler(st *store.Store, idx *index.Engine, hub kernel.EventHub) mcpserver.ActionHandler {
	return func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
		var a struct {
			Action        string                        `json:"action"`
			ProjectID     string                        `json:"project_id"`
			Title         string                        `json:"title"`
			Summary       string                        `json:"summary"`
			Stage         string                        `json:"stage"`
			MarkdownDoc   *string                       `json:"markdown_doc"`
			AppendMD      string                        `json:"append_md"`
			Edits         []apitypes.ScreenEditPatchDTO `json:"edits"`
			RevisionID    string                        `json:"revision_id"`
			AssetID       string                        `json:"asset_id"`
			AssetIDs      []string                      `json:"asset_ids"`
			Role          string                        `json:"role"`
			Tags          []string                      `json:"tags"`
			CascadeAssets bool                          `json:"cascade_assets"`
			SyncBack      bool                          `json:"sync_back"`
			Reason        string                        `json:"reason"`
		}
		if err := json.Unmarshal(rawArgs, &a); err != nil {
			return nil, domain.NewError(domain.ErrInvalidArgument, "invalid project_manage arguments")
		}
		syncProj := func(op, id, stage string) {
			if idx != nil {
				idx.SyncProjects(ctx, st)
			}
			emitMCPEvent(ctx, hub, domain.EventCreatorProject, map[string]string{"op": op, "id": id, "stage": stage})
		}
		switch strings.ToLower(strings.TrimSpace(a.Action)) {
		case "list":
			items, err := st.ListProjects(ctx, domain.ProjectStage(a.Stage))
			if err != nil {
				return nil, err
			}
			return map[string]any{"items": items, "total": len(items)}, nil
		case "get":
			return st.GetProject(ctx, a.ProjectID)
		case "list_revisions":
			revs, err := st.ListProjectRevisions(ctx, a.ProjectID)
			if err != nil {
				return nil, err
			}
			return map[string]any{"items": revs, "total": len(revs)}, nil
		case "create":
			doc := ""
			if a.MarkdownDoc != nil {
				doc = *a.MarkdownDoc
			}
			p, err := st.CreateProject(ctx, domain.CreatorProject{
				Title: a.Title, Summary: a.Summary, Stage: domain.ProjectStage(a.Stage),
				MarkdownDoc: doc, Tags: a.Tags,
			}, a.AssetIDs)
			if err != nil {
				return nil, err
			}
			syncProj("created", p.ID, string(p.Stage))
			return p, nil
		case "update", "patch_doc":
			cur, err := st.GetProject(ctx, a.ProjectID)
			if err != nil {
				return nil, err
			}
			patch := store.ProjectPatch{}
			if strings.TrimSpace(a.Title) != "" {
				t := strings.TrimSpace(a.Title)
				patch.Title = &t
			}
			if strings.TrimSpace(a.Summary) != "" {
				sm := strings.TrimSpace(a.Summary)
				patch.Summary = &sm
			}
			if strings.TrimSpace(a.Stage) != "" {
				stVal := domain.ProjectStage(strings.TrimSpace(a.Stage))
				patch.Stage = &stVal
			}
			if a.Tags != nil {
				patch.Tags = &a.Tags
			}
			nextDoc := cur.MarkdownDoc
			docModified := false
			if len(a.Edits) > 0 {
				patched, cnt, pErr := applyTextEdits(nextDoc, a.Edits)
				if pErr != nil {
					return nil, pErr
				}
				nextDoc = patched
				docModified = cnt > 0
			} else if a.MarkdownDoc != nil {
				nextDoc = *a.MarkdownDoc
				docModified = nextDoc != cur.MarkdownDoc
			}
			if strings.TrimSpace(a.AppendMD) != "" {
				if strings.TrimSpace(nextDoc) != "" && !strings.HasSuffix(nextDoc, "\n") {
					nextDoc += "\n"
				}
				if strings.TrimSpace(nextDoc) != "" {
					nextDoc += "\n"
				}
				nextDoc += strings.TrimSpace(a.AppendMD) + "\n"
				docModified = true
			}
			if docModified {
				patch.MarkdownDoc = &nextDoc
			}
			var savedRev *domain.ProjectRevision
			if docModified || patch.Title != nil || patch.Summary != nil {
				reason := strings.TrimSpace(a.Reason)
				if reason == "" {
					reason = "agent_edit"
				}
				if rv, rErr := st.SaveProjectRevision(ctx, cur.ID, cur.Title, cur.Summary, cur.MarkdownDoc, "agent", reason); rErr == nil {
					savedRev = &rv
				}
			}
			upd, err := st.UpdateProject(ctx, cur.ID, patch)
			if err != nil {
				return nil, err
			}
			syncProj("updated", upd.ID, string(upd.Stage))
			out := map[string]any{"project": upd}
			if savedRev != nil {
				out["previous_revision_id"] = savedRev.ID
			}
			return out, nil
		case "restore_revision":
			if strings.TrimSpace(a.RevisionID) == "" {
				return nil, domain.NewError(domain.ErrInvalidArgument, "revision_id is required")
			}
			upd, err := st.RestoreProjectRevision(ctx, a.ProjectID, a.RevisionID)
			if err != nil {
				return nil, err
			}
			syncProj("updated", upd.ID, string(upd.Stage))
			return upd, nil
		case "link_asset":
			p, err := st.LinkProjectAsset(ctx, a.ProjectID, a.AssetID, domain.ProjectAssetRole(a.Role), 0)
			if err != nil {
				return nil, err
			}
			syncProj("updated", p.ID, string(p.Stage))
			return p, nil
		case "unlink_asset":
			if err := st.UnlinkProjectAsset(ctx, a.ProjectID, a.AssetID); err != nil {
				return nil, err
			}
			syncProj("updated", a.ProjectID, "")
			return map[string]string{"removed": a.AssetID}, nil
		case "promote":
			p, cascaded, err := st.PromoteProject(ctx, a.ProjectID, domain.ProjectStage(a.Stage), a.CascadeAssets)
			if err != nil {
				return nil, err
			}
			if idx != nil {
				idx.SyncProjects(ctx, st)
				for _, aid := range cascaded {
					idx.SyncAssetFromStore(ctx, st, aid)
				}
			}
			emitMCPEvent(ctx, hub, domain.EventCreatorProject, map[string]string{"op": "promoted", "id": p.ID, "stage": string(p.Stage)})
			return map[string]any{"project": p, "cascaded_assets": len(cascaded)}, nil
		case "sync_checklist":
			res, err := st.SyncProjectChecklistTasks(ctx, a.ProjectID, a.SyncBack)
			if err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCreatorTask, map[string]any{"op": "checklist_synced", "project_id": a.ProjectID})
			emitMCPEvent(ctx, hub, domain.EventCreatorProject, map[string]string{"op": "updated", "id": a.ProjectID})
			return map[string]any{
				"created":          res.Created,
				"updated":          res.Updated,
				"synced":           res.Synced,
				"markdown_updated": res.MarkdownUpdated,
				"items":            res.Items,
			}, nil
		default:
			return nil, domain.NewError(domain.ErrInvalidArgument, "unsupported project_manage action")
		}
	}
}

func makeCanvasManageHandler(st *store.Store, idx *index.Engine, hub kernel.EventHub) mcpserver.ActionHandler {
	return func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
		var a struct {
			Action       string   `json:"action"`
			BoardID      string   `json:"board_id"`
			NodeID       string   `json:"node_id"`
			EdgeID       string   `json:"edge_id"`
			Kind         string   `json:"kind"`
			RefID        string   `json:"ref_id"`
			Title        *string  `json:"title"`
			BodyMD       *string  `json:"body_md"`
			X            *float64 `json:"x"`
			Y            *float64 `json:"y"`
			W            *float64 `json:"w"`
			H            *float64 `json:"h"`
			Color        *string  `json:"color"`
			SourceNodeID string   `json:"source_node_id"`
			TargetNodeID string   `json:"target_node_id"`
			Label        string   `json:"label"`
			Style        string   `json:"style"`
		}
		if err := json.Unmarshal(rawArgs, &a); err != nil {
			return nil, domain.NewError(domain.ErrInvalidArgument, "invalid canvas_manage arguments")
		}
		boardID := strings.TrimSpace(a.BoardID)
		if boardID == "" {
			boardID = "default"
		}
		switch strings.ToLower(strings.TrimSpace(a.Action)) {
		case "list_boards":
			boards, err := st.ListCanvasBoards(ctx)
			if err != nil {
				return nil, err
			}
			return map[string]any{"boards": boards, "total": len(boards)}, nil
		case "get_board":
			nodes, edges, err := st.GetCanvasBoard(ctx, boardID)
			if err != nil {
				return nil, err
			}
			return map[string]any{
				"board_id":    boardID,
				"nodes":       nodes,
				"edges":       edges,
				"diagnostics": analyzeCanvasBoardSpatial(nodes, edges),
			}, nil
		case "create_node":
			title := ""
			if a.Title != nil {
				title = *a.Title
			}
			body := ""
			if a.BodyMD != nil {
				body = *a.BodyMD
			}
			color := ""
			if a.Color != nil {
				color = *a.Color
			}
			var x, y, w, h float64
			if a.X != nil {
				x = *a.X
			}
			if a.Y != nil {
				y = *a.Y
			}
			if a.W != nil {
				w = *a.W
			}
			if a.H != nil {
				h = *a.H
			}
			kind := domain.CanvasNodeKind(strings.TrimSpace(a.Kind))
			if kind == "" {
				kind = domain.CanvasNodeNote
			}
			node, err := st.CreateCanvasNode(ctx, domain.CanvasNode{
				BoardID: boardID, Kind: kind, RefID: a.RefID,
				Title: title, BodyMD: body, X: x, Y: y, W: w, H: h, Color: color,
			})
			if err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCanvasUpdated, map[string]any{"op": "node_created", "board_id": node.BoardID, "node_id": node.ID})
			return node, nil
		case "update_node":
			patch := store.CanvasNodePatch{
				Title: a.Title, BodyMD: a.BodyMD, X: a.X, Y: a.Y, W: a.W, H: a.H, Color: a.Color,
			}
			if strings.TrimSpace(a.Kind) != "" {
				k := domain.CanvasNodeKind(strings.TrimSpace(a.Kind))
				patch.Kind = &k
			}
			upd, err := st.UpdateCanvasNode(ctx, a.NodeID, patch)
			if err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCanvasUpdated, map[string]any{"op": "node_updated", "board_id": upd.BoardID, "node_id": upd.ID})
			return upd, nil
		case "delete_node":
			if err := st.DeleteCanvasNode(ctx, a.NodeID); err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCanvasUpdated, map[string]any{"op": "node_deleted", "board_id": boardID, "node_id": a.NodeID})
			return map[string]string{"deleted": a.NodeID}, nil
		case "create_edge":
			edge, err := st.CreateCanvasEdge(ctx, domain.CanvasEdge{
				BoardID: boardID, SourceNodeID: a.SourceNodeID, TargetNodeID: a.TargetNodeID,
				Label: a.Label, Style: domain.CanvasEdgeStyle(a.Style),
			})
			if err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCanvasUpdated, map[string]any{"op": "edge_created", "board_id": edge.BoardID, "edge_id": edge.ID})
			return edge, nil
		case "delete_edge":
			if err := st.DeleteCanvasEdge(ctx, a.EdgeID); err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCanvasUpdated, map[string]any{"op": "edge_deleted", "edge_id": a.EdgeID})
			return map[string]string{"deleted": a.EdgeID}, nil
		case "auto_layout":
			nodes, _, err := st.GetCanvasBoard(ctx, boardID)
			if err != nil {
				return nil, err
			}
			updates := store.ComputeCanvasAutoLayout(nodes)
			if len(updates) > 0 {
				if _, err := st.BatchUpdateCanvasLayout(ctx, boardID, updates); err != nil {
					return nil, err
				}
			}
			afterNodes, afterEdges, err := st.GetCanvasBoard(ctx, boardID)
			if err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCanvasUpdated, map[string]any{"op": "auto_layout", "board_id": boardID, "updated": len(updates)})
			return map[string]any{
				"board_id":    boardID,
				"updated":     len(updates),
				"nodes":       afterNodes,
				"diagnostics": analyzeCanvasBoardSpatial(afterNodes, afterEdges),
			}, nil
		case "export_markdown":
			title, md, nodes, _, err := st.BuildCanvasBoardMarkdown(ctx, boardID)
			if err != nil {
				return nil, err
			}
			return map[string]any{"board_id": boardID, "title": title, "markdown": md, "node_count": len(nodes)}, nil
		case "export_project":
			boardTitle, md, nodes, _, err := st.BuildCanvasBoardMarkdown(ctx, boardID)
			if err != nil {
				return nil, err
			}
			projTitle := boardTitle
			if a.Title != nil && strings.TrimSpace(*a.Title) != "" {
				projTitle = strings.TrimSpace(*a.Title)
			}
			var assetIDs []string
			seen := map[string]bool{}
			for _, n := range nodes {
				if n.Kind == domain.CanvasNodeAsset && n.RefID != "" && !seen[n.RefID] {
					seen[n.RefID] = true
					assetIDs = append(assetIDs, n.RefID)
				}
			}
			p, err := st.CreateProject(ctx, domain.CreatorProject{
				Title: projTitle, Summary: fmt.Sprintf("Synthesized from Canvas board %q (%d nodes)", boardID, len(nodes)),
				Stage: domain.ProjectBuilding, MarkdownDoc: md,
			}, assetIDs)
			if err != nil {
				return nil, err
			}
			if idx != nil {
				idx.SyncProjects(ctx, st)
			}
			emitMCPEvent(ctx, hub, domain.EventCreatorProject, map[string]string{"op": "created", "id": p.ID, "stage": string(p.Stage)})
			return map[string]any{"project": p, "node_count": len(nodes)}, nil
		default:
			return nil, domain.NewError(domain.ErrInvalidArgument, "unsupported canvas_manage action")
		}
	}
}

func makeTaskManageHandler(st *store.Store, hub kernel.EventHub) mcpserver.ActionHandler {
	return func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
		var a struct {
			Action          string   `json:"action"`
			TaskID          string   `json:"task_id"`
			Title           *string  `json:"title"`
			DescriptionMD   *string  `json:"description_md"`
			Status          *string  `json:"status"`
			Priority        *string  `json:"priority"`
			ProjectID       *string  `json:"project_id"`
			TopicID         *string  `json:"topic_id"`
			AssigneeKind    *string  `json:"assignee_kind"`
			AssigneeAgentID *string  `json:"assignee_agent_id"`
			Tags            []string `json:"tags"`
			AssetIDs        []string `json:"asset_ids"`
		}
		if err := json.Unmarshal(rawArgs, &a); err != nil {
			return nil, domain.NewError(domain.ErrInvalidArgument, "invalid task_manage arguments")
		}
		switch strings.ToLower(strings.TrimSpace(a.Action)) {
		case "list":
			f := store.TaskFilter{}
			if a.Status != nil {
				f.Status = domain.TaskStatus(*a.Status)
			}
			if a.Priority != nil {
				f.Priority = domain.TaskPriority(*a.Priority)
			}
			if a.ProjectID != nil {
				f.ProjectID = *a.ProjectID
			}
			if a.TopicID != nil {
				f.TopicID = *a.TopicID
			}
			items, err := st.ListTasks(ctx, f)
			if err != nil {
				return nil, err
			}
			return map[string]any{"items": items, "total": len(items)}, nil
		case "get":
			return st.GetTask(ctx, a.TaskID)
		case "create":
			tk := domain.CreatorTask{Tags: a.Tags, AssetIDs: a.AssetIDs}
			if a.Title != nil {
				tk.Title = *a.Title
			}
			if a.DescriptionMD != nil {
				tk.DescriptionMD = *a.DescriptionMD
			}
			if a.Status != nil {
				tk.Status = normalizeTaskStatus(*a.Status)
			}
			if a.Priority != nil {
				tk.Priority = normalizeTaskPriority(*a.Priority)
			}
			if a.ProjectID != nil {
				tk.ProjectID = *a.ProjectID
			}
			if a.TopicID != nil {
				tk.TopicID = *a.TopicID
			}
			if a.AssigneeKind != nil {
				tk.AssigneeKind = normalizeAssigneeKind(*a.AssigneeKind)
			}
			if a.AssigneeAgentID != nil {
				tk.AssigneeAgentID = *a.AssigneeAgentID
			}
			created, err := st.CreateTask(ctx, tk)
			if err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCreatorTask, map[string]string{"op": "created", "id": created.ID})
			return created, nil
		case "update":
			patch := store.TaskPatch{
				Title: a.Title, DescriptionMD: a.DescriptionMD, ProjectID: a.ProjectID,
				TopicID: a.TopicID, AssigneeAgentID: a.AssigneeAgentID,
			}
			if a.Tags != nil {
				patch.Tags = &a.Tags
			}
			if a.AssetIDs != nil {
				patch.AssetIDs = &a.AssetIDs
			}
			if a.Status != nil {
				v := normalizeTaskStatus(*a.Status)
				patch.Status = &v
			}
			if a.Priority != nil {
				v := normalizeTaskPriority(*a.Priority)
				patch.Priority = &v
			}
			if a.AssigneeKind != nil {
				v := normalizeAssigneeKind(*a.AssigneeKind)
				patch.AssigneeKind = &v
			}
			upd, err := st.UpdateTask(ctx, a.TaskID, patch)
			if err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCreatorTask, map[string]string{"op": "updated", "id": upd.ID})
			return upd, nil
		case "delete":
			if err := st.DeleteTask(ctx, a.TaskID); err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCreatorTask, map[string]string{"op": "deleted", "id": a.TaskID})
			return map[string]string{"deleted": a.TaskID}, nil
		default:
			return nil, domain.NewError(domain.ErrInvalidArgument, "unsupported task_manage action")
		}
	}
}

func makeHistoryUndoHandler(st *store.Store, idx *index.Engine, hub kernel.EventHub) mcpserver.ActionHandler {
	return func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
		var a struct {
			Action   string `json:"action"`
			ChangeID string `json:"change_id"`
			Limit    int    `json:"limit"`
		}
		if err := json.Unmarshal(rawArgs, &a); err != nil {
			return nil, domain.NewError(domain.ErrInvalidArgument, "invalid history_undo arguments")
		}
		switch strings.ToLower(strings.TrimSpace(a.Action)) {
		case "list":
			lim := a.Limit
			if lim <= 0 || lim > 50 {
				lim = 20
			}
			items, err := st.ListChanges(ctx, lim)
			if err != nil {
				return nil, err
			}
			return map[string]any{"items": items, "total": len(items)}, nil
		case "undo":
			if strings.TrimSpace(a.ChangeID) == "" {
				return nil, domain.NewError(domain.ErrInvalidArgument, "change_id is required")
			}
			summary, ids, err := st.UndoChange(ctx, a.ChangeID)
			if err != nil {
				return nil, err
			}
			if idx != nil {
				for _, id := range ids {
					idx.SyncAssetFromStore(ctx, st, id)
				}
				idx.SyncCollections(ctx, st)
			}
			emitMCPEvent(ctx, hub, domain.EventCreatorChange, map[string]any{"op": "undo", "change_id": a.ChangeID, "affected": len(ids)})
			emitMCPEvent(ctx, hub, domain.EventVaultCollection, map[string]string{"op": "undo", "change_id": a.ChangeID})
			return map[string]any{"undone": true, "change_id": a.ChangeID, "summary": summary, "affected_ids": ids}, nil
		case "redo":
			if strings.TrimSpace(a.ChangeID) == "" {
				return nil, domain.NewError(domain.ErrInvalidArgument, "change_id is required")
			}
			summary, ids, err := st.RedoChange(ctx, a.ChangeID)
			if err != nil {
				return nil, err
			}
			if idx != nil {
				for _, id := range ids {
					idx.SyncAssetFromStore(ctx, st, id)
				}
				idx.SyncCollections(ctx, st)
			}
			emitMCPEvent(ctx, hub, domain.EventCreatorChange, map[string]any{"op": "redo", "change_id": a.ChangeID, "affected": len(ids)})
			emitMCPEvent(ctx, hub, domain.EventVaultCollection, map[string]string{"op": "redo", "change_id": a.ChangeID})
			return map[string]any{"redone": true, "change_id": a.ChangeID, "summary": summary, "affected_ids": ids}, nil
		default:
			return nil, domain.NewError(domain.ErrInvalidArgument, "action must be list, undo, or redo")
		}
	}
}

func applyTextEdits(doc string, edits []apitypes.ScreenEditPatchDTO) (string, int, error) {
	out := doc
	applied := 0
	for i, ed := range edits {
		if ed.OldText == "" {
			return doc, applied, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("edits[%d].old_text is required", i))
		}
		cnt := strings.Count(out, ed.OldText)
		if cnt == 0 {
			return doc, applied, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("edits[%d].old_text not found in current markdown_doc; inspect project first", i))
		}
		if cnt > 1 && !ed.ReplaceAll {
			return doc, applied, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("edits[%d].old_text matched %d times; add surrounding context or set replace_all=true", i, cnt))
		}
		if ed.ReplaceAll {
			out = strings.ReplaceAll(out, ed.OldText, ed.NewText)
		} else {
			out = strings.Replace(out, ed.OldText, ed.NewText, 1)
		}
		applied++
	}
	return out, applied, nil
}

// analyzeCanvasBoardSpatial computes bounding box, overlapping node pairs, and disconnected nodes
// so Agents can genuinely observe spatial layout quality and decide whether to auto-layout or wire edges.
func analyzeCanvasBoardSpatial(nodes []domain.CanvasNode, edges []domain.CanvasEdge) map[string]any {
	connected := map[string]bool{}
	for _, e := range edges {
		connected[e.SourceNodeID] = true
		connected[e.TargetNodeID] = true
	}
	overlaps := make([]map[string]any, 0)
	orphans := make([]string, 0)
	var minX, minY, maxX, maxY float64
	for i, n := range nodes {
		w, h := n.W, n.H
		if w <= 0 {
			w = 260
		}
		if h <= 0 {
			h = 160
		}
		if i == 0 || n.X < minX {
			minX = n.X
		}
		if i == 0 || n.Y < minY {
			minY = n.Y
		}
		if i == 0 || n.X+w > maxX {
			maxX = n.X + w
		}
		if i == 0 || n.Y+h > maxY {
			maxY = n.Y + h
		}
		if !connected[n.ID] {
			orphans = append(orphans, n.ID)
		}
		for j := i + 1; j < len(nodes) && len(overlaps) < 12; j++ {
			m := nodes[j]
			mw, mh := m.W, m.H
			if mw <= 0 {
				mw = 260
			}
			if mh <= 0 {
				mh = 160
			}
			if n.X < m.X+mw && n.X+w > m.X && n.Y < m.Y+mh && n.Y+h > m.Y {
				overlaps = append(overlaps, map[string]any{
					"a_id": n.ID, "a_title": n.Title, "b_id": m.ID, "b_title": m.Title,
				})
			}
		}
	}
	return map[string]any{
		"node_count":    len(nodes),
		"edge_count":    len(edges),
		"overlap_count": len(overlaps),
		"overlaps":      overlaps,
		"orphan_count":  len(orphans),
		"orphan_ids":    orphans,
		"bounds":        map[string]float64{"min_x": minX, "min_y": minY, "max_x": maxX, "max_y": maxY},
	}
}

func normalizeTaskPriority(raw string) domain.TaskPriority {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "p0", "urgent", "critical":
		return domain.PriorityP0
	case "p1", "high":
		return domain.PriorityP1
	case "p2", "medium", "normal":
		return domain.PriorityP2
	case "p3", "low":
		return domain.PriorityP3
	default:
		return domain.TaskPriority(strings.TrimSpace(raw))
	}
}

func normalizeTaskStatus(raw string) domain.TaskStatus {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "todo", "open", "backlog":
		return domain.TaskTodo
	case "in_progress", "doing", "active":
		return domain.TaskInProgress
	case "review", "in_review":
		return domain.TaskReview
	case "done", "completed", "closed":
		return domain.TaskDone
	default:
		return domain.TaskStatus(strings.TrimSpace(raw))
	}
}

func normalizeAssigneeKind(raw string) domain.AssigneeKind {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "human", "user", "creator":
		return domain.AssigneeUser
	case "agent", "ai":
		return domain.AssigneeAgent
	default:
		return domain.AssigneeKind(strings.TrimSpace(raw))
	}
}

func makeUnifiedSearchHandler(st *store.Store, idx *index.Engine) mcpserver.ActionHandler {
	return func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
		var a struct {
			Query string `json:"query"`
			Q     string `json:"q"`
			Scope string `json:"scope"`
			Tag   string `json:"tag"`
			Limit int    `json:"limit"`
		}
		if err := json.Unmarshal(rawArgs, &a); err != nil {
			return nil, domain.NewError(domain.ErrInvalidArgument, "invalid search arguments")
		}
		q := strings.TrimSpace(a.Query)
		if q == "" {
			q = strings.TrimSpace(a.Q)
		}
		lim := a.Limit
		if lim <= 0 || lim > 100 {
			lim = 25
		}
		return ExecuteUnifiedSearch(ctx, st, idx, UnifiedSearchOptions{
			Query: q, Scope: a.Scope, Tag: a.Tag, Limit: lim,
		})
	}
}

func makeTopicManageHandler(st *store.Store, hub kernel.EventHub) mcpserver.ActionHandler {
	return func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
		var a struct {
			Action      string   `json:"action"`
			TopicID     string   `json:"topic_id"`
			Name        *string  `json:"name"`
			Title       *string  `json:"title"`
			Description *string  `json:"description"`
			Summary     string   `json:"summary"`
			ContentMD   string   `json:"content_md"`
			Kind        string   `json:"kind"`
			Status      *string  `json:"status"`
			ProjectID   string   `json:"project_id"`
			Tags        []string `json:"tags"`
			Limit       int      `json:"limit"`
		}
		if err := json.Unmarshal(rawArgs, &a); err != nil {
			return nil, domain.NewError(domain.ErrInvalidArgument, "invalid topic_manage arguments")
		}
		if a.Name == nil && a.Title != nil {
			a.Name = a.Title
		}
		switch strings.ToLower(strings.TrimSpace(a.Action)) {
		case "list":
			var stFilter domain.TopicStatus
			if a.Status != nil {
				stFilter = domain.TopicStatus(*a.Status)
			}
			items, err := st.ListTopics(ctx, stFilter)
			if err != nil {
				return nil, err
			}
			return map[string]any{"items": items, "total": len(items)}, nil
		case "get":
			return st.GetTopic(ctx, a.TopicID)
		case "create":
			name := ""
			if a.Name != nil {
				name = *a.Name
			}
			desc := ""
			if a.Description != nil {
				desc = *a.Description
			}
			if strings.TrimSpace(desc) == "" {
				desc = strings.TrimSpace(a.Summary)
			}
			stVal := domain.TopicActive
			if a.Status != nil && *a.Status != "" {
				stVal = domain.TopicStatus(*a.Status)
			}
			created, err := st.CreateTopic(ctx, domain.Topic{
				Name: name, Description: desc, Status: stVal, Tags: a.Tags,
			})
			if err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCreatorTopic, map[string]string{"op": "created", "id": created.ID})
			return created, nil
		case "update":
			patch := store.TopicPatch{Name: a.Name, Description: a.Description}
			if a.Status != nil {
				v := domain.TopicStatus(*a.Status)
				patch.Status = &v
			}
			if a.Tags != nil {
				patch.Tags = &a.Tags
			}
			upd, err := st.UpdateTopic(ctx, a.TopicID, patch)
			if err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCreatorTopic, map[string]string{"op": "updated", "id": upd.ID})
			return upd, nil
		case "add_module":
			name := ""
			if a.Name != nil {
				name = *a.Name
			}
			summary := strings.TrimSpace(a.Summary)
			if summary == "" {
				summary = strings.TrimSpace(a.ContentMD)
			}
			if summary == "" && a.Description != nil {
				summary = strings.TrimSpace(*a.Description)
			}
			mod, err := st.CreateModule(ctx, domain.TopicModule{
				TopicID: a.TopicID, ProjectID: a.ProjectID, Name: name,
				Summary: summary, Kind: domain.ModuleKind(a.Kind), Tags: a.Tags,
			})
			if err != nil {
				return nil, err
			}
			emitMCPEvent(ctx, hub, domain.EventCreatorTopic, map[string]string{"op": "module_created", "topic_id": mod.TopicID, "module_id": mod.ID})
			return mod, nil
		case "list_digests":
			lim := a.Limit
			if lim <= 0 || lim > 50 {
				lim = 20
			}
			digests, unread, err := st.ListResearchDigests(ctx, store.ResearchDigestFilter{
				TargetID: strings.TrimSpace(a.TopicID), Limit: lim,
			})
			if err != nil {
				return nil, err
			}
			return map[string]any{"items": digests, "total": len(digests), "unread_count": unread}, nil
		default:
			return nil, domain.NewError(domain.ErrInvalidArgument, "unsupported topic_manage action")
		}
	}
}
