package httpapi_test

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"image/color"
	"net/http"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (h *trashHTTP) facets() apitypes.VaultFacetsResponse {
	h.t.Helper()
	httpapi.ClearServerHotCacheForTest(h.srv)
	var f apitypes.VaultFacetsResponse
	h.call(http.MethodGet, "/api/v1/vault/facets", nil, http.StatusOK, &f)
	return f
}

func (h *trashHTTP) summary(query string) apitypes.PlaceSummaryResponse {
	h.t.Helper()
	var s apitypes.PlaceSummaryResponse
	h.call(http.MethodGet, "/api/v1/vault/summary"+query, nil, http.StatusOK, &s)
	return s
}

func (h *trashHTTP) collection(id string) apitypes.CollectionDTO {
	h.t.Helper()
	var c apitypes.CollectionDTO
	h.call(http.MethodGet, "/api/v1/vault/collections/"+id, nil, http.StatusOK, &c)
	return c
}

// 5. Every place that lists or counts folders, with one folder in the trash.
func TestFolderInTrashIsNowhereInUse(t *testing.T) {
	h := newTrashHTTP(t)
	// A subfolder, a note: a folder people would see everywhere.
	sub := h.folder("BronzeSub", h.bronze.ID)
	var patched apitypes.CollectionDTO
	h.call(http.MethodPatch, "/api/v1/vault/collections/"+h.bronze.ID, map[string]any{"note": "keeps the bronzes"}, http.StatusOK, &patched)
	if patched.Note != "keeps the bronzes" {
		t.Fatalf("note after patch = %q", patched.Note)
	}
	h.putIn(apitypes.TrashRequest{FolderIDs: []string{h.bronze.ID}})
	h.drain()

	// The folder list.
	if ids := idsOf(h.listCollections()); contains(ids, h.bronze.ID) || contains(ids, sub.ID) {
		t.Fatalf("folder list still names the trashed folder or its subfolder: %v", ids)
	}
	// Get by ID.
	h.call(http.MethodGet, "/api/v1/vault/collections/"+h.bronze.ID, nil, http.StatusNotFound, nil)
	// Facets: the smart-folder counts do not know it, and its assets are unfiled now; the trash is counted.
	f := h.facets()
	if _, ok := f.SmartFolderCounts[h.bronze.ID]; ok {
		t.Fatalf("facets count the trashed folder: %+v", f.SmartFolderCounts)
	}
	// One entry in the trash: the folder leads its group, its subfolder is found inside it.
	if f.UnfiledCount != 4 || f.Total != 6 || f.TrashCount != 1 {
		t.Fatalf("facets = unfiled %d total %d trash %d, want 4, 6, 1", f.UnfiledCount, f.Total, f.TrashCount)
	}
	// Previews of a folder in use never show it.
	for _, c := range h.listCollections() {
		if contains(c.PreviewAssetIDs, h.bronze.ID) {
			t.Fatalf("previews name the trashed folder: %+v", c.PreviewAssetIDs)
		}
	}
	// Search: folder: finds nothing there; has:folder and -has:folder count the folders in use.
	if n := h.hits("q=folder%3A" + h.bronze.ID); n != 0 {
		t.Fatalf("folder: finds %d in a trashed folder", n)
	}
	if n := h.hits("q=has%3Afolder"); n != 2 {
		t.Fatalf("has:folder = %d, want the two assets in Objects and Loose", n)
	}
	if n := h.hits("q=-has%3Afolder"); n != int(f.UnfiledCount) {
		t.Fatalf("-has:folder = %d, want unfiled_count %d", n, f.UnfiledCount)
	}
	if n := h.hits("q=stage%3Aspark+-has%3Afolder"); n != int(f.UnfiledCount) {
		t.Fatalf("stage:spark -has:folder = %d, want %d", n, f.UnfiledCount)
	}
	// Create below it, add an item to it.
	h.call(http.MethodPost, "/api/v1/vault/collections", map[string]any{"name": "Below", "parent_id": h.bronze.ID}, http.StatusNotFound, nil)
	h.call(http.MethodPost, "/api/v1/vault/collections/"+h.bronze.ID+"/items", map[string]any{"asset_id": h.a5.ID}, http.StatusNotFound, nil)
	// The asset's collection_ids do not name it.
	if got := h.getAsset(h.a1.ID).CollectionIDs; len(got) != 0 {
		t.Fatalf("a1 collection_ids = %v, want none while its folder is in the trash", got)
	}
	// A mention of the folder reads the row the way the routes do.
	var n int
	if err := h.vault.Store().DB().QueryRow(`SELECT COUNT(*) FROM collections WHERE id=? AND deleted_at=''`, h.bronze.ID).Scan(&n); err != nil || n != 0 {
		t.Fatalf("a mention would still find the folder: %d %v", n, err)
	}
	// The MCP side: the resource list is built from the folders in use, so the trash is not in it, and the resource
	// of a smart folder in the trash is not found.
	h.putIn(apitypes.TrashRequest{FolderIDs: []string{h.sparks.ID}})
	h.drain()
	h.mcpRPC("resources/list", nil, func(rpc rpcReply) {
		if strings.Contains(rpc.raw, h.sparks.ID) {
			t.Fatalf("the MCP resource list names the smart folder in the trash: %s", rpc.raw)
		}
	})
	h.mcpRPC("resources/read", map[string]any{"uri": "weft://smart-folder/" + h.sparks.ID}, func(rpc rpcReply) {
		if rpc.Error == nil && !rpc.Result.IsError {
			t.Fatalf("the resource of a smart folder in the trash still answers: %s", rpc.raw)
		}
	})
	h.putBack(apitypes.RestoreTrashRequest{FolderIDs: []string{h.sparks.ID}})
	// Put it back: everything is as before, note included.
	h.putBack(apitypes.RestoreTrashRequest{FolderIDs: []string{h.bronze.ID}})
	if got := h.collection(h.bronze.ID); got.Note != "keeps the bronzes" || !reflect.DeepEqual(itemIDs(got), []string{h.a1.ID, h.a2.ID}) {
		t.Fatalf("folder back = %+v", got)
	}
	if got := h.collection(sub.ID).ParentID; got != h.bronze.ID {
		t.Fatalf("subfolder back under %q", got)
	}
	if f := h.facets(); f.UnfiledCount != 2 || f.TrashCount != 0 {
		t.Fatalf("facets after put back = unfiled %d trash %d", f.UnfiledCount, f.TrashCount)
	}
}

