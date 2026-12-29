package httpapi

import (
	"slices"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestMCPProjectEditsPreserveDocumentAndAppendOrder(t *testing.T) {
	replacement := "replaced"
	edit := apitypes.ScreenEditPatchDTO{OldText: "amber", NewText: "ochre"}
	for _, tc := range []struct {
		args    mcpProjectArgs
		want    string
		changed bool
	}{
		{mcpProjectArgs{AppendMD: "\n draft "}, "amber\n\ndraft\n", true},
		{mcpProjectArgs{AppendMD: "  "}, "amber", false},
		{mcpProjectArgs{MarkdownDoc: &replacement, AppendMD: "final"}, "replaced\n\nfinal\n", true},
		{mcpProjectArgs{MarkdownDoc: &replacement, Edits: []apitypes.ScreenEditPatchDTO{edit}, AppendMD: "final"}, "ochre\n\nfinal\n", true},
	} {
		got, changed, err := tc.args.editDocument("amber")
		if err != nil || got != tc.want || changed != tc.changed {
			t.Errorf("document %q changed=%v, error %v; want %q", got, changed, err, tc.want)
		}
	}
	a := mcpProjectArgs{Edits: []apitypes.ScreenEditPatchDTO{edit}, AppendMD: "final"}
	if _, changed, err := a.editDocument("amber amber"); err == nil || changed {
		t.Fatal("an ambiguous patch must not append any text")
	}
}

func TestCanvasProjectAssetOrder(t *testing.T) {
	nodes := []domain.CanvasNode{
		{Kind: domain.CanvasNodeAsset, RefID: "b"}, {Kind: domain.CanvasNodeNote, RefID: "c"},
		{Kind: domain.CanvasNodeAsset, RefID: "a"}, {Kind: domain.CanvasNodeAsset, RefID: "b"}, {Kind: domain.CanvasNodeAsset},
	}
	if got := canvasAssetIDs(nodes); !slices.Equal(got, []string{"b", "a"}) {
		t.Errorf("board order = %v", got)
	}
}
