package httpapi_test

import (
	"net/http"
	"os"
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

	h.putIn(apitypes.TrashRequest{AssetIDs: []string{save("home again").ID}})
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

func TestSummaryNamesTheSitesThingsAreFrom(t *testing.T) {
	h := newTrashHTTP(t)
	if _, err := h.vault.Store().DB().Exec(`INSERT INTO asset_tags(asset_id,ns,value) VALUES(?,'site','github'),(?,'site','github'),(?,'lang','go')`, h.a1.ID, h.a2.ID, h.a2.ID); err != nil {
		t.Fatal(err)
	}
	h.srv.Index().Hydrate(t.Context(), h.vault.Store())
	s := h.summary("?collection_id=" + h.bronze.ID)
	if len(s.Sites) != 1 || s.Sites[0].Value != "site:github" || s.Sites[0].Count != 2 || len(s.Tags) != 0 {
		t.Fatalf("sites = %+v, tags = %+v", s.Sites, s.Tags)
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
