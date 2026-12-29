package store

import (
	"context"
	"fmt"
	"math"
	"sort"
	"strings"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
)

const (
	autoLayoutOriginX        = 48.0
	autoLayoutOriginY        = 48.0
	autoLayoutFrameGapX      = 48.0
	autoLayoutFrameGapY      = 48.0
	autoLayoutFramePadX      = 28.0
	autoLayoutFrameHeaderH   = 68.0
	autoLayoutFramePadBottom = 28.0
	autoLayoutCardGapX       = 108.0
	autoLayoutCardGapY       = 36.0
	autoLayoutLooseGapY      = 40.0
	autoLayoutLooseOffsetY   = 56.0
)

// PartitionCanvasNodes separates frame nodes from cards and maps each card to its
// smallest geometrically enclosing frame (or to loose standalone cards).
func PartitionCanvasNodes(nodes []domain.CanvasNode) ([]domain.CanvasNode, map[string][]domain.CanvasNode, []domain.CanvasNode) {
	frames := make([]domain.CanvasNode, 0)
	cards := make([]domain.CanvasNode, 0)
	for _, n := range nodes {
		if n.Kind == domain.CanvasNodeFrame {
			frames = append(frames, n)
		} else {
			cards = append(cards, n)
		}
	}
	sortCanvasNodesDeterministically(frames, 120.0)
	sortCanvasNodesDeterministically(cards, 80.0)

	byFrame := make(map[string][]domain.CanvasNode, len(frames))
	loose := make([]domain.CanvasNode, 0)
	for _, c := range cards {
		cx := c.X + normalizeCardDim(c.W, 276)/2.0
		cy := c.Y + normalizeCardDim(c.H, 156)/2.0
		bestFrameID := ""
		bestArea := math.MaxFloat64
		for _, f := range frames {
			fw := normalizeCardDim(f.W, 540)
			fh := normalizeCardDim(f.H, 380)
			if cx >= f.X && cx <= f.X+fw && cy >= f.Y && cy <= f.Y+fh {
				area := fw * fh
				if area < bestArea || (area == bestArea && (bestFrameID == "" || f.ID < bestFrameID)) {
					bestArea = area
					bestFrameID = f.ID
				}
			}
		}
		if bestFrameID != "" {
			byFrame[bestFrameID] = append(byFrame[bestFrameID], c)
		} else {
			loose = append(loose, c)
		}
	}
	return frames, byFrame, loose
}

func sortCanvasNodesDeterministically(nodes []domain.CanvasNode, rowBucket float64) {
	sort.SliceStable(nodes, func(i, j int) bool {
		ri := int(math.Floor(nodes[i].Y / rowBucket))
		rj := int(math.Floor(nodes[j].Y / rowBucket))
		if ri != rj {
			return ri < rj
		}
		if nodes[i].X != nodes[j].X {
			return nodes[i].X < nodes[j].X
		}
		if !nodes[i].CreatedAt.Equal(nodes[j].CreatedAt) {
			return nodes[i].CreatedAt.Before(nodes[j].CreatedAt)
		}
		return nodes[i].ID < nodes[j].ID
	})
}

func normalizeCardDim(v, fallback float64) float64 {
	if v <= 0 {
		return fallback
	}
	return v
}

func clampCardSize(n domain.CanvasNode) (float64, float64) {
	w := normalizeCardDim(n.W, 276)
	h := normalizeCardDim(n.H, 156)
	if w < 240 {
		w = 240
	}
	if h < 136 {
		h = 136
	}
	return math.Round(w), math.Round(h)
}

