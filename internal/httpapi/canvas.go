package httpapi

import (
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (s *Server) registerM13Routes() {
	m := s.mux
	// Unified Cross-Entity Search
	m.HandleFunc("GET /api/v1/search", s.handleUnifiedSearch)

	// Spatial Canvas
	m.HandleFunc("GET /api/v1/canvas/boards", s.handleListCanvasBoards)
	m.HandleFunc("GET /api/v1/canvas/boards/{boardId}", s.handleGetCanvasBoard)
	m.HandleFunc("POST /api/v1/canvas/boards/{boardId}", s.handleCanvasBoardAction)
	m.HandleFunc("POST /api/v1/canvas/nodes", s.handleCreateCanvasNode)
	m.HandleFunc("PATCH /api/v1/canvas/nodes/{id}", s.handlePatchCanvasNode)
	m.HandleFunc("DELETE /api/v1/canvas/nodes/{id}", s.handleDeleteCanvasNode)
	m.HandleFunc("POST /api/v1/canvas/nodes:batch-layout", s.handleBatchCanvasLayout)
	m.HandleFunc("POST /api/v1/canvas/edges", s.handleCreateCanvasEdge)
	m.HandleFunc("DELETE /api/v1/canvas/edges/{id}", s.handleDeleteCanvasEdge)

	// Autonomous Scheduled Research Daemon
	m.HandleFunc("GET /api/v1/research/watches", s.handleListResearchWatches)
	m.HandleFunc("POST /api/v1/research/watches", s.handleCreateResearchWatch)
	m.HandleFunc("PATCH /api/v1/research/watches/{id}", s.handlePatchResearchWatch)
	m.HandleFunc("DELETE /api/v1/research/watches/{id}", s.handleDeleteResearchWatch)
	m.HandleFunc("POST /api/v1/research/watches/{id}", s.handleResearchWatchAction)
	m.HandleFunc("GET /api/v1/research/digests", s.handleListResearchDigests)
	m.HandleFunc("POST /api/v1/research/digests/{id}", s.handleResearchDigestAction)

	// Remote ACP (`acp.remote.v1`)
	m.HandleFunc("GET /api/v1/acp/remote/engines", s.handleListRemoteACPEngines)
	m.HandleFunc("GET /api/v1/acp/remote/nodes", s.handleListRemoteACPNodes)
	m.HandleFunc("POST /api/v1/acp/remote/nodes", s.handleCreateRemoteACPNode)
	m.HandleFunc("POST /api/v1/acp/remote/nodes:enroll", s.handleEnrollRemoteACPNode)
	m.HandleFunc("POST /api/v1/acp/remote/nodes/{id}", s.handleRemoteACPNodeAction)
	m.HandleFunc("DELETE /api/v1/acp/remote/nodes/{id}", s.handleDeleteRemoteACPNode)
	m.HandleFunc("POST /api/v1/acp/remote:classify-risk", s.handleClassifyRemoteACPRisk)
	m.HandleFunc("POST /api/v1/acp/remote:scrub-preview", s.handleScrubPreviewRemoteACP)
}

func (s *Server) toCanvasNodeDTO(r *http.Request, n domain.CanvasNode) apitypes.CanvasNodeDTO {
	meta := map[string]any{}
	for k, v := range n.Meta {
		meta[k] = v
	}
	if n.Kind == domain.CanvasNodeAsset && n.RefID != "" && s.index != nil {
		if a, ok := s.index.GetAsset(n.RefID); ok {
			if _, has := meta["rating"]; !has {
				meta["rating"] = a.Rating
			}
			if _, has := meta["stage"]; !has {
				meta["stage"] = string(a.Stage)
			}
			if a.Blob != nil {
				if _, has := meta["media_kind"]; !has {
					meta["media_kind"] = a.Blob.MediaKind
				}
				if a.Blob.MediaKind == "image" {
					if _, has := meta["thumb_url"]; !has {
						meta["thumb_url"] = fmt.Sprintf("/api/v1/vault/assets/%s/content?variant=thumb256", url.PathEscape(a.ID))
					}
				}
			}
		}
	}
	if n.Kind == domain.CanvasNodeTask && n.RefID != "" && r != nil {
		if st, err := s.metadataStore(); err == nil {
			if tsk, tErr := st.GetTask(r.Context(), n.RefID); tErr == nil {
				meta["status"] = string(tsk.Status)
				meta["priority"] = string(tsk.Priority)
				meta["assignee_kind"] = string(tsk.AssigneeKind)
			}
		}
	}
	return apitypes.CanvasNodeDTO{
		ID:        n.ID,
		BoardID:   n.BoardID,
		Kind:      string(n.Kind),
		RefID:     n.RefID,
		Title:     SanitizeString(n.Title),
		BodyMD:    n.BodyMD,
		X:         n.X,
		Y:         n.Y,
		W:         n.W,
		H:         n.H,
		Color:     n.Color,
		Collapsed: n.Collapsed,
		ZIndex:    n.ZIndex,
		Meta:      SanitizeMap(meta),
		CreatedAt: n.CreatedAt,
		UpdatedAt: n.UpdatedAt,
	}
}

func toCanvasEdgeDTO(e domain.CanvasEdge) apitypes.CanvasEdgeDTO {
	return apitypes.CanvasEdgeDTO{
		ID:           e.ID,
		BoardID:      e.BoardID,
		SourceNodeID: e.SourceNodeID,
		TargetNodeID: e.TargetNodeID,
		Label:        SanitizeString(e.Label),
		Style:        string(e.Style),
		Color:        e.Color,
		CreatedAt:    e.CreatedAt,
	}
}

func (s *Server) handleListCanvasBoards(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	boards, err := st.ListCanvasBoards(r.Context())
	if err != nil {
		WriteError(w, err)
		return
	}
	out := make([]apitypes.CanvasBoardSummaryDTO, len(boards))
	for i, b := range boards {
		out[i] = apitypes.CanvasBoardSummaryDTO{
			BoardID:   b.BoardID,
			NodeCount: b.NodeCount,
			EdgeCount: b.EdgeCount,
			UpdatedAt: b.UpdatedAt,
		}
	}
	WriteJSON(w, http.StatusOK, apitypes.ListCanvasBoardsResponse{Boards: out})
}

func (s *Server) handleGetCanvasBoard(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	boardID := strings.TrimSpace(r.PathValue("boardId"))
	if boardID == "" {
		boardID = "default"
	}
	nodes, edges, err := st.GetCanvasBoard(r.Context(), boardID)
	if err != nil {
		WriteError(w, err)
		return
	}
	nodeDTOs := make([]apitypes.CanvasNodeDTO, len(nodes))
	for i, n := range nodes {
		nodeDTOs[i] = s.toCanvasNodeDTO(r, n)
	}
	edgeDTOs := make([]apitypes.CanvasEdgeDTO, len(edges))
	for i, e := range edges {
		edgeDTOs[i] = toCanvasEdgeDTO(e)
	}
	WriteJSON(w, http.StatusOK, apitypes.CanvasBoardResponse{
		BoardID: boardID,
		Nodes:   nodeDTOs,
		Edges:   edgeDTOs,
	})
}

func (s *Server) handleCreateCanvasNode(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateCanvasNodeRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	created, err := st.CreateCanvasNode(r.Context(), domain.CanvasNode{
		BoardID:   req.BoardID,
		Kind:      domain.CanvasNodeKind(req.Kind),
		RefID:     req.RefID,
		Title:     req.Title,
		BodyMD:    req.BodyMD,
		X:         req.X,
		Y:         req.Y,
		W:         req.W,
		H:         req.H,
		Color:     req.Color,
		Collapsed: req.Collapsed,
		ZIndex:    req.ZIndex,
		Meta:      req.Meta,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCanvasUpdated, map[string]any{
		"op": "node_created", "board_id": created.BoardID, "node_id": created.ID,
	})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusCreated, s.toCanvasNodeDTO(r, created))
}

func (s *Server) handlePatchCanvasNode(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.PatchCanvasNodeRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	patch := store.CanvasNodePatch{
		RefID:     req.RefID,
		Title:     req.Title,
		BodyMD:    req.BodyMD,
		X:         req.X,
		Y:         req.Y,
		W:         req.W,
		H:         req.H,
		Color:     req.Color,
		Collapsed: req.Collapsed,
		ZIndex:    req.ZIndex,
		Meta:      req.Meta,
	}
	if req.Kind != nil {
		k := domain.CanvasNodeKind(*req.Kind)
		patch.Kind = &k
	}
	updated, err := st.UpdateCanvasNode(r.Context(), r.PathValue("id"), patch)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCanvasUpdated, map[string]any{
		"op": "node_updated", "board_id": updated.BoardID, "node_id": updated.ID,
	})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusOK, s.toCanvasNodeDTO(r, updated))
}