type rpcReply struct {
	raw   string
	Error *struct {
		Message string `json:"message"`
	}
	Result struct {
		IsError bool `json:"isError"`
		Content []struct {
			Text string `json:"text"`
		} `json:"content"`
	}
}

// mcpRPC sends one JSON-RPC message to the MCP route and hands the decoded reply to check.
func (h *trashHTTP) mcpRPC(method string, params any, check func(rpc rpcReply)) {
	h.t.Helper()
	if params == nil {
		params = map[string]any{}
	}
	rec := doJSONReq(h.t, h.srv, http.MethodPost, "/api/v1/mcp", trashToken, map[string]any{
		"jsonrpc": "2.0", "id": 1, "method": method, "params": params,
	})
	var rpc rpcReply
	rpc.raw = rec.Body.String()
	if err := json.Unmarshal(rec.Body.Bytes(), &rpc); err != nil {
		h.t.Fatalf("decode mcp: %v: %s", err, rpc.raw)
	}
	check(rpc)
}

// 6. Move and pin: order, gaps running out, cycles, a smart folder, one undo for several.
func TestMoveAndPinFoldersOverHTTP(t *testing.T) {
	h := newTrashHTTP(t)
	a := h.folder("A", "")
	b := h.folder("B", "")
	c := h.folder("C", "")
	d := h.folder("D", "")
	h.drain()
	order := func() []string {
		var out []string
		for _, col := range h.listCollections() {
			if col.ParentID == "" && col.Kind == "folder" {
				out = append(out, col.Name)
			}
		}
		return out
	}
	move := func(req apitypes.MoveCollectionsRequest, want int) apitypes.CollectionsChangedResponse {
		h.t.Helper()
		var m apitypes.CollectionsChangedResponse
		h.call(http.MethodPost, "/api/v1/vault/collections:move", req, want, &m)
		return m
	}
	pin := func(req apitypes.PinCollectionsRequest) apitypes.CollectionsChangedResponse {
		h.t.Helper()
		var m apitypes.CollectionsChangedResponse
		h.call(http.MethodPost, "/api/v1/vault/collections:pin", req, http.StatusOK, &m)
		return m
	}
	before := order()
	// Two folders in front of C, in the order given.
	moved := move(apitypes.MoveCollectionsRequest{IDs: []string{d.ID, a.ID}, BeforeID: c.ID}, http.StatusOK)
	if len(moved.Items) != 2 || moved.ChangeID == "" {
		t.Fatalf("move = %+v", moved)
	}
	want := make([]string, 0, len(before))
	for _, n := range before {
		if n == "A" || n == "D" {
			continue
		}
		if n == "C" {
			want = append(want, "D", "A")
		}
		want = append(want, n)
	}
	if got := order(); !reflect.DeepEqual(got, want) {
		t.Fatalf("order after move = %v, want %v", got, want)
	}
	if evs := h.collectionEvents(); len(evs) != 2 || evs[0]["op"] != "moved" || evs[1]["op"] != "moved" {
		t.Fatalf("events = %v", evs)
	}
	// One undo puts both back; one redo moves both again.
	h.undo(moved.ChangeID)
	if got := order(); !reflect.DeepEqual(got, before) {
		t.Fatalf("order after undo = %v, want %v", got, before)
	}
	h.redo(moved.ChangeID)
	if got := order(); !reflect.DeepEqual(got, want) {
		t.Fatalf("order after redo = %v, want %v", got, want)
	}
	// A folder that moved on since is left alone by the undo.
	move(apitypes.MoveCollectionsRequest{IDs: []string{a.ID}, BeforeID: h.objects.ID}, http.StatusOK)
	h.undo(moved.ChangeID)
	if got := h.collection(a.ID).Position; got == 0 {
		t.Fatalf("a was moved by an undo although it had moved on: %+v", h.collection(a.ID))
	}

	// Gaps running out: moving into the same gap 60 times keeps every place strict.
	e := h.folder("E", "")
	for i := 0; i < 60; i++ {
		move(apitypes.MoveCollectionsRequest{IDs: []string{e.ID}, BeforeID: c.ID}, http.StatusOK)
		move(apitypes.MoveCollectionsRequest{IDs: []string{e.ID}, BeforeID: a.ID}, http.StatusOK)
	}
	last := -1.0
	for _, col := range h.listCollections() {
		if col.ParentID != "" || col.Kind != "folder" {
			continue
		}
		// The list comes out by position; neighbours must keep a gap that can still be halved.
		if col.Position < last || (col.Position > last && col.Position-last < 1e-6) {
			var places []string
			for _, c := range h.listCollections() {
				if c.Kind == "folder" && c.ParentID == "" {
					places = append(places, fmt.Sprintf("%s=%g", c.Name, c.Position))
				}
			}
			t.Fatalf("places ran out of room: %v", places)
		}
		last = col.Position
	}

	// Cycles: a folder cannot end up below itself or below its own descendant.
	g := h.folder("G", "")
	move(apitypes.MoveCollectionsRequest{IDs: []string{a.ID}, ParentID: a.ID}, http.StatusBadRequest)
	move(apitypes.MoveCollectionsRequest{IDs: []string{a.ID}, ParentID: g.ID}, http.StatusOK)
	move(apitypes.MoveCollectionsRequest{IDs: []string{a.ID, g.ID}, ParentID: g.ID}, http.StatusBadRequest)
	// A parent in the trash is not found; a folder in the trash cannot move.
	h.putIn(apitypes.TrashRequest{FolderIDs: []string{d.ID}})
	h.drain()
	move(apitypes.MoveCollectionsRequest{IDs: []string{b.ID}, ParentID: d.ID}, http.StatusNotFound)
	move(apitypes.MoveCollectionsRequest{IDs: []string{d.ID}}, http.StatusBadRequest)
	// A descendant of a folder in the list moves with it and is left out of the step.
	m := move(apitypes.MoveCollectionsRequest{IDs: []string{a.ID, g.ID}, ParentID: b.ID}, http.StatusOK)
	// A lies under G, so only G is in the step; A moves along and stays under G.
	if len(m.Items) != 1 || m.Items[0].ID != g.ID {
		t.Fatalf("move with a descendant = %+v", m.Items)
	}
	if got := h.collection(g.ID).ParentID; got != b.ID {
		t.Fatalf("g not under b: parent %q", got)
	}
	if got := h.collection(a.ID).ParentID; got != g.ID {
		t.Fatalf("a did not move along with g: parent %q", got)
	}
	h.undo(m.ChangeID)
	if got := h.collection(g.ID).ParentID; got != "" {
		t.Fatalf("g not back at the top: parent %q", got)
	}
	if got := h.collection(a.ID).ParentID; got != g.ID {
		t.Fatalf("a not under g after undo: parent %q", got)
	}
	// A smart folder has no parent, and cannot be moved together with a folder.
	move(apitypes.MoveCollectionsRequest{IDs: []string{h.sparks.ID}, ParentID: b.ID}, http.StatusBadRequest)
	move(apitypes.MoveCollectionsRequest{IDs: []string{h.sparks.ID, b.ID}, ParentID: ""}, http.StatusBadRequest)

	// Pin: several in one step, in the order given; one undo unpins them all.
	h.drain()
	pinned := pin(apitypes.PinCollectionsRequest{IDs: []string{c.ID, a.ID}, Pinned: true})
	if len(pinned.Items) != 2 || !pinned.Items[0].Pinned || pinned.Items[0].PinPosition <= 0 || pinned.Items[1].PinPosition <= pinned.Items[0].PinPosition {
		t.Fatalf("pin = %+v", pinned.Items)
	}
	if evs := h.collectionEvents(); len(evs) != 2 || evs[0]["op"] != "pinned" {
		t.Fatalf("events = %v", evs)
	}
	pin(apitypes.PinCollectionsRequest{IDs: []string{b.ID}, Pinned: true, BeforeID: a.ID})
	pins := map[string]float64{}
	for _, col := range h.listCollections() {
		if col.Pinned {
			pins[col.Name] = col.PinPosition
		}
	}
	if !(pins["C"] < pins["B"] && pins["B"] < pins["A"]) {
		t.Fatalf("pin order = %v, want C, B, A", pins)
	}
	// Unpin one, then one undo puts the pin back where it was.
	unpinned := pin(apitypes.PinCollectionsRequest{IDs: []string{b.ID}, Pinned: false})
	if h.collection(b.ID).Pinned {
		t.Fatal("b still pinned")
	}
	h.undo(unpinned.ChangeID)
	if got := h.collection(b.ID); !got.Pinned || got.PinPosition != pins["B"] {
		t.Fatalf("b after undo of unpin = %+v", got)
	}
	h.undo(pinned.ChangeID)
	if h.collection(c.ID).Pinned || h.collection(a.ID).Pinned {
		t.Fatal("one undo did not unpin both")
	}
}

