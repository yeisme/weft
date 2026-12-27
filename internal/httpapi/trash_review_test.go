package httpapi_test

import (
	"net/http"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

// A prototype keeps the HTML of its screens in the same files as the assets, by the same hash. Deleting an asset with
// the same content for good must leave the file to the prototype, and so must the clean-up.
func TestDeletingForGoodLeavesFilesThatAPrototypeShows(t *testing.T) {
	h := newTrashHTTP(t)
	var proto apitypes.PrototypeDTO
	h.call(http.MethodPost, "/api/v1/prototypes", map[string]any{"title": "Landing", "seed_starter": false}, http.StatusCreated, &proto)
	h.call(http.MethodPost, "/api/v1/prototypes/"+proto.ID+"/screens", map[string]any{"title": "Home", "html": "<!doctype html><html><body><h1>One page, two owners</h1></body></html>"}, http.StatusCreated, nil)
	h.call(http.MethodGet, "/api/v1/prototypes/"+proto.ID, nil, http.StatusOK, &proto)
	if len(proto.Screens) != 1 || !strings.Contains(proto.Screens[0].HTML, "two owners") {
		t.Fatalf("the prototype does not hold the page: %+v", proto.Screens)
	}
	page := proto.Screens[0].HTML
	save := func(title string) domain.Asset {
		t.Helper()
		a, _, err := h.vault.IngestAsset(t.Context(), kernel.IngestAssetInput{Reader: strings.NewReader(page), FilenameHint: "home.html", Title: title, SourceType: domain.SourceLocal})
		if err != nil {
			t.Fatal(err)
		}
		return a
	}
	asset := save("home")
	path := h.blobPath(asset.BlobSHA256)
	if _, err := os.Stat(path); err != nil {
		t.Fatal(err)
	}

	h.putIn(apitypes.TrashRequest{AssetIDs: []string{asset.ID}})
	var res apitypes.EmptyTrashResponse
	h.call(http.MethodDelete, "/api/v1/vault/trash/"+asset.ID, nil, http.StatusOK, &res)
	if res.AssetCount != 1 || res.FreedBytes != 0 {
		t.Fatalf("purge = %+v, want one asset gone and nothing freed", res)
	}
	stands := func(when string) {
		t.Helper()
		if _, err := os.Stat(path); err != nil {
			t.Fatalf("%s: the file of the prototype went: %v", when, err)
		}
		var again apitypes.PrototypeDTO
		h.call(http.MethodGet, "/api/v1/prototypes/"+proto.ID, nil, http.StatusOK, &again)
		if len(again.Screens) != 1 || again.Screens[0].HTML != page {
			t.Fatalf("%s: the prototype lost its page: %+v", when, again.Screens)
		}
	}
	stands("after deleting for good")

	// No asset has this content any more. Only the prototype still shows it.
	time.Sleep(3 * time.Millisecond)
	if _, err := h.vault.SweepUnreferencedBlobs(t.Context(), time.Millisecond); err != nil {
		t.Fatal(err)
	}
	stands("after the clean-up")
}

// The number of the trash is added to the facets; everything else in them stays.
func TestFacetsKeepTheirFamiliesBesideTheTrashCount(t *testing.T) {
	h := newTrashHTTP(t)
	h.putIn(apitypes.TrashRequest{AssetIDs: []string{h.a4.ID}})
	var facets struct {
		apitypes.VaultFacetsResponse
		ByFamily map[string]int `json:"by_family"`
	}
	h.call(http.MethodGet, "/api/v1/vault/facets", nil, http.StatusOK, &facets)
	if facets.TrashCount != 1 || facets.ByFamily["photo"] != facets.Total || facets.Total == 0 {
		t.Fatalf("facets = trash %d, families %v of %d", facets.TrashCount, facets.ByFamily, facets.Total)
	}
}

// A site is named by its address, not by the tag Weft writes for it, and a plain tag counts once although it can be
// searched for in two ways.
func TestSummaryNamesTheSitesThingsAreFrom(t *testing.T) {
	h := newTrashHTTP(t)
	db := h.vault.Store().DB()
	if _, err := db.Exec(`INSERT INTO asset_tags(asset_id,ns,value) VALUES(?,'site','github'),(?,'site','github'),(?,'lang','go'),(?,'tag','blue')`, h.a1.ID, h.a2.ID, h.a2.ID, h.a2.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`UPDATE assets SET source_url=CASE id WHEN ? THEN 'https://www.github.com/a' ELSE 'https://github.com/b?x=1' END WHERE id IN (?,?)`, h.a1.ID, h.a1.ID, h.a2.ID); err != nil {
		t.Fatal(err)
	}
	h.srv.Index().Hydrate(t.Context(), h.vault.Store())
	s := h.summary("?collection_id=" + h.bronze.ID)
	if len(s.Sites) != 1 || s.Sites[0].Value != "github.com" || s.Sites[0].Count != 2 {
		t.Fatalf("sites = %+v", s.Sites)
	}
	if len(s.Tags) != 1 || s.Tags[0].Value != "blue" || s.Tags[0].Count != 1 {
		t.Fatalf("tags = %+v", s.Tags)
	}
}

// What lies in a folder is known from the start, not only after somebody has touched a folder, and it stays right when a
// single asset is read again.
func TestFoldersAreKnownAfterAStart(t *testing.T) {
	h := newTrashHTTP(t)
	queries := []string{"q=has%3Afolder", "q=-has%3Afolder", "q=stage%3Aspark+-has%3Afolder", "deep=1&collection_id=" + h.objects.ID, "collection_id=" + h.bronze.ID}
	ask := func() (out []int) {
		for _, q := range queries {
			out = append(out, h.hits(q))
		}
		return out
	}
	want := ask()
	if want[0] == 0 || want[1] == 0 || want[0]+want[1] != int(h.facets().Total) {
		t.Fatalf("in folders %d, in none %d, of %d", want[0], want[1], h.facets().Total)
	}
	h.srv.Index().Hydrate(t.Context(), h.vault.Store())
	if got := ask(); !slices.Equal(got, want) {
		t.Fatalf("after a start %v, before %v", got, want)
	}
	// One asset is edited, one leaves, and a new one takes the free place in the index.
	h.call(http.MethodPatch, "/api/v1/vault/assets/"+h.a1.ID, map[string]any{"title": "renamed"}, http.StatusOK, nil)
	if got := ask(); !slices.Equal(got, want) {
		t.Fatalf("after an edit %v, before %v", got, want)
	}
	h.putIn(apitypes.TrashRequest{AssetIDs: []string{h.a1.ID}})
	if got := h.hits("q=has%3Afolder"); got != want[0]-1 {
		t.Fatalf("with one in the trash %d lie in folders, want %d", got, want[0]-1)
	}
	fresh, _, err := h.vault.IngestAsset(t.Context(), kernel.IngestAssetInput{Reader: strings.NewReader("a new note"), FilenameHint: "new.txt", Title: "new", SourceType: domain.SourceLocal})
	if err != nil {
		t.Fatal(err)
	}
	h.srv.Index().SyncAssetFromStore(t.Context(), h.vault.Store(), fresh.ID)
	if got := h.hits("q=has%3Afolder"); got != want[0]-1 {
		t.Fatalf("a new one took over the folder of the one that left: %d, want %d", got, want[0]-1)
	}
}

// Several things can only be filed where they can be found again, and a refusal leaves no trace in the history.
func TestFilingSeveralRefusesFoldersThatCannotHoldThem(t *testing.T) {
	h := newTrashHTTP(t)
	h.putIn(apitypes.TrashRequest{FolderIDs: []string{h.alone.ID}})
	var before, after apitypes.ListChangesResponse
	h.call(http.MethodGet, "/api/v1/changes", nil, http.StatusOK, &before)
	for id, status := range map[string]int{h.alone.ID: http.StatusNotFound, "col_nowhere": http.StatusNotFound, h.sparks.ID: http.StatusBadRequest} {
		h.call(http.MethodPost, "/api/v1/vault/assets:batch", map[string]any{"asset_ids": []string{h.a5.ID}, "add_collection_id": id}, status, nil)
	}
	h.call(http.MethodGet, "/api/v1/changes", nil, http.StatusOK, &after)
	if len(after.Items) != len(before.Items) || after.Items[0].Summary != "Moved folder Alone to the trash" {
		t.Fatalf("history = %+v", after.Items)
	}
	if got := h.getAsset(h.a5.ID).CollectionIDs; len(got) != 0 {
		t.Fatalf("it was filed in %v", got)
	}
}
