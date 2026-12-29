package store

import (
	"context"
	"fmt"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

const (
	canvasScreenGapX    = 108.0 // room for the name of a step between two screens
	canvasScreenGapY    = 80.0
	canvasScreenCaption = 28.0
)

// canvasScreenSize gives a screen the place it needs on a board: its own proportions, and a line for its name below.
func canvasScreenSize(device domain.DeviceType) (w, h float64) {
	switch device {
	case domain.DeviceMobile:
		return 176, 381 + canvasScreenCaption
	case domain.DeviceTablet:
		return 240, 322 + canvasScreenCaption
	default:
		return 336, 210 + canvasScreenCaption
	}
}

// PlacePrototypeOnCanvas puts the screens of a prototype on its board, in a row below everything that lies there
// already, and joins them the way one leads to the other. Screens that are on the board stay where they are.
func (s *Store) PlacePrototypeOnCanvas(ctx context.Context, p domain.Prototype) (boardID string, created int, err error) {
	boardID = strings.TrimSpace(p.CanvasBoardID)
	if boardID == "" {
		boardID = "default"
	}
	nodes, edges, err := s.GetCanvasBoard(ctx, boardID)
	if err != nil {
		return boardID, 0, err
	}
	nodeOf := map[string]string{}
	y := 120.0
	for _, n := range nodes {
		if screenID, ok := strings.CutPrefix(n.RefID, p.ID+":"); ok && n.Kind == domain.CanvasNodePrototype {
			nodeOf[screenID] = n.ID
		}
		if below := n.Y + normalizeCardDim(n.H, 156) + canvasScreenGapY; below > y {
			y = below
		}
	}

	x := 80.0
	for _, sc := range p.Screens {
		if nodeOf[sc.ID] != "" {
			continue
		}
		w, h := canvasScreenSize(sc.DeviceType)
		node, cErr := s.CreateCanvasNode(ctx, domain.CanvasNode{
			BoardID: boardID,
			Kind:    domain.CanvasNodePrototype,
			RefID:   p.ID + ":" + sc.ID,
			Title:   sc.Title,
			BodyMD:  fmt.Sprintf("`%s` · `%s`", p.ArtifactKind, sc.DeviceType),
			X:       x, Y: y, W: w, H: h,
			Meta: map[string]any{"prototype_id": p.ID, "screen_id": sc.ID, "device_type": string(sc.DeviceType), "slug": sc.Slug},
		})
		if cErr != nil {
			return boardID, created, cErr
		}
		nodeOf[sc.ID] = node.ID
		created++
		x += w + canvasScreenGapX
	}

	joined := map[[2]string]bool{}
	for _, e := range edges {
		joined[[2]string{e.SourceNodeID, e.TargetNodeID}] = true
	}
	for _, step := range p.Flow {
		from, to := nodeOf[step.FromScreenID], nodeOf[step.ToScreenID]
		if from == "" || to == "" || from == to || joined[[2]string{from, to}] {
			continue
		}
		joined[[2]string{from, to}] = true
		if _, eErr := s.CreateCanvasEdge(ctx, domain.CanvasEdge{
			BoardID: boardID, SourceNodeID: from, TargetNodeID: to, Label: step.Label, Style: domain.CanvasEdgeFlow,
		}); eErr != nil {
			return boardID, created, eErr
		}
	}
	return boardID, created, nil
}