// 7. Summary against the list for ten filters: total must be equal.
func TestSummaryMatchesListForTenFilters(t *testing.T) {
	h := newTrashHTTP(t)
	for i, c := range []color.RGBA{{120, 120, 120, 255}, {30, 30, 200, 255}, {200, 30, 30, 255}} {
		h.png(fmt.Sprintf("extra-%d", i), c, []string{h.bronze.ID, h.loose.ID, ""}[i])
	}
	// extra-0 lies in Bronze and in Objects: under Objects it counts once.
	var extra0 string
	for _, a := range h.listAssets("q=extra-0") {
		extra0 = a.ID
	}
	h.file(extra0, h.objects.ID)
	var patched apitypes.AssetDTO
	h.call(http.MethodPatch, "/api/v1/vault/assets/"+h.a2.ID, map[string]any{"rating": 4, "stage": "curated"}, http.StatusOK, &patched)
	// A tag Weft wrote itself, as an import would, and one a person wrote.
	if _, err := h.vault.Store().DB().Exec(`INSERT OR IGNORE INTO asset_tags(asset_id,ns,value) VALUES(?,'lang','markdown'),(?,'site','github'),(?,'tag','bronze')`, h.a1.ID, h.a2.ID, h.a2.ID); err != nil {
		t.Fatal(err)
	}
	h.srv.Index().Hydrate(t.Context(), h.vault.Store())
	filters := []string{
		"", "?collection_id=" + h.bronze.ID, "?collection_id=" + h.objects.ID + "&deep=1", "?q=stage%3Aspark",
		"?q=-has%3Afolder", "?rating_min=3", "?stage=curated", "?type=image", "?sort=size&reverse=1", "?q=extra",
	}
	for _, f := range filters {
		listQuery := f
		if listQuery == "" {
			listQuery = "?"
		} else {
			listQuery += "&"
		}
		var list apitypes.ListAssetsResponse
		h.call(http.MethodGet, "/api/v1/vault/assets"+listQuery+"limit=1", nil, http.StatusOK, &list)
		s := h.summary(f)
		if list.Total != s.Total {
			t.Fatalf("filter %q: list total %d, summary total %d", f, list.Total, s.Total)
		}
	}
	// Deep counts an asset that lies in two of the folders once: extra-0 is in Objects and in Bronze.
	s := h.summary("?collection_id=" + h.objects.ID + "&deep=1")
	if s.Total != 4 {
		t.Fatalf("deep summary of objects = %d, want 4: a1, a2, extra-0 once, a3", s.Total)
	}
	if s2 := h.summary("?collection_id=" + h.objects.ID); s2.Total != 2 {
		t.Fatalf("summary of objects alone = %d, want 2 (a3 and extra-0)", s2.Total)
	}
	// Kinds, tags: the tags Weft writes itself are left out, the others are counted.
	if len(s.Kinds) == 0 || s.Kinds[0].Value != "image" || s.Kinds[0].Count != s.Total {
		t.Fatalf("kinds = %+v", s.Kinds)
	}
	for _, tg := range s.Tags {
		if strings.HasPrefix(tg.Value, "lang:") || strings.HasPrefix(tg.Value, "site:") || strings.HasPrefix(tg.Value, "source:") {
			t.Fatalf("a tag Weft wrote itself is in the summary: %+v", s.Tags)
		}
	}
	if !tagListHas(s.Tags, "bronze") {
		t.Fatalf("the person's tag is missing: %+v", s.Tags)
	}
	if s.SizeBytes <= 0 || s.NewestAt == nil || s.OldestAt == nil || len(s.PreviewAssetIDs) == 0 || len(s.PreviewAssetIDs) > 6 {
		t.Fatalf("summary = %+v", s)
	}
}

