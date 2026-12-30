package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

const (
	canvasNodeCols = `id,board_id,kind,ref_id,title,body_md,x,y,w,h,color,collapsed,z_index,meta_json,created_at,updated_at`
	canvasEdgeCols = `id,board_id,source_node_id,target_node_id,label,style,color,created_at`
)

// CanvasNodePatch defines optional updates for UpdateCanvasNode.
type CanvasNodePatch struct {
	Kind      *domain.CanvasNodeKind
	RefID     *string
	Title     *string
	BodyMD    *string
	X         *float64
	Y         *float64
	W         *float64
	H         *float64
	Color     *string
	Collapsed *bool
	ZIndex    *int
	Meta      map[string]any
}

// CanvasLayoutUpdate specifies one node's spatial geometry update in a batch transaction.
type CanvasLayoutUpdate struct {
	ID        string
	X         *float64
	Y         *float64
	W         *float64
	H         *float64
	ZIndex    *int
	Collapsed *bool
}

func scanCanvasNode(sc rowScanner) (domain.CanvasNode, error) {
	var n domain.CanvasNode
	var kind, metaRaw, cr, up string
	var collapsed int
	if err := sc.Scan(
		&n.ID, &n.BoardID, &kind, &n.RefID, &n.Title, &n.BodyMD,
		&n.X, &n.Y, &n.W, &n.H, &n.Color, &collapsed, &n.ZIndex, &metaRaw, &cr, &up,
	); err != nil {
		return domain.CanvasNode{}, err
	}
	n.Kind = domain.CanvasNodeKind(kind)
	n.Collapsed = collapsed != 0
	if strings.TrimSpace(metaRaw) != "" {
		_ = json.Unmarshal([]byte(metaRaw), &n.Meta)
	}
	if n.Meta == nil {
		n.Meta = map[string]any{}
	}
	n.CreatedAt = parseTime(cr)
	n.UpdatedAt = parseTime(up)
	return n, nil
}

func scanCanvasEdge(sc rowScanner) (domain.CanvasEdge, error) {
	var e domain.CanvasEdge
	var style, cr string
	if err := sc.Scan(&e.ID, &e.BoardID, &e.SourceNodeID, &e.TargetNodeID, &e.Label, &style, &e.Color, &cr); err != nil {
		return domain.CanvasEdge{}, err
	}
	e.Style = domain.CanvasEdgeStyle(style)
	e.CreatedAt = parseTime(cr)
	return e, nil
}

// ListCanvasBoards returns all spatial canvas boards (always ensuring "default" is present).
func (s *Store) ListCanvasBoards(ctx context.Context) ([]domain.CanvasBoardSummary, error) {
	rows, err := s.db.QueryContext(ctx, `
SELECT board_id, COUNT(*), MAX(updated_at)
FROM canvas_nodes
GROUP BY board_id
ORDER BY CASE WHEN board_id = 'default' THEN 0 ELSE 1 END, board_id ASC`)
	if err != nil {
		return nil, err
	}
	out := []domain.CanvasBoardSummary{}
	hasDefault := false
	for rows.Next() {
		var b, maxUp string
		var cnt int
		if err := rows.Scan(&b, &cnt, &maxUp); err != nil {
			_ = rows.Close()
			return nil, err
		}
		if b == "default" {
			hasDefault = true
		}
		out = append(out, domain.CanvasBoardSummary{
			BoardID:   b,
			NodeCount: cnt,
			UpdatedAt: parseTime(maxUp),
		})
	}
	rErr := rows.Err()
	_ = rows.Close()
	if rErr != nil {
		return nil, rErr
	}

	edgeCounts := map[string]int{}
	eRows, eErr := s.db.QueryContext(ctx, `SELECT board_id, COUNT(*) FROM canvas_edges GROUP BY board_id`)
	if eErr == nil {
		for eRows.Next() {
			var b string
			var c int
			if eRows.Scan(&b, &c) == nil {
				edgeCounts[b] = c
			}
		}
		_ = eRows.Close()
	}

	for i := range out {
		out[i].EdgeCount = edgeCounts[out[i].BoardID]
	}
	if !hasDefault {
		out = append([]domain.CanvasBoardSummary{{
			BoardID:   "default",
			NodeCount: 0,
			EdgeCount: edgeCounts["default"],
			UpdatedAt: time.Now().UTC(),
		}}, out...)
	}
	return out, nil
}

