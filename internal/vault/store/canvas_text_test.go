package store_test

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

func TestPlacePrototypeOnCanvas(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	defer st.Close()

	if _, err := st.CreateCanvasNode(ctx, domain.CanvasNode{Kind: domain.CanvasNodeNote, Title: "There first", X: 60, Y: 300, W: 260, H: 200}); err != nil {
		t.Fatalf("CreateCanvasNode: %v", err)
	}
	p := domain.Prototype{
		ID: "prt_1", ArtifactKind: "prototype",
		Screens: []domain.PrototypeScreen{
			{ID: "home", Title: "Home", DeviceType: domain.DeviceDesktop},
			{ID: "work", Title: "Work", DeviceType: domain.DeviceMobile},
		},
		Flow: []domain.PrototypeFlowEdge{{FromScreenID: "home", ToScreenID: "work", Label: "opens"}},
	}
	board, created, err := st.PlacePrototypeOnCanvas(ctx, p)
	if err != nil || board != "default" || created != 2 {
		t.Fatalf("placed %d on %q, err=%v", created, board, err)
	}
	nodes, edges, _ := st.GetCanvasBoard(ctx, "default")
	var home, work domain.CanvasNode
	for _, n := range nodes {
		switch n.RefID {
		case "prt_1:home":
			home = n
		case "prt_1:work":
			work = n
		}
	}
	if home.Y < 500 || work.Y != home.Y {
		t.Fatalf("screens have to lie in a row below the note, got home %v work %v", home.Y, work.Y)
	}
	if work.X < home.X+home.W+100 {
		t.Fatalf("screens overlap or leave no room for the line: home %v+%v, work %v", home.X, home.W, work.X)
	}
	if home.W <= home.H || work.H <= work.W {
		t.Fatalf("each screen keeps its own proportions, got home %vx%v work %vx%v", home.W, home.H, work.W, work.H)
	}
	if len(edges) != 1 || edges[0].SourceNodeID != home.ID || edges[0].TargetNodeID != work.ID || edges[0].Label != "opens" {
		t.Fatalf("unexpected lines: %+v", edges)
	}

	// Asked again, with one more screen: only that one is new, and it is joined to what is there.
	p.Screens = append(p.Screens, domain.PrototypeScreen{ID: "about", Title: "About", DeviceType: domain.DeviceDesktop})
	p.Flow = append(p.Flow, domain.PrototypeFlowEdge{FromScreenID: "home", ToScreenID: "about"})
	if _, created, err = st.PlacePrototypeOnCanvas(ctx, p); err != nil || created != 1 {
		t.Fatalf("second time placed %d, err=%v", created, err)
	}
	if nodes, edges, _ = st.GetCanvasBoard(ctx, "default"); len(nodes) != 4 || len(edges) != 2 {
		t.Fatalf("expected 4 cards and 2 lines, got %d and %d", len(nodes), len(edges))
	}
}

func TestCanvasMarkdownKeepsWholeNotesInOneLanguage(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	defer st.Close()

	long := "第一段。\n\n- 一\n- 二\n\n" + strings.Repeat("很长的一段话。", 120)
	add := func(n domain.CanvasNode) domain.CanvasNode {
		t.Helper()
		created, cErr := st.CreateCanvasNode(ctx, n)
		if cErr != nil {
			t.Fatalf("CreateCanvasNode: %v", cErr)
		}
		return created
	}
	add(domain.CanvasNode{BoardID: "b", Kind: domain.CanvasNodeFrame, Title: "想法", X: 0, Y: 0, W: 700, H: 500})
	note := add(domain.CanvasNode{BoardID: "b", Kind: domain.CanvasNodeNote, Title: "备忘", BodyMD: long, X: 20, Y: 80})
	bare := add(domain.CanvasNode{BoardID: "b", Kind: domain.CanvasNodeNote, BodyMD: "没有标题的便签", X: 320, Y: 80})
	add(domain.CanvasNode{BoardID: "b", Kind: domain.CanvasNodeNote, X: 1200, Y: 900})
	if _, err := st.CreateCanvasEdge(ctx, domain.CanvasEdge{BoardID: "b", SourceNodeID: note.ID, TargetNodeID: bare.ID}); err != nil {
		t.Fatalf("CreateCanvasEdge: %v", err)
	}
	_, md, _, _, err := st.BuildCanvasBoardMarkdown(ctx, "b")
	if err != nil {
		t.Fatalf("BuildCanvasBoardMarkdown: %v", err)
	}
	for _, want := range []string{"## 想法\n\n**备忘**\n\n" + long + "\n\n没有标题的便签\n", "## 它们之间的关系\n\n- 备忘 -> 没有标题的便签\n"} {
		if !strings.Contains(md, want) {
			t.Fatalf("missing %q in\n%s", want, md)
		}
	}
	for _, unwanted := range []string{" / Relations", "Canvas Cards", note.ID, bare.ID, "\n\n\n"} {
		if strings.Contains(md, unwanted) {
			t.Fatalf("unexpected %q in\n%s", unwanted, md)
		}
	}
}