func tagListHas(tags []apitypes.FacetBucketDTO, value string) bool {
	for _, t := range tags {
		if t.Value == value {
			return true
		}
	}
	return false
}

// 8. Restart: close the store, open it again, hydrate a new index, compare all answers.
func TestRestartKeepsTrashAndFoldersOverHTTP(t *testing.T) {
	h := newTrashHTTP(t)
	h.putIn(apitypes.TrashRequest{FolderIDs: []string{h.bronze.ID}, WithAssets: true})
	h.putIn(apitypes.TrashRequest{AssetIDs: []string{h.a5.ID}})
	var m apitypes.CollectionsChangedResponse
	h.call(http.MethodPost, "/api/v1/vault/collections:move", apitypes.MoveCollectionsRequest{IDs: []string{h.loose.ID}, BeforeID: h.objects.ID}, http.StatusOK, &m)
	h.call(http.MethodPost, "/api/v1/vault/collections:pin", apitypes.PinCollectionsRequest{IDs: []string{h.alone.ID}, Pinned: true}, http.StatusOK, &m)
	h.call(http.MethodPut, "/api/v1/vault/trash/settings", apitypes.TrashSettingsDTO{AutoClearDays: 30}, http.StatusOK, nil)
	h.drain()
	// Let the background work on pictures finish, so the two snapshots see the same library.
	_ = h.vault.WaitIdle(t.Context())

	type answers struct{ list, summary, trash, folders, facets, asset string }
	snapshot := func(srv *httpapi.Server) answers {
		get := func(p string) string {
			rec := doJSONReq(t, srv, http.MethodGet, p, trashToken, nil)
			if rec.Code != http.StatusOK {
				t.Fatalf("GET %s = %d: %s", p, rec.Code, rec.Body.String())
			}
			return rec.Body.String()
		}
		httpapi.ClearServerHotCacheForTest(srv)
		// How long a query took is not part of the answer.
		strip := func(p string) string {
			var m map[string]json.RawMessage
			_ = json.Unmarshal([]byte(get(p)), &m)
			delete(m, "query_ms")
			raw, _ := json.Marshal(m)
			return string(raw)
		}
		return answers{
			list: strip("/api/v1/vault/assets?limit=200"), summary: strip("/api/v1/vault/summary?deep=1&collection_id=" + h.objects.ID),
			trash: strip("/api/v1/vault/trash"), folders: strip("/api/v1/vault/collections"), facets: strip("/api/v1/vault/facets"),
			asset: strip("/api/v1/vault/assets/" + h.a3.ID),
		}
	}
	before := snapshot(h.srv)

	// Close everything, open the library again, and fill a new index from the store.
	if err := h.vault.Close(); err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	hub2 := events.NewHub(64)
	vault2, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(h.dir, "vault"), EventHub: hub2, Workers: 1})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = vault2.Close() })
	core2 := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: vault2, Events: hub2})
	srv2 := httpapi.NewServer(core2, httpapi.Options{DataDir: h.dir, APIToken: trashToken, VaultService: vault2, EventHub: hub2})
	if _, gen, _ := srv2.Index().Stats(); gen == 0 {
		t.Fatal("the new index was not filled")
	}
	_ = vault2.WaitIdle(ctx)
	after := snapshot(srv2)
	for _, k := range []struct {
		name, a, b string
	}{{"list", before.list, after.list}, {"summary", before.summary, after.summary}, {"trash", before.trash, after.trash}, {"folders", before.folders, after.folders}, {"facets", before.facets, after.facets}, {"asset", before.asset, after.asset}} {
		if k.a != k.b {
			t.Errorf("%s differs after restart:\n%s\n%s", k.name, k.a, k.b)
		}
	}
	var n int
	if err := vault2.Store().DB().QueryRow(`SELECT COUNT(*) FROM assets WHERE deleted_at IS NULL`).Scan(&n); err != nil || n != 3 {
		t.Fatalf("assets in use = %d, want 3", n)
	}
	var trash apitypes.ListTrashResponse
	_ = json.Unmarshal([]byte(after.trash), &trash)
	if trash.AssetCount != 3 || trash.FolderCount != 1 || trash.AutoClearDays != 30 || len(trash.Items) == 0 || trash.Items[0].RetentionDaysLeft == nil || *trash.Items[0].RetentionDaysLeft > 30 {
		t.Fatalf("trash after restart = %+v", trash)
	}
	// Settings are read after the restart, and refused when wrong.
	var settings apitypes.TrashSettingsDTO
	if rec := doJSONReq(t, srv2, http.MethodGet, "/api/v1/vault/trash/settings", trashToken, nil); rec.Code != http.StatusOK || json.Unmarshal(rec.Body.Bytes(), &settings) != nil {
		t.Fatalf("settings after restart = %d: %s", rec.Code, rec.Body.String())
	}
	if settings.AutoClearDays != 30 {
		t.Fatalf("settings = %+v", settings)
	}
	if rec := doJSONReq(t, srv2, http.MethodPut, "/api/v1/vault/trash/settings", trashToken, apitypes.TrashSettingsDTO{AutoClearDays: 14}); rec.Code != http.StatusBadRequest {
		t.Fatalf("a wrong setting was accepted: %d", rec.Code)
	}
}

