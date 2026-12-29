package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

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
		s.writeHydratedBoard(w, r, boardID, existingNodes, existingEdges, 0)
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
	c, err := newTopicCanvas(ctx, st, boardID, tp)
	if err != nil {
		WriteError(w, err)
		return
	}
	c.addTopicCards(ctx, tp)
	c.addTasks(ctx, tasks)
	c.addAssets(ctx, s.index, topicAssetOrder(tp, tasks))
	c.addDigests(ctx, digests)
	// Tidy auto-layout to shrink the Topic frame cleanly around all hydrated cards with 108px horizontal gaps.
	if updates := store.ComputeCanvasAutoLayout(c.nodes); len(updates) > 0 {
		_, _ = st.BatchUpdateCanvasLayout(ctx, boardID, updates)
	}

	c.connect(ctx, tasks, isZH)
	finalNodes, finalEdges, err := st.GetCanvasBoard(ctx, boardID)
	if err != nil {
		WriteError(w, err)
		return
	}
	s.publishEvent(ctx, domain.EventCanvasUpdated, map[string]any{
		"op": "hydrate_topic", "board_id": boardID, "topic_id": tp.ID, "created_count": len(c.nodes),
	})

	s.writeHydratedBoard(w, r, boardID, finalNodes, finalEdges, len(c.nodes))
}

func (s *Server) writeHydratedBoard(w http.ResponseWriter, r *http.Request, boardID string, nodes []domain.CanvasNode, edges []domain.CanvasEdge, created int) {
	nodeDTOs := make([]apitypes.CanvasNodeDTO, len(nodes))
	for i, n := range nodes {
		nodeDTOs[i] = s.toCanvasNodeDTO(r, n)
	}
	edgeDTOs := make([]apitypes.CanvasEdgeDTO, len(edges))
	for i, e := range edges {
		edgeDTOs[i] = toCanvasEdgeDTO(e)
	}
	WriteJSON(w, http.StatusOK, apitypes.HydrateTopicCanvasResponse{
		BoardID:      boardID,
		Nodes:        nodeDTOs,
		Edges:        edgeDTOs,
		CreatedCount: created,
	})
}

// Only the frame is mandatory. Children and edges are best effort, and only
// successful writes take part in layout, connection and the creation count.
type topicCanvas struct {
	st                                          *store.Store
	boardID                                     string
	nodes                                       []domain.CanvasNode
	childIndex                                  int
	moduleNodeByID, taskNodeByID, assetNodeByID map[string]string
	firstAnchorNodeID, firstTaskNodeID          string
	digestNodeIDs                               []string
}

func newTopicCanvas(ctx context.Context, st *store.Store, boardID string, tp domain.Topic) (*topicCanvas, error) {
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
		return nil, err
	}
	return &topicCanvas{
		st: st, boardID: boardID, nodes: []domain.CanvasNode{frameNode},
		moduleNodeByID: map[string]string{}, taskNodeByID: map[string]string{}, assetNodeByID: map[string]string{},
	}, nil
}

func (c *topicCanvas) addChild(ctx context.Context, child domain.CanvasNode) (domain.CanvasNode, error) {
	child.BoardID = c.boardID
	child.X = 88 + float64(c.childIndex%3)*360
	child.Y = 128 + float64(c.childIndex/3)*220
	child.W = 276
	c.childIndex++
	child.ZIndex = 2 + c.childIndex
	n, err := c.st.CreateCanvasNode(ctx, child)
	if err == nil {
		c.nodes = append(c.nodes, n)
	}
	return n, err
}

func (c *topicCanvas) addTopicCards(ctx context.Context, tp domain.Topic) {
	if len(tp.Modules) > 0 {
		for i, mod := range tp.Modules {
			if i >= 6 {
				break
			}
			n, cErr := c.addChild(ctx, domain.CanvasNode{
				Kind:   domain.CanvasNodeNote,
				RefID:  mod.ID,
				Title:  mod.Name,
				BodyMD: firstNonEmptyStr(mod.Summary, fmt.Sprintf("%s · %s", mod.Kind, mod.Status)),
				H:      156,
				Color:  "#F5EAD6",
				Meta: map[string]any{
					"module_id":     mod.ID,
					"module_kind":   string(mod.Kind),
					"module_status": string(mod.Status),
					"topic_id":      tp.ID,
				},
			})
			if cErr == nil {
				c.moduleNodeByID[mod.ID] = n.ID
				if c.firstAnchorNodeID == "" {
					c.firstAnchorNodeID = n.ID
				}
			}
		}
	} else {
		n, cErr := c.addChild(ctx, domain.CanvasNode{
			Kind:   domain.CanvasNodeTopic,
			RefID:  tp.ID,
			Title:  tp.Name,
			BodyMD: tp.Description,
			H:      156,
			Color:  tp.Color,
			Meta:   map[string]any{"topic_slug": tp.Slug},
		})
		if cErr == nil {
			c.firstAnchorNodeID = n.ID
		}
	}
}

