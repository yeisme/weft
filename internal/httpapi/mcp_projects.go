package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

type mcpProjectArgs struct {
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

func makeProjectManageHandler(st *store.Store, idx *index.Engine, hub kernel.EventHub) mcpserver.ActionHandler {
	return func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
		var a mcpProjectArgs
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
			return a.update(ctx, st, syncProj)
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
			return a.promote(ctx, st, hub, idx)
		case "sync_checklist":
			return a.syncChecklist(ctx, st, hub)
		default:
			return nil, domain.NewError(domain.ErrInvalidArgument, "unsupported project_manage action")
		}
	}
}

func (a *mcpProjectArgs) update(ctx context.Context, st *store.Store, syncProj func(string, string, string)) (any, error) {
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
	nextDoc, docModified, err := a.editDocument(cur.MarkdownDoc)
	if err != nil {
		return nil, err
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
}

func (a *mcpProjectArgs) syncChecklist(ctx context.Context, st *store.Store, hub kernel.EventHub) (any, error) {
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
}

func (a *mcpProjectArgs) promote(ctx context.Context, st *store.Store, hub kernel.EventHub, idx *index.Engine) (any, error) {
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
}

func (a *mcpProjectArgs) editDocument(current string) (string, bool, error) {
	nextDoc := current
	docModified := false
	if len(a.Edits) > 0 {
		patched, cnt, pErr := applyTextEdits(nextDoc, a.Edits)
		if pErr != nil {
			return "", false, pErr
		}
		nextDoc = patched
		docModified = cnt > 0
	} else if a.MarkdownDoc != nil {
		nextDoc = *a.MarkdownDoc
		docModified = nextDoc != current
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
	return nextDoc, docModified, nil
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