// ComputeCanvasAutoLayout builds a deterministic, non-overlapping spatial layout
// preserving frame groupings with 48px frame spacing and generous 108px horizontal
// card gaps so edge labels never clip.
func ComputeCanvasAutoLayout(nodes []domain.CanvasNode) []CanvasLayoutUpdate {
	if len(nodes) == 0 {
		return []CanvasLayoutUpdate{}
	}
	frames, byFrame, loose := PartitionCanvasNodes(nodes)

	type childPlacement struct {
		id     string
		relX   float64
		relY   float64
		w      float64
		h      float64
		zIndex int
	}
	type frameBox struct {
		node     domain.CanvasNode
		w        float64
		h        float64
		children []childPlacement
	}

	boxes := make([]frameBox, len(frames))
	for fi, f := range frames {
		children := byFrame[f.ID]
		if len(children) == 0 {
			fw := math.Max(normalizeCardDim(f.W, 540), 480)
			fh := math.Max(normalizeCardDim(f.H, 320), 280)
			boxes[fi] = frameBox{node: f, w: math.Round(fw), h: math.Round(fh)}
			continue
		}
		cols := 2
		if len(children) == 1 {
			cols = 1
		} else if len(children) >= 7 {
			cols = 3
		}
		rows := (len(children) + cols - 1) / cols
		colW := make([]float64, cols)
		rowH := make([]float64, rows)
		cardW := make([]float64, len(children))
		cardH := make([]float64, len(children))
		for i, c := range children {
			cw, ch := clampCardSize(c)
			cardW[i], cardH[i] = cw, ch
			col, row := i%cols, i/cols
			if cw > colW[col] {
				colW[col] = cw
			}
			if ch > rowH[row] {
				rowH[row] = ch
			}
		}
		colX := make([]float64, cols)
		curX := autoLayoutFramePadX
		for col := 0; col < cols; col++ {
			colX[col] = curX
			curX += colW[col]
			if col+1 < cols {
				curX += autoLayoutCardGapX
			}
		}
		rowY := make([]float64, rows)
		curY := autoLayoutFrameHeaderH
		for row := 0; row < rows; row++ {
			rowY[row] = curY
			curY += rowH[row]
			if row+1 < rows {
				curY += autoLayoutCardGapY
			}
		}
		placements := make([]childPlacement, len(children))
		for i, c := range children {
			col, row := i%cols, i/cols
			placements[i] = childPlacement{
				id:     c.ID,
				relX:   colX[col],
				relY:   rowY[row],
				w:      cardW[i],
				h:      cardH[i],
				zIndex: 2 + i,
			}
		}
		boxes[fi] = frameBox{
			node:     f,
			w:        math.Round(curX + autoLayoutFramePadX),
			h:        math.Round(curY + autoLayoutFramePadBottom),
			children: placements,
		}
	}

	updates := make([]CanvasLayoutUpdate, 0, len(nodes))
	framesBottomY := autoLayoutOriginY

	if len(boxes) > 0 {
		frameCols := len(boxes)
		if frameCols > 2 && frameCols <= 4 {
			frameCols = 2
		} else if frameCols > 4 {
			frameCols = 3
		}
		frameRows := (len(boxes) + frameCols - 1) / frameCols
		fColW := make([]float64, frameCols)
		fRowH := make([]float64, frameRows)
		for i, b := range boxes {
			col, row := i%frameCols, i/frameCols
			if b.w > fColW[col] {
				fColW[col] = b.w
			}
			if b.h > fRowH[row] {
				fRowH[row] = b.h
			}
		}
		fColX := make([]float64, frameCols)
		curX := autoLayoutOriginX
		for col := 0; col < frameCols; col++ {
			fColX[col] = curX
			curX += fColW[col] + autoLayoutFrameGapX
		}
		fRowY := make([]float64, frameRows)
		curY := autoLayoutOriginY
		for row := 0; row < frameRows; row++ {
			fRowY[row] = curY
			curY += fRowH[row]
			if row+1 < frameRows {
				curY += autoLayoutFrameGapY
			}
		}
		framesBottomY = curY

		for i, b := range boxes {
			col, row := i%frameCols, i/frameCols
			fx, fy, fw, fh := fColX[col], fRowY[row], b.w, b.h
			fz := 0
			updates = append(updates, CanvasLayoutUpdate{
				ID: b.node.ID, X: &fx, Y: &fy, W: &fw, H: &fh, ZIndex: &fz,
			})
			for _, ch := range b.children {
				cx, cy, cw, chH, cz := fx+ch.relX, fy+ch.relY, ch.w, ch.h, ch.zIndex
				updates = append(updates, CanvasLayoutUpdate{
					ID: ch.id, X: &cx, Y: &cy, W: &cw, H: &chH, ZIndex: &cz,
				})
			}
		}
	}

	// Arrange standalone cards in a clean 3-column grid below frames with 108px horizontal gap.
	if len(loose) > 0 {
		startY := autoLayoutOriginY
		if len(boxes) > 0 {
			startY = framesBottomY + autoLayoutLooseOffsetY
		}
		cols := 3
		if len(loose) < cols {
			cols = len(loose)
		}
		rows := (len(loose) + cols - 1) / cols
		colW := make([]float64, cols)
		rowH := make([]float64, rows)
		cardW := make([]float64, len(loose))
		cardH := make([]float64, len(loose))
		for i, c := range loose {
			cw, ch := clampCardSize(c)
			cardW[i], cardH[i] = cw, ch
			col, row := i%cols, i/cols
			if cw > colW[col] {
				colW[col] = cw
			}
			if ch > rowH[row] {
				rowH[row] = ch
			}
		}
		colX := make([]float64, cols)
		curX := autoLayoutOriginX
		for col := 0; col < cols; col++ {
			colX[col] = curX
			curX += colW[col] + autoLayoutCardGapX
		}
		rowY := make([]float64, rows)
		curY := startY
		for row := 0; row < rows; row++ {
			rowY[row] = curY
			curY += rowH[row] + autoLayoutLooseGapY
		}
		for i, c := range loose {
			col, row := i%cols, i/cols
			cx, cy, cw, ch := colX[col], rowY[row], cardW[i], cardH[i]
			cz := 2 + i
			updates = append(updates, CanvasLayoutUpdate{
				ID: c.ID, X: &cx, Y: &cy, W: &cw, H: &ch, ZIndex: &cz,
			})
		}
	}

	return updates
}

