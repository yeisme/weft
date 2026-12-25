package httpapi_test

// Studio moves cards between folders with one batch call; one undo takes the whole move back.

import (
	"context"
	"maps"
	"net/http"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

type folderRoutes struct {
	*linkServer
	cards []string
}

func newFolderRoutes(t *testing.T) folderRoutes {
	t.Helper()
	f := folderRoutes{linkServer: newLinkServer(t, false)}
	for _, title := range []string{"one", "two", "three"} {
		asset, _, err := f.vault.IngestAsset(context.Background(), kernel.IngestAssetInput{FilenameHint: title + ".md", Title: title,
			Reader: strings.NewReader("# " + title), Language: "markdown", Stage: domain.StageSpark, SourceType: domain.SourceLocal,
			Rights: domain.RightsUserPrivate, Sensitivity: domain.SensitivityNormal})
		if err != nil {
			t.Fatal(err)
		}
		f.cards = append(f.cards, asset.ID)
	}
	return f
}

func (f folderRoutes) folder(name string) string {
	f.t.Helper()
	var out apitypes.CollectionDTO
	f.call(http.MethodPost, "/api/v1/vault/collections", map[string]any{"name": name, "kind": "folder"}, http.StatusCreated, &out)
	return out.ID
}

func (f folderRoutes) put(folder string, card int, position float64) {
	f.t.Helper()
	f.call(http.MethodPost, "/api/v1/vault/collections/"+folder+"/items", map[string]any{"asset_id": f.cards[card], "position": position}, http.StatusOK, nil)
}

// in is what a folder holds, by card number, with positions.
func (f folderRoutes) in(folder string) map[int]float64 {
	f.t.Helper()
	var col apitypes.CollectionDTO
	f.call(http.MethodGet, "/api/v1/vault/collections/"+folder, nil, http.StatusOK, &col)
	out := map[int]float64{}
	for _, item := range col.Items {
		for n, id := range f.cards {
			if id == item.AssetID {
				out[n] = item.Position
			}
		}
	}
	return out
}

func (f folderRoutes) holds(folder string, want map[int]float64) {
	f.t.Helper()
	if got := f.in(folder); !maps.Equal(got, want) {
		f.t.Fatalf("folder holds %v, want %v", got, want)
	}
}

func (f folderRoutes) move(from, to string) string {
	f.t.Helper()
	var out apitypes.BatchAssetsResponse
	f.call(http.MethodPost, "/api/v1/vault/assets:batch", map[string]any{"asset_ids": f.cards, "remove_collection_id": from, "add_collection_id": to}, http.StatusOK, &out)
	if out.ChangeID == "" {
		f.t.Fatalf("no change: %+v", out)
	}
	return out.ChangeID
}

func (f folderRoutes) step(verb, change string) {
	f.t.Helper()
	f.call(http.MethodPost, "/api/v1/changes:"+verb, map[string]any{"change_id": change}, http.StatusOK, nil)
}

func TestMovingCardsBetweenFoldersIsOneUndo(t *testing.T) {
	f := newFolderRoutes(t)
	a, b := f.folder("A"), f.folder("B")
	f.put(a, 0, 1)
	f.put(a, 1, 2)
	f.put(a, 2, 3)
	f.put(b, 2, 8) // one card is there already
	beforeA, beforeB := map[int]float64{0: 1, 1: 2, 2: 3}, map[int]float64{2: 8}
	change := f.move(a, b)
	afterA, afterB := map[int]float64{}, map[int]float64{0: 0, 1: 0, 2: 8}
	f.holds(a, afterA)
	f.holds(b, afterB)

	f.step("undo", change)
	f.holds(a, beforeA)
	f.holds(b, beforeB)
	f.step("redo", change)
	f.holds(a, afterA)
	f.holds(b, afterB)
	f.step("undo", change)
	f.holds(a, beforeA)
	f.holds(b, beforeB)
}

func TestUndoOfAMoveAfterThePersonWentOn(t *testing.T) {
	f := newFolderRoutes(t)
	a, b, c := f.folder("A"), f.folder("B"), f.folder("C")
	f.put(a, 0, 1)
	f.put(a, 1, 2)
	f.put(a, 2, 3)
	f.put(b, 0, 5) // one card was in B before the move
	change := f.move(a, b)
	// Afterwards one card is taken on to C by hand, and B is deleted.
	f.call(http.MethodDelete, "/api/v1/vault/collections/"+b+"/items/"+f.cards[1], nil, http.StatusOK, nil)
	f.put(c, 1, 4)
	f.call(http.MethodDelete, "/api/v1/vault/collections/"+b, nil, http.StatusOK, nil)

	f.step("undo", change)
	f.holds(a, map[int]float64{0: 1, 1: 2, 2: 3})
	f.holds(c, map[int]float64{1: 4})
	f.call(http.MethodGet, "/api/v1/vault/collections/"+b, nil, http.StatusNotFound, nil)
	f.step("redo", change)
	f.holds(a, map[int]float64{})
	f.holds(c, map[int]float64{1: 4})
	f.call(http.MethodGet, "/api/v1/vault/collections/"+b, nil, http.StatusNotFound, nil)

	// The library's folder filter follows.
	var page apitypes.ListAssetsResponse
	f.call(http.MethodGet, "/api/v1/vault/assets?collection_id="+a, nil, http.StatusOK, &page)
	if len(page.Items) != 0 {
		t.Fatalf("after redo the folder still lists %d", len(page.Items))
	}
	f.step("undo", change)
	f.call(http.MethodGet, "/api/v1/vault/assets?collection_id="+a, nil, http.StatusOK, &page)
	if len(page.Items) != 3 {
		t.Fatalf("after undo the folder lists %d", len(page.Items))
	}
}