// GetCanvasBoard returns all nodes (ordered by z_index ASC, created_at ASC) and edges for a board.
func (s *Store) GetCanvasBoard(ctx context.Context, boardID string) ([]domain.CanvasNode, []domain.CanvasEdge, error) {
	bid := strings.TrimSpace(boardID)
	if bid == "" {
		bid = "default"
	}
	nRows, err := s.approvalReader().QueryContext(ctx, `SELECT `+canvasNodeCols+` FROM canvas_nodes WHERE board_id=? ORDER BY z_index ASC, created_at ASC, id ASC`, bid)
	if err != nil {
		return nil, nil, err
	}
	nodes := []domain.CanvasNode{}
	for nRows.Next() {
		n, err := scanCanvasNode(nRows)
		if err != nil {
			_ = nRows.Close()
			return nil, nil, err
		}
		nodes = append(nodes, n)
	}
	nErr := nRows.Err()
	_ = nRows.Close()
	if nErr != nil {
		return nil, nil, nErr
	}

	eRows, err := s.approvalReader().QueryContext(ctx, `SELECT `+canvasEdgeCols+` FROM canvas_edges WHERE board_id=? ORDER BY created_at ASC, id ASC`, bid)
	if err != nil {
		return nil, nil, err
	}
	defer eRows.Close()
	edges := []domain.CanvasEdge{}
	for eRows.Next() {
		e, err := scanCanvasEdge(eRows)
		if err != nil {
			return nil, nil, err
		}
		edges = append(edges, e)
	}
	return nodes, edges, eRows.Err()
}

func (s *Store) GetCanvasNode(ctx context.Context, id string) (domain.CanvasNode, error) {
	return getCanvasNode(ctx, s.approvalReader(), id)
}
func getCanvasNode(ctx context.Context, q dbExecQuerier, id string) (domain.CanvasNode, error) {
	n, err := scanCanvasNode(q.QueryRowContext(ctx, `SELECT `+canvasNodeCols+` FROM canvas_nodes WHERE id=?`, strings.TrimSpace(id)))
	if errors.Is(err, sql.ErrNoRows) {
		return domain.CanvasNode{}, domain.NewError(domain.ErrNotFound, "canvas node not found")
	}
	return n, err
}

func (s *Store) CreateCanvasNode(ctx context.Context, n domain.CanvasNode) (domain.CanvasNode, error) {
	if err := s.requireWritable(); err != nil {
		return domain.CanvasNode{}, err
	}
	if strings.TrimSpace(n.BoardID) == "" {
		n.BoardID = "default"
	}
	if n.Kind == "" {
		n.Kind = domain.CanvasNodeNote
	}
	if !n.Kind.Valid() {
		return domain.CanvasNode{}, domain.NewError(domain.ErrInvalidArgument, "invalid canvas node kind")
	}
	if n.W <= 0 {
		if n.Kind == domain.CanvasNodeFrame {
			n.W = 540
		} else {
			n.W = 260
		}
	}
	if n.H <= 0 {
		if n.Kind == domain.CanvasNodeFrame {
			n.H = 380
		} else {
			n.H = 150
		}
	}
	if n.ZIndex == 0 {
		if n.Kind == domain.CanvasNodeFrame {
			n.ZIndex = 0
		} else {
			n.ZIndex = 1
		}
	}
	if n.Meta == nil {
		n.Meta = map[string]any{}
	}
	now := time.Now().UTC()
	if strings.TrimSpace(n.ID) == "" {
		n.ID = NewCanvasNodeID()
	}
	if n.CreatedAt.IsZero() {
		n.CreatedAt = now
	}
	n.UpdatedAt = now

	metaBytes, err := json.Marshal(n.Meta)
	if err != nil {
		return domain.CanvasNode{}, domain.WrapError(domain.ErrInvalidArgument, "invalid canvas node meta", err)
	}
	colInt := 0
	if n.Collapsed {
		colInt = 1
	}
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
INSERT INTO canvas_nodes(
  id,board_id,kind,ref_id,title,body_md,x,y,w,h,color,collapsed,z_index,meta_json,created_at,updated_at
) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			n.ID, n.BoardID, string(n.Kind), strings.TrimSpace(n.RefID), n.Title, n.BodyMD,
			n.X, n.Y, n.W, n.H, strings.TrimSpace(n.Color), colInt, n.ZIndex, string(metaBytes),
			formatTime(n.CreatedAt), formatTime(n.UpdatedAt),
		)
		return err
	})
	return n, err
}