// BuildCanvasBoardMarkdown converts a spatial canvas board into clean structured Markdown.
func (s *Store) BuildCanvasBoardMarkdown(ctx context.Context, boardID string) (string, string, []domain.CanvasNode, []domain.CanvasEdge, error) {
	bid := strings.TrimSpace(boardID)
	if bid == "" {
		bid = "default"
	}
	nodes, edges, err := s.GetCanvasBoard(ctx, bid)
	if err != nil {
		return "", "", nil, nil, err
	}

	title := s.resolveCanvasBoardTitle(ctx, bid, nodes)
	frames, byFrame, loose := PartitionCanvasNodes(nodes)

	// One language, the one the board is written in.
	han := containsCJK(title)
	for _, n := range nodes {
		han = han || containsCJK(n.Title) || containsCJK(n.BodyMD)
	}
	pick := func(zh, en string) string {
		if han {
			return zh
		}
		return en
	}

	var b strings.Builder
	b.WriteString("# " + title + "\n")

	for frameIndex, f := range frames {
		fTitle := strings.TrimSpace(f.Title)
		if fTitle == "" {
			fTitle = f.ID
		}
		if !(len(frames) == 1 && frameIndex == 0 && strings.EqualFold(strings.TrimSpace(fTitle), strings.TrimSpace(title))) {
			writeCanvasPart(&b, "\n## "+fTitle+"\n\n")
		}
		children := byFrame[f.ID]
		if len(children) == 0 {
			b.WriteString(pick("_这个分组还是空的_\n", "_Nothing in this group yet_\n"))
			continue
		}
		for _, c := range children {
			writeCanvasPart(&b, s.formatCanvasNodeMarkdown(ctx, c))
		}
	}

	var others strings.Builder
	for _, c := range loose {
		writeCanvasPart(&others, s.formatCanvasNodeMarkdown(ctx, c))
	}
	if others.Len() > 0 {
		writeCanvasPart(&b, pick("\n## 其他卡片\n\n", "\n## Other cards\n\n"))
		writeCanvasPart(&b, others.String())
	}

	if len(edges) > 0 {
		nodeTitles := make(map[string]string, len(nodes))
		for _, n := range nodes {
			t := strings.TrimSpace(n.Title)
			if t == "" {
				t = singleLineExcerpt(n.BodyMD, 24)
			}
			if t == "" {
				t = pick("便签", "Note")
			}
			nodeTitles[n.ID] = t
		}
		writeCanvasPart(&b, pick("\n## 它们之间的关系\n\n", "\n## How they relate\n\n"))
		for _, e := range edges {
			src := nodeTitles[e.SourceNodeID]
			if src == "" {
				src = e.SourceNodeID
			}
			dst := nodeTitles[e.TargetNodeID]
			if dst == "" {
				dst = e.TargetNodeID
			}
			lbl := strings.TrimSpace(e.Label)
			if lbl != "" {
				fmt.Fprintf(&b, "- %s -> %s (%s)\n", src, dst, lbl)
			} else {
				fmt.Fprintf(&b, "- %s -> %s\n", src, dst)
			}
		}
	}

	return title, strings.TrimSpace(b.String()) + "\n", nodes, edges, nil
}

// writeCanvasPart adds a card to the text. A note keeps a blank line around itself, and one is enough.
func writeCanvasPart(b *strings.Builder, part string) {
	for strings.HasPrefix(part, "\n") && strings.HasSuffix(b.String(), "\n\n") {
		part = part[1:]
	}
	b.WriteString(part)
}