// 10. 10,000 assets and 300 folders: list, summary and folder list stay fast. The numbers go in the report.
func TestTenThousandAssetsAndThreeHundredFoldersStayFast(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping the 10k timing in -short mode")
	}
	h := newTrashHTTP(t)
	seed10k300(t, h)
	median := func(path string) (time.Duration, string) {
		var last string
		durs := make([]time.Duration, 9)
		for i := range durs {
			t0 := time.Now()
			rec := doJSONReq(t, h.srv, http.MethodGet, path, trashToken, nil)
			durs[i] = time.Since(t0)
			if rec.Code != http.StatusOK {
				t.Fatalf("GET %s = %d: %s", path, rec.Code, rec.Body.String())
			}
			last = rec.Body.String()
		}
		for i := 1; i < len(durs); i++ {
			for j := i; j > 0 && durs[j] < durs[j-1]; j-- {
				durs[j], durs[j-1] = durs[j-1], durs[j]
			}
		}
		return durs[len(durs)/2], last
	}
	listMS, listBody := median("/api/v1/vault/assets?limit=60")
	summaryMS, summaryBody := median("/api/v1/vault/summary?deep=1&collection_id=" + h.objects.ID)
	foldersMS, foldersBody := median("/api/v1/vault/collections")
	trashMS, _ := median("/api/v1/vault/trash")
	var list apitypes.ListAssetsResponse
	_ = json.Unmarshal([]byte(listBody), &list)
	var sum apitypes.PlaceSummaryResponse
	_ = json.Unmarshal([]byte(summaryBody), &sum)
	var cols apitypes.ListCollectionsResponse
	_ = json.Unmarshal([]byte(foldersBody), &cols)
	t.Logf("10k assets, 300 folders: list %v (total %d), summary %v (total %d), folder list %v (%d folders), trash %v",
		listMS, list.Total, summaryMS, sum.Total, foldersMS, len(cols.Items), trashMS)
	// The six assets and nine folders of the fixture are in use too; three of its assets lie under Objects.
	if list.Total != 10006 || sum.Total != 10003 || len(cols.Items) != 309 {
		t.Fatalf("totals: list %d summary %d folders %d", list.Total, sum.Total, len(cols.Items))
	}
	if summaryMS > 20*time.Millisecond {
		t.Fatalf("summary took %v, want under 20 ms", summaryMS)
	}
	// The folder list carries the numbers from the index: the root counts everything below it once.
	for _, c := range cols.Items {
		// Three assets of the fixture lie under Objects as well.
		if c.ID == h.objects.ID && c.DeepCount != 10003 {
			t.Fatalf("objects deep_count = %d, want 10003", c.DeepCount)
		}
	}
}