func (c *topicCanvas) addTasks(ctx context.Context, tasks []domain.CreatorTask) {
	for i, tsk := range tasks {
		if i >= 6 {
			break
		}
		n, cErr := c.addChild(ctx, domain.CanvasNode{
			Kind:   domain.CanvasNodeTask,
			RefID:  tsk.ID,
			Title:  tsk.Title,
			BodyMD: tsk.DescriptionMD,
			H:      164,
			Meta: map[string]any{
				"status":        string(tsk.Status),
				"priority":      string(tsk.Priority),
				"assignee_kind": string(tsk.AssigneeKind),
				"module_id":     tsk.ModuleID,
			},
		})
		if cErr == nil {
			c.taskNodeByID[tsk.ID] = n.ID
			if c.firstTaskNodeID == "" {
				c.firstTaskNodeID = n.ID
			}
			if c.firstAnchorNodeID == "" {
				c.firstAnchorNodeID = n.ID
			}
		}
	}
}

func topicAssetOrder(tp domain.Topic, tasks []domain.CreatorTask) []string {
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

	return assetOrder
}

func (c *topicCanvas) addAssets(ctx context.Context, idx *index.Engine, assetOrder []string) {
	for _, aid := range assetOrder {
		var a domain.Asset
		var found bool
		if idx != nil {
			a, found = idx.GetAsset(aid)
		}
		if !found {
			if fetched, aErr := c.st.GetAsset(ctx, aid); aErr == nil {
				a, found = fetched, true
			}
		}
		if !found {
			continue
		}
		n, cErr := c.addChild(ctx, domain.CanvasNode{
			Kind:   domain.CanvasNodeAsset,
			RefID:  a.ID,
			Title:  a.Title,
			BodyMD: a.Summary,
			H:      184,
		})
		if cErr == nil {
			c.assetNodeByID[a.ID] = n.ID
		}
	}
}

func (c *topicCanvas) addDigests(ctx context.Context, digests []domain.ResearchDigest) {
	for _, d := range digests {
		body := strings.Join(d.DiffHighlights, "\n- ")
		if strings.TrimSpace(body) == "" {
			body = d.SummaryMD
		}
		n, cErr := c.addChild(ctx, domain.CanvasNode{
			Kind:   domain.CanvasNodeDigest,
			RefID:  d.ID,
			Title:  d.Title,
			BodyMD: body,
			H:      164,
			Color:  "#2F855A",
			Meta: map[string]any{
				"watch_id":      d.WatchID,
				"provider_mode": d.ProviderMode,
			},
		})
		if cErr == nil {
			c.digestNodeIDs = append(c.digestNodeIDs, n.ID)
		}
	}
}

func (c *topicCanvas) connect(ctx context.Context, tasks []domain.CreatorTask, isZH bool) {
	pick := func(zh, en string) string {
		if isZH {
			return zh
		}
		return en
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
		_, _ = c.st.CreateCanvasEdge(ctx, domain.CanvasEdge{
			BoardID:      c.boardID,
			SourceNodeID: src,
			TargetNodeID: dst,
			Label:        label,
			Style:        style,
		})
	}

	for _, tsk := range tasks {
		tNodeID := c.taskNodeByID[tsk.ID]
		if tNodeID == "" {
			continue
		}
		if modNodeID := c.moduleNodeByID[tsk.ModuleID]; modNodeID != "" {
			addEdge(modNodeID, tNodeID, pick("模块任务", "module"), domain.CanvasEdgeSolid)
		}
		linked := 0
		for _, aid := range tsk.AssetIDs {
			if aNodeID := c.assetNodeByID[aid]; aNodeID != "" {
				addEdge(aNodeID, tNodeID, pick("参考素材", "reference"), domain.CanvasEdgeSolid)
				linked++
				if linked >= 2 {
					break
				}
			}
		}
	}
	targetForDigest := c.firstTaskNodeID
	if targetForDigest == "" {
		targetForDigest = c.firstAnchorNodeID
	}
	for _, dNodeID := range c.digestNodeIDs {
		addEdge(dNodeID, targetForDigest, pick("调研驱动", "informs"), domain.CanvasEdgeDashed)
	}
}
