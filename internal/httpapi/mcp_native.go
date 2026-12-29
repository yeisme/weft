package httpapi

import (
	"context"
	"encoding/json"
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

func makeWorkspaceSnapshotHandler(st *store.Store, idx *index.Engine, protoSvc *prototype.Service) mcpserver.ActionHandler {
	return func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
		var a struct {
			ProjectID     string `json:"project_id"`
			PrototypeID   string `json:"prototype_id"`
			ScreenID      string `json:"screen_id"`
			CanvasBoardID string `json:"canvas_board_id"`
		}
		_ = json.Unmarshal(rawArgs, &a)

		snap := workspaceOverview(ctx, st, idx)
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

func workspaceOverview(ctx context.Context, st *store.Store, idx *index.Engine) map[string]any {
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

	return snap
}
