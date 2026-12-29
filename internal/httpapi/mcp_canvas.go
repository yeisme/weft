package httpapi

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
)

type mcpCanvasArgs struct {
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

func makeCanvasManageHandler(st *store.Store, idx *index.Engine, hub kernel.EventHub) mcpserver.ActionHandler {
	return func(ctx context.Context, rawArgs json.RawMessage) (any, error) {
		var a mcpCanvasArgs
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
			return a.createNode(ctx, st, hub, boardID)
		case "update_node":
			return a.updateNode(ctx, st, hub)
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
			return layoutMCPBoard(ctx, st, hub, boardID)
		case "export_markdown":
			title, md, nodes, _, err := st.BuildCanvasBoardMarkdown(ctx, boardID)
			if err != nil {
				return nil, err
			}
			return map[string]any{"board_id": boardID, "title": title, "markdown": md, "node_count": len(nodes)}, nil
		case "export_project":
			return a.exportProject(ctx, st, hub, boardID, idx)
		default:
			return nil, domain.NewError(domain.ErrInvalidArgument, "unsupported canvas_manage action")
		}
	}
}

func (a *mcpCanvasArgs) createNode(ctx context.Context, st *store.Store, hub kernel.EventHub, boardID string) (any, error) {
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
}

func (a *mcpCanvasArgs) updateNode(ctx context.Context, st *store.Store, hub kernel.EventHub) (any, error) {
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
}

func layoutMCPBoard(ctx context.Context, st *store.Store, hub kernel.EventHub, boardID string) (any, error) {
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
}

func (a *mcpCanvasArgs) exportProject(ctx context.Context, st *store.Store, hub kernel.EventHub, boardID string, idx *index.Engine) (any, error) {
	boardTitle, md, nodes, _, err := st.BuildCanvasBoardMarkdown(ctx, boardID)
	if err != nil {
		return nil, err
	}
	projTitle := boardTitle
	if a.Title != nil && strings.TrimSpace(*a.Title) != "" {
		projTitle = strings.TrimSpace(*a.Title)
	}
	assetIDs := canvasAssetIDs(nodes)
	p, err := st.CreateProject(ctx, domain.CreatorProject{
		Title: projTitle, Stage: domain.ProjectBuilding, MarkdownDoc: md,
	}, assetIDs)
	if err != nil {
		return nil, err
	}
	if idx != nil {
		idx.SyncProjects(ctx, st)
	}
	emitMCPEvent(ctx, hub, domain.EventCreatorProject, map[string]string{"op": "created", "id": p.ID, "stage": string(p.Stage)})
	return map[string]any{"project": p, "node_count": len(nodes)}, nil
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

func canvasAssetIDs(nodes []domain.CanvasNode) []string {
	var assetIDs []string
	seen := map[string]bool{}
	for _, n := range nodes {
		if n.Kind == domain.CanvasNodeAsset && n.RefID != "" && !seen[n.RefID] {
			seen[n.RefID] = true
			assetIDs = append(assetIDs, n.RefID)
		}
	}
	return assetIDs
}
