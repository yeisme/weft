package httpapi

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/prototype"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

type mcpPrototypeArgs struct {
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

func makePrototypeManageHandler(st *store.Store, protoSvc *prototype.Service, hub kernel.EventHub) mcpserver.ActionHandler {
	return func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
		var a mcpPrototypeArgs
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
			return a.observe(ctx, st, protoSvc)
		case "create":
			return protoSvc.CreatePrototype(ctx, apitypes.CreatePrototypeRequest{
				Title: a.Title, ArtifactKind: a.ArtifactKind, DeviceType: a.DeviceType,
				DesignSystemID: a.DesignSystemID, Prompt: a.Prompt, Locale: a.Locale,
			})
		case "from_project":
			return a.fromProject(ctx, protoSvc)
		case "diff_revisions":
			sid := a.revisionScreen(ctx, st)
			return protoSvc.DiffRevisions(ctx, a.PrototypeID, sid, a.FromRevisionNo, a.ToRevisionNo)
		case "generate":
			return a.generate(ctx, protoSvc)
		case "add_screen":
			return protoSvc.AddScreen(ctx, a.PrototypeID, apitypes.CreatePrototypeScreenRequest{
				Title: a.Title, Slug: a.Slug, DeviceType: a.DeviceType, HTML: a.HTML, Prompt: a.Prompt,
			})
		case "edit":
			return a.editScreen(ctx, protoSvc)
		case "autofix":
			sid := a.revisionScreen(ctx, st)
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
			return a.annotate(ctx, st, hub)
		case "update_tweaks":
			return a.updateTweaks(ctx, st, hub)
		case "variants":
			return a.variants(ctx, protoSvc)
		case "promote":
			return protoSvc.PromoteVariant(ctx, a.PrototypeID, a.ScreenID)
		case "critique":
			return protoSvc.CritiqueScreen(ctx, a.PrototypeID, a.ScreenID)
		case "sync_canvas":
			return a.syncCanvas(ctx, st, hub)
		case "handoff":
			return protoSvc.ExportHandoff(ctx, a.PrototypeID, "")
		default:
			return nil, domain.NewError(domain.ErrInvalidArgument, "unsupported prototype_manage action")
		}
	}
}

func (a *mcpPrototypeArgs) observe(ctx context.Context, st *store.Store, protoSvc *prototype.Service) (any, error) {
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
}

func (a *mcpPrototypeArgs) fromProject(ctx context.Context, protoSvc *prototype.Service) (any, error) {
	if strings.TrimSpace(a.ProjectID) == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "project_id is required for from_project")
	}
	return protoSvc.SynthesizeFromProject(ctx, a.ProjectID, apitypes.SynthesizePrototypeFromProjectRequest{
		Title: a.Title, DeviceType: a.DeviceType, ArtifactKind: a.ArtifactKind,
		DesignSystemID: a.DesignSystemID, Locale: a.Locale,
	})
}

func (a *mcpPrototypeArgs) generate(ctx context.Context, protoSvc *prototype.Service) (any, error) {
	p, mode, err := protoSvc.GenerateScreens(ctx, a.PrototypeID, apitypes.GeneratePrototypeRequest{
		Prompt: a.Prompt, ScreenCount: a.Count, Locale: a.Locale,
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{"prototype": p, "mode": mode}, nil
}

func (a *mcpPrototypeArgs) editScreen(ctx context.Context, protoSvc *prototype.Service) (any, error) {
	sc, res, mode, err := protoSvc.EditScreen(ctx, a.PrototypeID, a.ScreenID, apitypes.EditPrototypeScreenRequest{
		Prompt: a.Prompt, HTML: a.HTML, Edits: a.Edits,
		ApplyQueuedPins: a.ApplyQueuedPins, AgentID: "mcp", Locale: a.Locale,
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{"screen": sc, "resolved_annotations": res, "mode": mode}, nil
}

func (a *mcpPrototypeArgs) annotate(ctx context.Context, st *store.Store, hub kernel.EventHub) (any, error) {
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
}

func (a *mcpPrototypeArgs) updateTweaks(ctx context.Context, st *store.Store, hub kernel.EventHub) (any, error) {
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
}

func (a *mcpPrototypeArgs) syncCanvas(ctx context.Context, st *store.Store, hub kernel.EventHub) (any, error) {
	p, err := st.GetPrototype(ctx, a.PrototypeID)
	if err != nil {
		return nil, err
	}
	boardID, createdNodes, err := st.PlacePrototypeOnCanvas(ctx, p)
	if err != nil {
		return nil, err
	}
	emitMCPEvent(ctx, hub, domain.EventCanvasUpdated, map[string]any{"board_id": boardID, "source": "prototype:" + p.ID})
	return map[string]any{"board_id": boardID, "created_nodes": createdNodes}, nil
}

func (a *mcpPrototypeArgs) variants(ctx context.Context, protoSvc *prototype.Service) (any, error) {
	vars, err := protoSvc.GenerateVariants(ctx, a.PrototypeID, a.ScreenID, apitypes.GenerateVariantsRequest{
		Prompt: a.Prompt, Count: a.Count, CreativeRange: a.CreativeRange, Aspects: a.Aspects, Locale: a.Locale,
	})
	if err != nil {
		return nil, err
	}
	return map[string]any{"items": vars, "total": len(vars)}, nil
}

func (a *mcpPrototypeArgs) revisionScreen(ctx context.Context, st *store.Store) string {
	sid := strings.TrimSpace(a.ScreenID)
	if sid == "" {
		if p, err := st.GetPrototype(ctx, a.PrototypeID); err == nil && len(p.Screens) > 0 {
			sid = p.EntryScreenID
			if sid == "" {
				sid = p.Screens[0].ID
			}
		}
	}
	return sid
}