// seed10k300 writes 10,000 assets and 300 folders straight into the store, all in use: a tree under Objects of ten
// children, each with 29 below it in three levels, and every asset in one of the ten children.
func seed10k300(t *testing.T, h *trashHTTP) {
	t.Helper()
	ctx := t.Context()
	db := h.vault.Store().DB()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	stmtBlob, _ := tx.PrepareContext(ctx, `INSERT OR IGNORE INTO blobs(sha256,size,mime,media_kind,width,height,analysis_version,created_at) VALUES(?,?,?,?,?,?,1,?)`)
	stmtAsset, _ := tx.PrepareContext(ctx, `INSERT INTO assets(id,blob_sha256,kind,title,stage,rating,source_type,rights,sensitivity,qa_status,revision,created_at,updated_at) VALUES(?,?,'reference',?,'spark',0,'local','public-eval','normal','pending',1,?,?)`)
	stmtTag, _ := tx.PrepareContext(ctx, `INSERT OR IGNORE INTO asset_tags(asset_id,ns,value) VALUES(?,?,?)`)
	base := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	for i := 0; i < 10000; i++ {
		sum := sha256.Sum256([]byte(fmt.Sprintf("trash-bench-%06d", i)))
		sha := hex.EncodeToString(sum[:])
		id := fmt.Sprintf("ast_01TBENCH%018d", i)
		ts := base.Add(time.Duration(i) * time.Millisecond).Format(time.RFC3339Nano)
		mime, kind := "image/png", "image"
		if i%5 == 0 {
			mime, kind = "text/markdown", "document"
		}
		if _, err := stmtBlob.ExecContext(ctx, sha, 2048+i%9000, mime, kind, 16, 16, ts); err != nil {
			t.Fatal(err)
		}
		if _, err := stmtAsset.ExecContext(ctx, id, sha, fmt.Sprintf("Spark %05d", i), ts, ts); err != nil {
			t.Fatal(err)
		}
		if i%3 == 0 {
			if _, err := stmtTag.ExecContext(ctx, id, "tag", fmt.Sprintf("topic%d", i%40)); err != nil {
				t.Fatal(err)
			}
		}
		if i%7 == 0 {
			if _, err := stmtTag.ExecContext(ctx, id, "lang", "markdown"); err != nil {
				t.Fatal(err)
			}
		}
	}
	stmtBlob.Close()
	stmtAsset.Close()
	stmtTag.Close()
	nowStr := base.Format(time.RFC3339Nano)
	stmtCol, _ := tx.PrepareContext(ctx, `INSERT INTO collections(id,kind,name,parent_id,position,revision,created_at,updated_at) VALUES(?,'folder',?,?,?,1,?,?)`)
	stmtItem, _ := tx.PrepareContext(ctx, `INSERT OR IGNORE INTO collection_items(collection_id,asset_id,position) VALUES(?,?,0)`)
	colID := func(i int) string { return fmt.Sprintf("col_01TBENCH%018d", i) }
	for i := 0; i < 300; i++ {
		parent := h.objects.ID
		switch {
		case i >= 10 && i < 100:
			parent = colID(i % 10) // level two
		case i >= 100 && i < 200:
			parent = colID(10 + i%10) // level three
		case i >= 200:
			parent = colID(100 + i%10) // level four
		}
		if _, err := stmtCol.ExecContext(ctx, colID(i), fmt.Sprintf("Folder %03d", i), parent, float64(1024*(i+1)), nowStr, nowStr); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < 10000; i++ {
		if _, err := stmtItem.ExecContext(ctx, colID(i%10), fmt.Sprintf("ast_01TBENCH%018d", i), 0); err != nil {
			t.Fatal(err)
		}
	}
	stmtCol.Close()
	stmtItem.Close()
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	// Fill the index from the store, as a restart would.
	if err := h.srv.Index().Hydrate(ctx, h.vault.Store()); err != nil {
		t.Fatal(err)
	}
}