func (s *Server) handleDeleteCanvasNode(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	boardID := "default"
	if existing, err := st.GetCanvasNode(r.Context(), id); err == nil {
		boardID = existing.BoardID
	}
	if err := st.DeleteCanvasNode(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCanvasUpdated, map[string]any{
		"op": "node_deleted", "board_id": boardID, "node_id": id,
	})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (s *Server) handleBatchCanvasLayout(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.BatchCanvasLayoutRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	rawItems := req.Items
	if len(rawItems) == 0 && len(req.Nodes) > 0 {
		rawItems = req.Nodes
	}
	if len(rawItems) == 0 && len(req.Updates) > 0 {
		rawItems = req.Updates
	}
	updates := make([]store.CanvasLayoutUpdate, len(rawItems))
	for i, it := range rawItems {
		updates[i] = store.CanvasLayoutUpdate{
			ID: it.ID, X: it.X, Y: it.Y, W: it.W, H: it.H, ZIndex: it.ZIndex, Collapsed: it.Collapsed,
		}
	}
	updated, err := st.BatchUpdateCanvasLayout(r.Context(), req.BoardID, updates)
	if err != nil {
		WriteError(w, err)
		return
	}
	out := make([]apitypes.CanvasNodeDTO, len(updated))
	boardID := req.BoardID
	for i, n := range updated {
		out[i] = s.toCanvasNodeDTO(r, n)
		if boardID == "" {
			boardID = n.BoardID
		}
	}
	if boardID == "" {
		boardID = "default"
	}
	s.publishEvent(r.Context(), domain.EventCanvasUpdated, map[string]any{
		"op": "batch_layout", "board_id": boardID, "updated": len(out),
	})
	WriteJSON(w, http.StatusOK, apitypes.BatchCanvasLayoutResponse{Updated: len(out), Nodes: out})
}

func (s *Server) handleCreateCanvasEdge(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.CreateCanvasEdgeRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	created, err := st.CreateCanvasEdge(r.Context(), domain.CanvasEdge{
		BoardID:      req.BoardID,
		SourceNodeID: req.SourceNodeID,
		TargetNodeID: req.TargetNodeID,
		Label:        req.Label,
		Style:        domain.CanvasEdgeStyle(req.Style),
		Color:        req.Color,
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCanvasUpdated, map[string]any{
		"op": "edge_created", "board_id": created.BoardID, "edge_id": created.ID,
	})
	// Edges only re-wire existing nodes, so only the pulse counts can change.
	s.invalidateCacheDomains(cacheDomainInsights)
	WriteJSON(w, http.StatusCreated, toCanvasEdgeDTO(created))
}

func (s *Server) handleDeleteCanvasEdge(w http.ResponseWriter, r *http.Request) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	id := r.PathValue("id")
	if err := st.DeleteCanvasEdge(r.Context(), id); err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(r.Context(), domain.EventCanvasUpdated, map[string]any{
		"op": "edge_deleted", "edge_id": id,
	})
	s.invalidateCacheDomains(cacheDomainInsights)
	WriteJSON(w, http.StatusOK, map[string]string{"deleted": id})
}

func (s *Server) handleCanvasBoardAction(w http.ResponseWriter, r *http.Request) {
	raw := strings.TrimSpace(r.PathValue("boardId"))
	idx := strings.LastIndex(raw, ":")
	if idx <= 0 || idx >= len(raw)-1 {
		writeErrorCode(w, domain.ErrNotFound, "unknown canvas board action", nil)
		return
	}
	boardID := strings.TrimSpace(raw[:idx])
	action := strings.TrimSpace(raw[idx+1:])
	if boardID == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "board_id is required", nil)
		return
	}
	switch action {
	case "auto-layout":
		s.handleCanvasBoardAutoLayout(w, r, boardID)
	case "export-markdown":
		s.handleCanvasBoardExportMarkdown(w, r, boardID)
	case "export-project":
		s.handleCanvasBoardExportProject(w, r, boardID)
	case "hydrate-topic":
		s.handleCanvasBoardHydrateTopic(w, r, boardID)
	default:
		writeErrorCode(w, domain.ErrNotFound, "unknown canvas board action", nil)
	}
}