func (s *Store) UpdateCanvasNode(ctx context.Context, id string, patch CanvasNodePatch) (domain.CanvasNode, error) {
	var cur domain.CanvasNode
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var err error
		cur, err = getCanvasNode(ctx, conn, id)
		if err != nil {
			return err
		}
		if patch.Kind != nil {
			if !patch.Kind.Valid() {
				return domain.NewError(domain.ErrInvalidArgument, "invalid canvas node kind")
			}
			cur.Kind = *patch.Kind
		}
		if patch.RefID != nil {
			cur.RefID = strings.TrimSpace(*patch.RefID)
		}
		if patch.Title != nil {
			cur.Title = *patch.Title
		}
		if patch.BodyMD != nil {
			cur.BodyMD = *patch.BodyMD
		}
		if patch.X != nil {
			cur.X = *patch.X
		}
		if patch.Y != nil {
			cur.Y = *patch.Y
		}
		if patch.W != nil && *patch.W > 0 {
			cur.W = *patch.W
		}
		if patch.H != nil && *patch.H > 0 {
			cur.H = *patch.H
		}
		if patch.Color != nil {
			cur.Color = strings.TrimSpace(*patch.Color)
		}
		if patch.Collapsed != nil {
			cur.Collapsed = *patch.Collapsed
		}
		if patch.ZIndex != nil {
			cur.ZIndex = *patch.ZIndex
		}
		if patch.Meta != nil {
			cur.Meta = patch.Meta
		}
		if cur.Meta == nil {
			cur.Meta = map[string]any{}
		}
		cur.UpdatedAt = time.Now().UTC()
		metaBytes, err := json.Marshal(cur.Meta)
		if err != nil {
			return domain.WrapError(domain.ErrInvalidArgument, "invalid canvas node meta", err)
		}
		colInt := 0
		if cur.Collapsed {
			colInt = 1
		}
		return execOne(ctx, conn, `
UPDATE canvas_nodes
SET kind=?, ref_id=?, title=?, body_md=?, x=?, y=?, w=?, h=?, color=?, collapsed=?, z_index=?, meta_json=?, updated_at=?
WHERE id=?`,
			string(cur.Kind), cur.RefID, cur.Title, cur.BodyMD, cur.X, cur.Y, cur.W, cur.H,
			cur.Color, colInt, cur.ZIndex, string(metaBytes), formatTime(cur.UpdatedAt), cur.ID,
		)
	})
	return cur, err
}

