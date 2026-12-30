package httpapi

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

// Kinds owned by the skills engine (including document patches) must
// fall through without being consumed by the HTTP integration.
func (s *Server) applyAgentProposal(ctx context.Context, prop domain.AgentProposal) (string, string, bool, error) {
	var err error
	args := proposalFields(prop.PatchPayload)
	var result string
	switch prop.Kind {
	case "external_mcp_call":
		result, err = s.applyExternalCall(ctx, args)
	case "prototype_autofix":
		result, err = s.applyPrototypeFix(ctx, args)
	case "prototype_edit":
		result, err = s.applyPrototypeEdit(ctx, args)
	case "project_to_prototype":
		result, err = s.applyPrototypeFromProject(ctx, args)
	default:
		return "", "", false, nil
	}
	return "", result, true, err
}

func (s *Server) applyLocalProposal(ctx context.Context, st *store.Store, prop domain.AgentProposal) (message string, publish func(*store.Store), handled bool, err error) {
	args := proposalFields(prop.PatchPayload)
	switch prop.Kind {
	case "canvas_auto_layout":
		message, publish, err = s.applyCanvasLayout(ctx, st, args)
	case "canvas_export_project":
		message, publish, err = s.applyCanvasExport(ctx, st, args)
	case "project_sync_checklist":
		message, publish, err = s.applyChecklistSync(ctx, st, args)
	case "task_create":
		message, publish, err = s.applyTaskCreation(ctx, st, args)
	case "collection_create":
		message, publish, err = s.applyCollectionCreation(ctx, st, args)
	default:
		return "", nil, false, nil
	}
	return message, publish, true, err
}

func (s *Server) applyExternalCall(ctx context.Context, args proposalFields) (string, error) {
	if s.mcpClients == nil {
		return "", domain.NewError(domain.ErrDaemonRequired, "external MCP client manager unavailable")
	}
	tool := args.text("tool")
	rawArgs, err := json.Marshal(args["arguments"])
	if err != nil || len(rawArgs) == 0 || rawArgs[0] != '{' {
		return "", domain.NewError(domain.ErrInvalidArgument, "external tool arguments must be a JSON object")
	}
	out, isErr := s.mcpClients.CallPrefixedTool(ctx, tool, rawArgs)
	if isErr {
		return "", domain.NewError(domain.ErrInternal, out)
	}
	return fmt.Sprintf("Executed external MCP tool %s: %s", tool, out), nil
}

func (s *Server) applyPrototypeFix(ctx context.Context, args proposalFields) (string, error) {
	if s.protoSvc == nil {
		return "", domain.NewError(domain.ErrDaemonRequired, "prototype service unavailable")
	}
	pid, sid := args.text("prototype_id"), args.text("screen_id")
	res, aErr := s.protoSvc.AutoFixScreen(ctx, pid, sid, args.flag("resolve_queued_pins"))
	if aErr != nil {
		return "", aErr
	}
	msg := fmt.Sprintf("Auto-fixed %d issue(s) (%.1f → %.1f)", len(res.AppliedFixes), res.BeforeScore, res.AfterScore)
	return msg, nil
}

func (s *Server) applyPrototypeEdit(ctx context.Context, args proposalFields) (string, error) {
	if s.protoSvc == nil {
		return "", domain.NewError(domain.ErrDaemonRequired, "prototype service unavailable")
	}
	pid, sid := args.text("prototype_id"), args.text("screen_id")
	if pid == "" || sid == "" {
		return "", domain.NewError(domain.ErrInvalidArgument, "prototype_id and screen_id are required")
	}
	raw, err := json.Marshal(args)
	if err != nil {
		return "", domain.WrapError(domain.ErrInvalidArgument, "invalid prototype edit arguments", err)
	}
	var req apitypes.EditPrototypeScreenRequest
	// A type error can leave valid HTML or individual patches in a partially decoded request.
	if err := json.Unmarshal(raw, &req); err != nil {
		return "", domain.WrapError(domain.ErrInvalidArgument, "invalid prototype edit arguments", err)
	}
	sc, resolved, _, eErr := s.protoSvc.EditScreen(ctx, pid, sid, req)
	if eErr != nil {
		return "", eErr
	}
	return fmt.Sprintf("Updated screen %q to v%d (resolved %d pins)", sc.Title, sc.Revision, resolved), nil
}