func (s *Server) handleCanvasBoardAutoLayout(w http.ResponseWriter, r *http.Request, boardID string) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	nodes, edges, err := st.GetCanvasBoard(r.Context(), boardID)
	if err != nil {
		WriteError(w, err)
		return
	}
	updates := store.ComputeCanvasAutoLayout(nodes)
	if len(updates) > 0 {
		if _, err := st.BatchUpdateCanvasLayout(r.Context(), boardID, updates); err != nil {
			WriteError(w, err)
			return
		}
		nodes, edges, err = st.GetCanvasBoard(r.Context(), boardID)
		if err != nil {
			WriteError(w, err)
			return
		}
		s.publishEvent(r.Context(), domain.EventCanvasUpdated, map[string]any{
			"op": "auto_layout", "board_id": boardID, "updated": len(updates),
		})
	}
	nodeDTOs := make([]apitypes.CanvasNodeDTO, len(nodes))
	for i, n := range nodes {
		nodeDTOs[i] = s.toCanvasNodeDTO(r, n)
	}
	edgeDTOs := make([]apitypes.CanvasEdgeDTO, len(edges))
	for i, e := range edges {
		edgeDTOs[i] = toCanvasEdgeDTO(e)
	}
	WriteJSON(w, http.StatusOK, apitypes.AutoLayoutCanvasBoardResponse{
		BoardID: boardID,
		Nodes:   nodeDTOs,
		Edges:   edgeDTOs,
		Updated: len(updates),
	})
}