func (s *Store) BatchUpdateCanvasLayout(ctx context.Context, boardID string, items []CanvasLayoutUpdate) ([]domain.CanvasNode, error) {
	if err := s.requireWritable(); err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return []domain.CanvasNode{}, nil
	}
	now := formatTime(time.Now().UTC())
	updatedIDs := make([]string, 0, len(items))
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		for _, it := range items {
			id := strings.TrimSpace(it.ID)
			if id == "" {
				continue
			}
			cur, err := scanCanvasNode(conn.QueryRowContext(ctx, `SELECT `+canvasNodeCols+` FROM canvas_nodes WHERE id=?`, id))
			if errors.Is(err, sql.ErrNoRows) {
				continue
			}
			if err != nil {
				return err
			}
			if strings.TrimSpace(boardID) != "" && cur.BoardID != strings.TrimSpace(boardID) {
				continue
			}
			if it.X != nil {
				cur.X = *it.X
			}
			if it.Y != nil {
				cur.Y = *it.Y
			}
			if it.W != nil && *it.W > 0 {
				cur.W = *it.W
			}
			if it.H != nil && *it.H > 0 {
				cur.H = *it.H
			}
			if it.ZIndex != nil {
				cur.ZIndex = *it.ZIndex
			}
			if it.Collapsed != nil {
				cur.Collapsed = *it.Collapsed
			}
			colInt := 0
			if cur.Collapsed {
				colInt = 1
			}
			if _, err := conn.ExecContext(ctx,
				`UPDATE canvas_nodes SET x=?, y=?, w=?, h=?, z_index=?, collapsed=?, updated_at=? WHERE id=?`,
				cur.X, cur.Y, cur.W, cur.H, cur.ZIndex, colInt, now, cur.ID,
			); err != nil {
				return err
			}
			updatedIDs = append(updatedIDs, cur.ID)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	out := make([]domain.CanvasNode, 0, len(updatedIDs))
	for _, id := range updatedIDs {
		if n, gErr := s.GetCanvasNode(ctx, id); gErr == nil {
			out = append(out, n)
		}
	}
	return out, nil
}

func (s *Store) DeleteCanvasNode(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM canvas_nodes WHERE id=?`, strings.TrimSpace(id))
		if err != nil {
			return err
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			return domain.NewError(domain.ErrNotFound, "canvas node not found")
		}
		return nil
	})
}

func (s *Store) CreateCanvasEdge(ctx context.Context, e domain.CanvasEdge) (domain.CanvasEdge, error) {
	if err := s.requireWritable(); err != nil {
		return domain.CanvasEdge{}, err
	}
	e.SourceNodeID = strings.TrimSpace(e.SourceNodeID)
	e.TargetNodeID = strings.TrimSpace(e.TargetNodeID)
	if e.SourceNodeID == "" || e.TargetNodeID == "" {
		return domain.CanvasEdge{}, domain.NewError(domain.ErrInvalidArgument, "source_node_id and target_node_id are required")
	}
	if e.SourceNodeID == e.TargetNodeID {
		return domain.CanvasEdge{}, domain.NewError(domain.ErrInvalidArgument, "cannot connect a canvas node to itself")
	}
	if e.Style == "" {
		e.Style = domain.CanvasEdgeSolid
	}
	if !e.Style.Valid() {
		return domain.CanvasEdge{}, domain.NewError(domain.ErrInvalidArgument, "edge style must be solid or dashed")
	}
	srcNode, err := s.GetCanvasNode(ctx, e.SourceNodeID)
	if err != nil {
		return domain.CanvasEdge{}, domain.NewError(domain.ErrNotFound, "source canvas node not found")
	}
	if _, err := s.GetCanvasNode(ctx, e.TargetNodeID); err != nil {
		return domain.CanvasEdge{}, domain.NewError(domain.ErrNotFound, "target canvas node not found")
	}
	if strings.TrimSpace(e.BoardID) == "" {
		e.BoardID = srcNode.BoardID
	}
	if strings.TrimSpace(e.ID) == "" {
		e.ID = NewCanvasEdgeID()
	}
	if e.CreatedAt.IsZero() {
		e.CreatedAt = time.Now().UTC()
	}
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
INSERT INTO canvas_edges(id,board_id,source_node_id,target_node_id,label,style,color,created_at)
VALUES(?,?,?,?,?,?,?,?)`,
			e.ID, e.BoardID, e.SourceNodeID, e.TargetNodeID, strings.TrimSpace(e.Label),
			string(e.Style), strings.TrimSpace(e.Color), formatTime(e.CreatedAt),
		)
		return err
	})
	return e, err
}

func (s *Store) DeleteCanvasEdge(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM canvas_edges WHERE id=?`, strings.TrimSpace(id))
		if err != nil {
			return err
		}
		if aff, _ := res.RowsAffected(); aff == 0 {
			return domain.NewError(domain.ErrNotFound, "canvas edge not found")
		}
		return nil
	})
}