func (s *Store) resolveCanvasBoardTitle(ctx context.Context, boardID string, nodes []domain.CanvasNode) string {
	if strings.HasPrefix(boardID, "topic:") {
		tid := strings.TrimSpace(strings.TrimPrefix(boardID, "topic:"))
		if tid != "" && s != nil {
			if tp, err := s.GetTopic(ctx, tid); err == nil && strings.TrimSpace(tp.Name) != "" {
				return strings.TrimSpace(tp.Name)
			}
		}
	}
	if boardID == "default" {
		for _, n := range nodes {
			if containsCJK(n.Title) {
				return "主空间画布"
			}
		}
		return "Spatial Canvas"
	}
	return boardID
}

func (s *Store) formatCanvasNodeMarkdown(ctx context.Context, n domain.CanvasNode) string {
	title := strings.TrimSpace(n.Title)
	body := cleanCanvasBody(n.BodyMD)

	switch n.Kind {
	case domain.CanvasNodeTask:
		done := false
		if n.RefID != "" && s != nil {
			if tsk, err := s.GetTask(ctx, n.RefID); err == nil {
				done = tsk.Status == domain.TaskDone
				if title == "" {
					title = strings.TrimSpace(tsk.Title)
				}
				if body == "" {
					body = cleanCanvasBody(tsk.DescriptionMD)
				}
			}
		}
		if !done {
			if st, ok := n.Meta["status"].(string); ok && strings.EqualFold(strings.TrimSpace(st), "done") {
				done = true
			}
		}
		if title == "" {
			title = n.ID
		}
		check := "[ ]"
		if done {
			check = "[x]"
		}
		if body == "" {
			return fmt.Sprintf("- %s %s\n", check, title)
		}
		return fmt.Sprintf("- %s %s — %s\n", check, title, singleLineExcerpt(body, 280))

	case domain.CanvasNodeAsset:
		if title == "" && n.RefID != "" && s != nil {
			if a, err := s.GetAsset(ctx, n.RefID); err == nil {
				title = strings.TrimSpace(a.Title)
			}
		}
		if title == "" {
			title = n.ID
		}
		if strings.TrimSpace(n.RefID) != "" {
			ref := domain.FormatAssetRef(title, strings.TrimSpace(n.RefID))
			if body != "" {
				return fmt.Sprintf("- %s — %s\n", ref, singleLineExcerpt(body, 220))
			}
			return fmt.Sprintf("- %s\n", ref)
		}
		if body != "" {
			return fmt.Sprintf("- %s — %s\n", title, singleLineExcerpt(body, 220))
		}
		return fmt.Sprintf("- %s\n", title)

	case domain.CanvasNodeDigest:
		if title == "" {
			title = "Research Digest"
		}
		var sb strings.Builder
		fmt.Fprintf(&sb, "> **%s**\n", title)
		if body != "" {
			lines := strings.Split(body, "\n")
			written := 0
			for _, ln := range lines {
				ln = strings.TrimSpace(ln)
				if ln == "" {
					continue
				}
				fmt.Fprintf(&sb, "> %s\n", truncateRunes(ln, 240))
				written++
				if written >= 6 {
					break
				}
			}
		}
		sb.WriteString("\n")
		return sb.String()

	case domain.CanvasNodeNote:
		// A note is text, and text goes into a document as it was written: its paragraphs, lists and tables, and all of it.
		switch {
		case title == "" && body == "":
			return ""
		case body == "":
			return fmt.Sprintf("- **%s**\n", title)
		case title == "":
			return "\n" + body + "\n\n"
		default:
			return fmt.Sprintf("\n**%s**\n\n%s\n\n", title, body)
		}

	default: // topic, prototype
		if title == "" {
			title = n.ID
		}
		if body == "" {
			return fmt.Sprintf("- **%s**\n", title)
		}
		return fmt.Sprintf("- **%s**: %s\n", title, singleLineExcerpt(body, 320))
	}
}

func cleanCanvasBody(raw string) string {
	s := strings.ReplaceAll(raw, "\r\n", "\n")
	return strings.TrimSpace(s)
}

func singleLineExcerpt(raw string, maxRunes int) string {
	parts := strings.Fields(strings.ReplaceAll(raw, "\n", " "))
	return truncateRunes(strings.Join(parts, " "), maxRunes)
}

func truncateRunes(s string, maxRunes int) string {
	runes := []rune(s)
	if len(runes) <= maxRunes {
		return s
	}
	return string(runes[:maxRunes]) + "…"
}

func containsCJK(s string) bool {
	for _, r := range s {
		if unicode.Is(unicode.Han, r) {
			return true
		}
	}
	return false
}