func (s *Server) handleCanvasBoardExportMarkdown(w http.ResponseWriter, r *http.Request, boardID string) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	title, md, nodes, _, err := st.BuildCanvasBoardMarkdown(r.Context(), boardID)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, apitypes.ExportCanvasMarkdownResponse{
		BoardID:   boardID,
		Title:     SanitizeString(title),
		Markdown:  md,
		NodeCount: len(nodes),
	})
}

func (s *Server) handleCanvasBoardExportProject(w http.ResponseWriter, r *http.Request, boardID string) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.ExportCanvasProjectRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	boardTitle, md, nodes, _, err := st.BuildCanvasBoardMarkdown(r.Context(), boardID)
	if err != nil {
		WriteError(w, err)
		return
	}
	title := strings.TrimSpace(req.Title)
	if title == "" {
		title = strings.TrimSpace(boardTitle)
	}
	if title == "" {
		title = "Spatial Canvas Project"
	}

	stage := domain.ProjectBuilding
	switch strings.ToLower(strings.TrimSpace(req.Stage)) {
	case "", "build", "building":
		stage = domain.ProjectBuilding
	case "idea":
		stage = domain.ProjectIdea
	case "realized":
		stage = domain.ProjectRealized
	case "monetized":
		stage = domain.ProjectMonetized
	default:
		writeErrorCode(w, domain.ErrInvalidArgument, "invalid project stage", nil)
		return
	}

	seen := map[string]bool{}
	assetIDs := make([]string, 0)
	coverID := ""
	for _, n := range nodes {
		if n.Kind != domain.CanvasNodeAsset {
			continue
		}
		aid := strings.TrimSpace(n.RefID)
		if aid == "" || seen[aid] {
			continue
		}
		seen[aid] = true
		assetIDs = append(assetIDs, aid)
		if coverID == "" {
			if asset, aErr := st.GetAsset(r.Context(), aid); aErr == nil && asset.Blob != nil && asset.Blob.MediaKind == "image" {
				coverID = aid
			}
		}
	}

	summary := fmt.Sprintf("Exported from Spatial Canvas board %s (%d nodes).", title, len(nodes))
	proj, err := st.CreateProject(r.Context(), domain.CreatorProject{
		Title:        title,
		Summary:      summary,
		Stage:        stage,
		MarkdownDoc:  md,
		CoverAssetID: coverID,
		Tags:         []string{"canvas"},
	}, assetIDs)
	if err != nil {
		WriteError(w, err)
		return
	}
	if s.index != nil {
		s.index.SyncProjects(r.Context(), st)
	}
	s.publishEvent(r.Context(), domain.EventCreatorProject, map[string]string{
		"op": "created", "id": proj.ID, "stage": string(proj.Stage), "board_id": boardID,
	})
	s.invalidateCacheDomains(projectMutationDomains...)
	WriteJSON(w, http.StatusCreated, apitypes.ExportCanvasProjectResponse{
		Project:          toProjectDTO(proj),
		LinkedAssetCount: len(proj.Assets),
		Markdown:         md,
	})
}