func (s *Server) applyCanvasLayout(ctx context.Context, st *store.Store, args proposalFields) (string, func(*store.Store), error) {
	boardID := args.boardID()
	nodes, _, gErr := st.GetCanvasBoard(ctx, boardID)
	if gErr != nil {
		return "", nil, gErr
	}
	updates := store.ComputeCanvasAutoLayout(nodes)
	var publish func(*store.Store)
	if len(updates) > 0 {
		if _, uErr := st.BatchUpdateCanvasLayout(ctx, boardID, updates); uErr != nil {
			return "", nil, uErr
		}
		publish = func(*store.Store) {
			s.publishEvent(ctx, domain.EventCanvasUpdated, map[string]any{"op": "auto_layout", "board_id": boardID, "updated": len(updates)})
		}
	}
	return fmt.Sprintf("Arranged %d cards on Canvas %q", len(updates), boardID), publish, nil
}

func (s *Server) applyCanvasExport(ctx context.Context, st *store.Store, args proposalFields) (string, func(*store.Store), error) {
	boardID := args.boardID()
	boardTitle, md, nodes, _, bErr := st.BuildCanvasBoardMarkdown(ctx, boardID)
	if bErr != nil {
		return "", nil, bErr
	}
	title := args.text("title")
	if title == "" {
		title = boardTitle
	}
	assetIDs := canvasAssetIDs(nodes)
	p, cErr := st.CreateProject(ctx, domain.CreatorProject{
		Title: title, Stage: domain.ProjectBuilding, MarkdownDoc: md,
	}, assetIDs)
	if cErr != nil {
		return "", nil, cErr
	}
	publish := func(st *store.Store) {
		if s.index != nil {
			s.index.SyncProjects(ctx, st)
		}
		s.publishEvent(ctx, domain.EventCreatorProject, map[string]string{"op": "created", "id": p.ID, "stage": string(p.Stage)})
		s.invalidateCacheDomains(projectMutationDomains...)
	}
	return fmt.Sprintf("Created Build project %q from Canvas %q", p.Title, boardID), publish, nil
}

func (s *Server) applyChecklistSync(ctx context.Context, st *store.Store, args proposalFields) (string, func(*store.Store), error) {
	projID := args.text("project_id")
	res, sErr := st.SyncProjectChecklistTasks(ctx, projID, args.flag("sync_back"))
	if sErr != nil {
		return "", nil, sErr
	}
	publish := func(st *store.Store) {
		s.publishEvent(ctx, domain.EventCreatorTask, map[string]any{"op": "checklist_synced", "project_id": projID})
		s.publishEvent(ctx, domain.EventCreatorProject, map[string]string{"op": "updated", "id": projID})
	}
	return fmt.Sprintf("Synced checklist: %d created, %d updated", res.Created, res.Updated), publish, nil
}

func (s *Server) applyPrototypeFromProject(ctx context.Context, args proposalFields) (string, error) {
	if s.protoSvc == nil {
		return "", domain.NewError(domain.ErrDaemonRequired, "prototype service unavailable")
	}
	projID := args.text("project_id")
	proto, pErr := s.protoSvc.SynthesizeFromProject(ctx, projID, apitypes.SynthesizePrototypeFromProjectRequest{
		Title:      args.text("title"),
		DeviceType: args.text("device_type"),
	})
	if pErr != nil {
		return "", pErr
	}
	return fmt.Sprintf("Synthesized Prototype %q (%d screens, id=%s)", proto.Title, len(proto.Screens), proto.ID), nil
}

func (s *Server) applyTaskCreation(ctx context.Context, st *store.Store, args proposalFields) (string, func(*store.Store), error) {
	tk, cErr := st.CreateTask(ctx, domain.CreatorTask{
		Title:         args.text("title"),
		DescriptionMD: args.text("description_md"),
		Status:        normalizeTaskStatus(args.text("status")),
		Priority:      normalizeTaskPriority(args.text("priority")),
		ProjectID:     args.text("project_id"),
		TopicID:       args.text("topic_id"),
	})
	if cErr != nil {
		return "", nil, cErr
	}
	publish := func(st *store.Store) {
		s.publishEvent(ctx, domain.EventCreatorTask, map[string]string{"op": "created", "id": tk.ID})
	}
	return fmt.Sprintf("Created task %q", tk.Title), publish, nil
}

func (s *Server) applyCollectionCreation(ctx context.Context, st *store.Store, args proposalFields) (string, func(*store.Store), error) {
	colKind := domain.CollectionKind(args.text("kind"))
	if colKind == "" {
		colKind = domain.CollectionFolder
	}
	col, cErr := st.CreateCollection(ctx, domain.Collection{
		Name:      args.text("name"),
		Kind:      colKind,
		ParentID:  args.text("parent_id"),
		QueryExpr: args.text("query_expr"),
	})
	if cErr != nil {
		return "", nil, cErr
	}
	publish := func(st *store.Store) {
		if s.index != nil {
			s.index.SyncCollections(ctx, st)
		}
		s.publishEvent(ctx, domain.EventVaultCollection, map[string]string{"op": "created", "id": col.ID})
	}
	return fmt.Sprintf("Created folder %q", col.Name), publish, nil
}