func (s *Server) handleCanvasBoardHydrateTopic(w http.ResponseWriter, r *http.Request, boardID string) {
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req apitypes.HydrateTopicCanvasRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	topicID := strings.TrimSpace(req.TopicID)
	if topicID == "" && strings.HasPrefix(boardID, "topic:") {
		topicID = strings.TrimSpace(strings.TrimPrefix(boardID, "topic:"))
	}
	if topicID == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "topic_id is required", nil)
		return
	}

	existingNodes, existingEdges, err := st.GetCanvasBoard(r.Context(), boardID)
	if err != nil {
		WriteError(w, err)
		return
	}
	if len(existingNodes) > 0 {
		nodeDTOs := make([]apitypes.CanvasNodeDTO, len(existingNodes))
		for i, n := range existingNodes {
			nodeDTOs[i] = s.toCanvasNodeDTO(r, n)
		}
		edgeDTOs := make([]apitypes.CanvasEdgeDTO, len(existingEdges))
		for i, e := range existingEdges {
			edgeDTOs[i] = toCanvasEdgeDTO(e)
		}
		WriteJSON(w, http.StatusOK, apitypes.HydrateTopicCanvasResponse{
			BoardID:      boardID,
			Nodes:        nodeDTOs,
			Edges:        edgeDTOs,
			CreatedCount: 0,
		})
		return
	}

	ctx := r.Context()
	tp, err := st.GetTopic(ctx, topicID)
	if err != nil {
		WriteError(w, err)
		return
	}
	tasks, _ := st.ListTasks(ctx, store.TaskFilter{TopicID: tp.ID})
	digests, _, _ := st.ListResearchDigests(ctx, store.ResearchDigestFilter{
		TargetKind: string(domain.ResearchTargetTopic),
		TargetID:   tp.ID,
		Limit:      3,
	})

	isZH := strings.HasPrefix(strings.ToLower(strings.TrimSpace(req.Locale)), "zh")
	if strings.TrimSpace(req.Locale) == "" {
		isZH = requestLocale(r) == "zh-CN" || containsHan(tp.Name)
	}
	pick := func(zh, en string) string {
		if isZH {
			return zh
		}
		return en
	}

	// Create enclosing Topic frame large enough to hold all initial cards before tidy auto-layout shrinks it cleanly.
	frameNode, err := st.CreateCanvasNode(ctx, domain.CanvasNode{
		BoardID: boardID,
		Kind:    domain.CanvasNodeFrame,
		RefID:   tp.ID,
		Title:   tp.Name,
		BodyMD:  tp.Description,
		X:       48,
		Y:       48,
		W:       2800,
		H:       2400,
		Color:   tp.Color,
		ZIndex:  0,
		Meta: map[string]any{
			"topic_id":   tp.ID,
			"topic_slug": tp.Slug,
		},
	})
	if err != nil {
		WriteError(w, err)
		return
	}
	createdNodes := []domain.CanvasNode{frameNode}
	childIndex := 0
	nextChildPos := func() (float64, float64) {
		col := childIndex % 3
		row := childIndex / 3
		childIndex++
		return 88 + float64(col)*360, 128 + float64(row)*220
	}

	moduleNodeByID := map[string]string{}
	firstAnchorNodeID := ""
	if len(tp.Modules) > 0 {
		for i, mod := range tp.Modules {
			if i >= 6 {
				break
			}
			cx, cy := nextChildPos()
			n, cErr := st.CreateCanvasNode(ctx, domain.CanvasNode{
				BoardID: boardID,
				Kind:    domain.CanvasNodeNote,
				RefID:   mod.ID,
				Title:   mod.Name,
				BodyMD:  firstNonEmptyStr(mod.Summary, fmt.Sprintf("%s · %s", mod.Kind, mod.Status)),
				X:       cx,
				Y:       cy,
				W:       276,
				H:       156,
				Color:   "#F5EAD6",
				ZIndex:  2 + childIndex,
				Meta: map[string]any{
					"module_id":     mod.ID,
					"module_kind":   string(mod.Kind),
					"module_status": string(mod.Status),
					"topic_id":      tp.ID,
				},
			})
			if cErr == nil {
				createdNodes = append(createdNodes, n)
				moduleNodeByID[mod.ID] = n.ID
				if firstAnchorNodeID == "" {
					firstAnchorNodeID = n.ID
				}
			}
		}
	} else {
		cx, cy := nextChildPos()
		n, cErr := st.CreateCanvasNode(ctx, domain.CanvasNode{
			BoardID: boardID,
			Kind:    domain.CanvasNodeTopic,
			RefID:   tp.ID,
			Title:   tp.Name,
			BodyMD:  tp.Description,
			X:       cx,
			Y:       cy,
			W:       276,
			H:       156,
			Color:   tp.Color,
			ZIndex:  2 + childIndex,
			Meta:    map[string]any{"topic_slug": tp.Slug},
		})
		if cErr == nil {
			createdNodes = append(createdNodes, n)
			firstAnchorNodeID = n.ID
		}
	}

	taskNodeByID := map[string]string{}
	firstTaskNodeID := ""
	for i, tsk := range tasks {
		if i >= 6 {
			break
		}
		cx, cy := nextChildPos()
		n, cErr := st.CreateCanvasNode(ctx, domain.CanvasNode{
			BoardID: boardID,
			Kind:    domain.CanvasNodeTask,
			RefID:   tsk.ID,
			Title:   tsk.Title,
			BodyMD:  tsk.DescriptionMD,
			X:       cx,
			Y:       cy,
			W:       276,
			H:       164,
			ZIndex:  2 + childIndex,
			Meta: map[string]any{
				"status":        string(tsk.Status),
				"priority":      string(tsk.Priority),
				"assignee_kind": string(tsk.AssigneeKind),
				"module_id":     tsk.ModuleID,
			},
		})
		if cErr == nil {
			createdNodes = append(createdNodes, n)
			taskNodeByID[tsk.ID] = n.ID
			if firstTaskNodeID == "" {
				firstTaskNodeID = n.ID
			}
			if firstAnchorNodeID == "" {
				firstAnchorNodeID = n.ID
			}
		}
	}

	// Collect unique linked asset IDs from cover, modules, and tasks.
	assetSeen := map[string]bool{}
	assetOrder := make([]string, 0)
	addAssetCandidate := func(aid string) {
		aid = strings.TrimSpace(aid)
		if aid == "" || assetSeen[aid] || len(assetOrder) >= 8 {
			return
		}
		assetSeen[aid] = true
		assetOrder = append(assetOrder, aid)
	}
	addAssetCandidate(tp.CoverAssetID)
	for _, mod := range tp.Modules {
		for _, aid := range mod.AssetIDs {
			addAssetCandidate(aid)
		}
	}
	for _, tsk := range tasks {
		for _, aid := range tsk.AssetIDs {
			addAssetCandidate(aid)
		}
	}

	assetNodeByID := map[string]string{}
	for _, aid := range assetOrder {
		var a domain.Asset
		var found bool
		if s.index != nil {
			a, found = s.index.GetAsset(aid)
		}
		if !found {
			if fetched, aErr := st.GetAsset(ctx, aid); aErr == nil {
				a, found = fetched, true
			}
		}
		if !found {
			continue
		}
		cx, cy := nextChildPos()
		n, cErr := st.CreateCanvasNode(ctx, domain.CanvasNode{
			BoardID: boardID,
			Kind:    domain.CanvasNodeAsset,
			RefID:   a.ID,
			Title:   a.Title,
			BodyMD:  a.Summary,
			X:       cx,
			Y:       cy,
			W:       276,
			H:       184,
			ZIndex:  2 + childIndex,
		})
		if cErr == nil {
			createdNodes = append(createdNodes, n)
			assetNodeByID[a.ID] = n.ID
		}
	}

	digestNodeIDs := make([]string, 0, len(digests))
	for _, d := range digests {
		cx, cy := nextChildPos()
		body := strings.Join(d.DiffHighlights, "\n- ")
		if strings.TrimSpace(body) == "" {
			body = d.SummaryMD
		}
		n, cErr := st.CreateCanvasNode(ctx, domain.CanvasNode{
			BoardID: boardID,
			Kind:    domain.CanvasNodeDigest,
			RefID:   d.ID,
			Title:   d.Title,
			BodyMD:  body,
			X:       cx,
			Y:       cy,
			W:       276,
			H:       164,
			Color:   "#2F855A",
			ZIndex:  2 + childIndex,
			Meta: map[string]any{
				"watch_id":      d.WatchID,
				"provider_mode": d.ProviderMode,
			},
		})
		if cErr == nil {
			createdNodes = append(createdNodes, n)
			digestNodeIDs = append(digestNodeIDs, n.ID)
		}
	}

	// Tidy auto-layout to shrink the Topic frame cleanly around all hydrated cards with 108px horizontal gaps.
	if updates := store.ComputeCanvasAutoLayout(createdNodes); len(updates) > 0 {
		_, _ = st.BatchUpdateCanvasLayout(ctx, boardID, updates)
	}

	// Connect smooth semantic edges (deduped by source->target).
	edgeSeen := map[string]bool{}
	addEdge := func(src, dst, label string, style domain.CanvasEdgeStyle) {
		if src == "" || dst == "" || src == dst {
			return
		}
		key := src + "->" + dst
		if edgeSeen[key] {
			return
		}
		edgeSeen[key] = true
		_, _ = st.CreateCanvasEdge(ctx, domain.CanvasEdge{
			BoardID:      boardID,
			SourceNodeID: src,
			TargetNodeID: dst,
			Label:        label,
			Style:        style,
		})
	}

	for _, tsk := range tasks {
		tNodeID := taskNodeByID[tsk.ID]
		if tNodeID == "" {
			continue
		}
		if modNodeID := moduleNodeByID[tsk.ModuleID]; modNodeID != "" {
			addEdge(modNodeID, tNodeID, pick("模块任务", "module"), domain.CanvasEdgeSolid)
		}
		linked := 0
		for _, aid := range tsk.AssetIDs {
			if aNodeID := assetNodeByID[aid]; aNodeID != "" {
				addEdge(aNodeID, tNodeID, pick("参考素材", "reference"), domain.CanvasEdgeSolid)
				linked++
				if linked >= 2 {
					break
				}
			}
		}
	}
	targetForDigest := firstTaskNodeID
	if targetForDigest == "" {
		targetForDigest = firstAnchorNodeID
	}
	for _, dNodeID := range digestNodeIDs {
		addEdge(dNodeID, targetForDigest, pick("调研驱动", "informs"), domain.CanvasEdgeDashed)
	}

	finalNodes, finalEdges, err := st.GetCanvasBoard(ctx, boardID)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(ctx, domain.EventCanvasUpdated, map[string]any{
		"op": "hydrate_topic", "board_id": boardID, "topic_id": tp.ID, "created_count": len(createdNodes),
	})

	nodeDTOs := make([]apitypes.CanvasNodeDTO, len(finalNodes))
	for i, n := range finalNodes {
		nodeDTOs[i] = s.toCanvasNodeDTO(r, n)
	}
	edgeDTOs := make([]apitypes.CanvasEdgeDTO, len(finalEdges))
	for i, e := range finalEdges {
		edgeDTOs[i] = toCanvasEdgeDTO(e)
	}
	WriteJSON(w, http.StatusOK, apitypes.HydrateTopicCanvasResponse{
		BoardID:      boardID,
		Nodes:        nodeDTOs,
		Edges:        edgeDTOs,
		CreatedCount: len(createdNodes),
	})
}

func containsHan(s string) bool {
	for _, r := range s {
		if r >= 0x4E00 && r <= 0x9FFF {
			return true
		}
	}
	return false
}
