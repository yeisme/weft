package httpapi_test

import (
	"database/sql"
	"encoding/json"
	"image/color"
	"net/http"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

const folderUndoToken = "test-token"

type folderUndoHTTP struct {
	t      *testing.T
	srv    *httpapi.Server
	db     *sql.DB
	events <-chan domain.Event
	assets []string // in folder order
	folder apitypes.CollectionDTO
	sub    apitypes.CollectionDTO
	smart  apitypes.CollectionDTO
}

// newFolderUndoHTTP builds a folder "Reel" with three assets and a subfolder, plus a smart folder.
func newFolderUndoHTTP(t *testing.T) *folderUndoHTTP {
	t.Helper()
	ctx := t.Context()
	dir := t.TempDir()
	hub := events.NewHub(256)
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(dir, "vault"), EventHub: hub, Workers: 1})
	if err != nil {
		t.Fatalf("ingest.NewService: %v", err)
	}
	t.Cleanup(func() { _ = vaultSvc.Close() })
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: vaultSvc, Events: hub})
	h := &folderUndoHTTP{t: t, db: vaultSvc.Store().DB(), srv: httpapi.NewServer(core, httpapi.Options{DataDir: dir, APIToken: folderUndoToken, VaultService: vaultSvc, EventHub: hub})}

	h.folder = h.createCollection(map[string]any{"name": "Reel", "kind": "folder", "color": "#C45B3A"})
	h.sub = h.createCollection(map[string]any{"name": "Cuts", "kind": "folder", "parent_id": h.folder.ID})
	h.smart = h.createCollection(map[string]any{"name": "Rated", "kind": "smart", "query_expr": "rating:>=4"})
	for i, c := range []color.RGBA{{200, 80, 40, 255}, {40, 200, 80, 255}, {80, 40, 200, 255}} {
		h.assets = append(h.assets, ingestPNGAsset(t, h.srv, folderUndoToken, "shot-"+string(rune('a'+i)), "", c).ID)
	}
	slices.Reverse(h.assets)
	for i, id := range h.assets {
		h.call(http.MethodPost, "/api/v1/vault/collections/"+h.folder.ID+"/items", map[string]any{"asset_id": id, "position": i + 1}, http.StatusOK, nil)
	}

	sub, err := hub.Subscribe(ctx, hub.LatestEventID())
	if err != nil {
		t.Fatalf("Subscribe: %v", err)
	}
	t.Cleanup(sub.Cancel)
	h.events = sub.Events
	return h
}

func (h *folderUndoHTTP) call(method, path string, body any, wantStatus int, out any) {
	h.t.Helper()
	rec := doJSONReq(h.t, h.srv, method, path, folderUndoToken, body)
	if rec.Code != wantStatus {
		h.t.Fatalf("%s %s = %d, want %d: %s", method, path, rec.Code, wantStatus, rec.Body.String())
	}
	if out != nil {
		if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
			h.t.Fatalf("decode %s %s: %v", method, path, err)
		}
	}
}

func (h *folderUndoHTTP) createCollection(body map[string]any) apitypes.CollectionDTO {
	h.t.Helper()
	var col apitypes.CollectionDTO
	h.call(http.MethodPost, "/api/v1/vault/collections", body, http.StatusCreated, &col)
	return col
}

// folderHits is the number of assets a search filtered by the folder finds. The filter
// resolves through the index's folder list, so it also shows the index was reloaded.
func (h *folderUndoHTTP) folderHits() int {
	h.t.Helper()
	var res apitypes.ListAssetsResponse
	h.call(http.MethodGet, "/api/v1/vault/assets?collection_id="+h.folder.ID, nil, http.StatusOK, &res)
	return res.Total
}

// smartFolderListed reads the facets, which come from the index's folder list and the hot cache.
func (h *folderUndoHTTP) smartFolderListed() bool {
	h.t.Helper()
	var facets apitypes.VaultFacetsResponse
	h.call(http.MethodGet, "/api/v1/vault/facets", nil, http.StatusOK, &facets)
	_, ok := facets.SmartFolderCounts[h.smart.ID]
	return ok
}

// collectionEvents drains the queued events and returns the data of each vault.collection one.
func (h *folderUndoHTTP) collectionEvents() []map[string]string {
	h.t.Helper()
	var out []map[string]string
	for {
		select {
		case ev := <-h.events:
			if ev.Type != domain.EventVaultCollection {
				continue
			}
			var data map[string]string
			if err := json.Unmarshal(ev.Data, &data); err != nil {
				h.t.Fatalf("event data %s: %v", ev.Data, err)
			}
			out = append(out, data)
		default:
			return out
		}
	}
}

func (h *folderUndoHTTP) collectionEventOps() []string {
	h.t.Helper()
	var ops []string
	for _, data := range h.collectionEvents() {
		ops = append(ops, data["op"])
	}
	return ops
}

func (h *folderUndoHTTP) wantFolderRestored() {
	h.t.Helper()
	var col apitypes.CollectionDTO
	h.call(http.MethodGet, "/api/v1/vault/collections/"+h.folder.ID, nil, http.StatusOK, &col)
	var ids []string
	for _, it := range col.Items {
		ids = append(ids, it.AssetID)
	}
	if col.Name != "Reel" || col.Color != "#C45B3A" || !reflect.DeepEqual(ids, h.assets) {
		h.t.Fatalf("restored folder = %+v, want assets %v", col, h.assets)
	}
	var sub apitypes.CollectionDTO
	h.call(http.MethodGet, "/api/v1/vault/collections/"+h.sub.ID, nil, http.StatusOK, &sub)
	if sub.ParentID != h.folder.ID {
		h.t.Fatalf("subfolder parent = %q, want %q", sub.ParentID, h.folder.ID)
	}
}

func TestDeleteCollectionUndoRedoOverHTTP(t *testing.T) {
	h := newFolderUndoHTTP(t)
	if n := h.folderHits(); n != 3 {
		t.Fatalf("before delete: folder search = %d hits", n)
	}

	var deleted struct {
		Deleted  string `json:"deleted"`
		ChangeID string `json:"change_id"`
	}
	h.call(http.MethodDelete, "/api/v1/vault/collections/"+h.folder.ID, nil, http.StatusOK, &deleted)
	if deleted.Deleted != h.folder.ID || deleted.ChangeID == "" {
		t.Fatalf("delete response = %+v", deleted)
	}
	if n := h.folderHits(); n != 0 {
		t.Fatalf("after delete: folder search = %d hits", n)
	}
	h.collectionEventOps()

	var undone apitypes.UndoChangeResponse
	h.call(http.MethodPost, "/api/v1/changes:undo", map[string]any{"change_id": deleted.ChangeID}, http.StatusOK, &undone)
	// The folder keeps its row in the trash, so undo names the folder and the subfolder that moved up, not the members.
	if undone.UndoneChangeID != deleted.ChangeID || undone.RestoredCount != 2 {
		t.Fatalf("undo response = %+v", undone)
	}
	h.wantFolderRestored()
	if n := h.folderHits(); n != 3 {
		t.Fatalf("after undo: folder search = %d hits", n)
	}
	if ops := h.collectionEventOps(); !reflect.DeepEqual(ops, []string{"undo"}) {
		t.Fatalf("collection events after undo = %v", ops)
	}

	var redone apitypes.ChangesRedoResponse
	h.call(http.MethodPost, "/api/v1/changes:redo", map[string]any{"change_id": deleted.ChangeID}, http.StatusOK, &redone)
	if redone.ChangeID != deleted.ChangeID || redone.RestoredCount != 2 {
		t.Fatalf("redo response = %+v", redone)
	}
	h.call(http.MethodGet, "/api/v1/vault/collections/"+h.folder.ID, nil, http.StatusNotFound, nil)
	if n := h.folderHits(); n != 0 {
		t.Fatalf("after redo: folder search = %d hits", n)
	}
	if ops := h.collectionEventOps(); !reflect.DeepEqual(ops, []string{"redo"}) {
		t.Fatalf("collection events after redo = %v", ops)
	}
}

func TestDeleteSmartFolderUndoRedoRefreshesFacets(t *testing.T) {
	h := newFolderUndoHTTP(t)
	var deleted struct {
		ChangeID string `json:"change_id"`
	}
	h.call(http.MethodDelete, "/api/v1/vault/collections/"+h.smart.ID, nil, http.StatusOK, &deleted)
	if h.smartFolderListed() {
		t.Fatal("deleted smart folder still in facets")
	}
	h.call(http.MethodPost, "/api/v1/changes:undo", map[string]any{"change_id": deleted.ChangeID}, http.StatusOK, nil)
	if !h.smartFolderListed() {
		t.Fatal("undone smart folder missing from facets")
	}
	h.call(http.MethodPost, "/api/v1/changes:redo", map[string]any{"change_id": deleted.ChangeID}, http.StatusOK, nil)
	if h.smartFolderListed() {
		t.Fatal("redone smart folder deletion still in facets")
	}
}

// mcpCall runs one MCP tool and decodes its text content into out.
func (h *folderUndoHTTP) mcpCall(tool string, args map[string]any, out any) {
	h.t.Helper()
	var rpc struct {
		Result struct {
			IsError bool                    `json:"isError"`
			Content []struct{ Text string } `json:"content"`
		} `json:"result"`
	}
	h.call(http.MethodPost, "/api/v1/mcp", map[string]any{
		"jsonrpc": "2.0", "id": 1, "method": "tools/call",
		"params": map[string]any{"name": tool, "arguments": args},
	}, http.StatusOK, &rpc)
	if rpc.Result.IsError || len(rpc.Result.Content) == 0 {
		h.t.Fatalf("%s %v = %+v", tool, args, rpc.Result)
	}
	if err := json.Unmarshal([]byte(rpc.Result.Content[0].Text), out); err != nil {
		h.t.Fatalf("decode %s: %v: %s", tool, err, rpc.Result.Content[0].Text)
	}
}

func TestMCPHistoryUndoRedoRestoresCollection(t *testing.T) {
	h := newFolderUndoHTTP(t)
	var ignored map[string]any
	h.mcpCall("weft_collection_manage", map[string]any{"action": "delete", "collection_id": h.folder.ID}, &ignored)

	var list struct {
		Items []domain.ChangeLogEntry `json:"items"`
	}
	h.mcpCall("weft_history_undo", map[string]any{"action": "list"}, &list)
	if len(list.Items) != 1 || list.Items[0].EntityKind != "trash" || list.Items[0].Actor != "mcp" {
		t.Fatalf("history = %+v", list.Items)
	}
	changeID := list.Items[0].ID
	h.collectionEventOps()

	var res struct {
		AffectedIDs []string `json:"affected_ids"`
	}
	want := []string{h.folder.ID, h.sub.ID}
	h.mcpCall("weft_history_undo", map[string]any{"action": "undo", "change_id": changeID}, &res)
	if !reflect.DeepEqual(res.AffectedIDs, want) {
		t.Fatalf("undo affected_ids = %v, want %v", res.AffectedIDs, want)
	}
	h.wantFolderRestored()
	if n := h.folderHits(); n != 3 {
		t.Fatalf("after undo: folder search = %d hits", n)
	}
	if ops := h.collectionEventOps(); !reflect.DeepEqual(ops, []string{"undo"}) {
		t.Fatalf("collection events after undo = %v", ops)
	}

	h.mcpCall("weft_history_undo", map[string]any{"action": "redo", "change_id": changeID}, &res)
	if !reflect.DeepEqual(res.AffectedIDs, want) {
		t.Fatalf("redo affected_ids = %v, want %v", res.AffectedIDs, want)
	}
	if n := h.folderHits(); n != 0 {
		t.Fatalf("after redo: folder search = %d hits", n)
	}
	if ops := h.collectionEventOps(); !reflect.DeepEqual(ops, []string{"redo"}) {
		t.Fatalf("collection events after redo = %v", ops)
	}

	// A smart folder shows the MCP path reloads the index's folder list too.
	h.mcpCall("weft_collection_manage", map[string]any{"action": "delete", "collection_id": h.smart.ID}, &ignored)
	h.mcpCall("weft_history_undo", map[string]any{"action": "list"}, &list)
	var smartChange string
	for _, c := range list.Items {
		if c.Summary == "Deleted smart folder Rated" && !c.Undone {
			smartChange = c.ID
		}
	}
	if h.smartFolderListed() {
		t.Fatal("deleted smart folder still in facets")
	}
	clearFacets := func() { httpapi.ClearServerHotCacheForTest(h.srv) } // MCP writes leave the 2s HTTP cache alone
	h.mcpCall("weft_history_undo", map[string]any{"action": "undo", "change_id": smartChange}, &res)
	clearFacets()
	if !h.smartFolderListed() {
		t.Fatal("undone smart folder missing from facets")
	}
	h.mcpCall("weft_history_undo", map[string]any{"action": "redo", "change_id": smartChange}, &res)
	clearFacets()
	if h.smartFolderListed() {
		t.Fatal("redone smart folder deletion still in facets")
	}
}

// listedItemCount is the folder's item_count in the folder list.
func (h *folderUndoHTTP) listedItemCount() int {
	h.t.Helper()
	var res apitypes.ListCollectionsResponse
	h.call(http.MethodGet, "/api/v1/vault/collections", nil, http.StatusOK, &res)
	for _, c := range res.Items {
		if c.ID == h.folder.ID {
			return c.ItemCount
		}
	}
	h.t.Fatalf("folder %s not listed", h.folder.ID)
	return 0
}

func (h *folderUndoHTTP) trash(assetID string) {
	h.t.Helper()
	h.call(http.MethodDelete, "/api/v1/vault/assets/"+assetID+"?force=true", nil, http.StatusOK, nil)
}

func TestPurgeTrashedFolderMemberOverHTTP(t *testing.T) {
	h := newFolderUndoHTTP(t)
	filed := h.assets[0]
	h.trash(filed)
	// A folder counts only the members that are in use.
	if n := h.listedItemCount(); n != 2 {
		t.Fatalf("item_count with a trashed member = %d, want 2", n)
	}
	h.collectionEvents()

	h.call(http.MethodDelete, "/api/v1/vault/trash/"+filed, nil, http.StatusOK, nil)
	if n := h.listedItemCount(); n != 2 {
		t.Fatalf("item_count after purge = %d, want 2", n)
	}
	want := []map[string]string{{"op": "item_removed", "id": h.folder.ID}}
	if got := h.collectionEvents(); !reflect.DeepEqual(got, want) {
		t.Fatalf("collection events = %v, want %v", got, want)
	}

	// Purging an asset that is in no folder announces no folder change.
	loose := ingestPNGAsset(t, h.srv, folderUndoToken, "loose", "", color.RGBA{10, 20, 30, 255}).ID
	h.trash(loose)
	h.collectionEvents()
	h.call(http.MethodDelete, "/api/v1/vault/trash/"+loose, nil, http.StatusOK, nil)
	if got := h.collectionEvents(); len(got) != 0 {
		t.Fatalf("collection events = %v, want none", got)
	}
}

func TestPurgeRenderEvidenceOutputOverHTTP(t *testing.T) {
	h := newFolderUndoHTTP(t)
	pinned := h.assets[0]
	if _, err := h.db.Exec(`INSERT INTO render_evidence(id,output_asset_id,solution_ref,role,locale,template_digest,variables_redacted_json,variables_digest,created_at)
		VALUES('ev_1',?,'sol','cover','en','t','{}','v','2026-01-01T00:00:00Z')`, pinned); err != nil {
		t.Fatalf("insert evidence: %v", err)
	}
	h.trash(pinned)
	h.collectionEvents()

	// What must be kept as evidence stays in the trash. Asked for alone it is refused, so nobody takes it for deleted.
	var refused apitypes.ErrorEnvelope
	h.call(http.MethodDelete, "/api/v1/vault/trash/"+pinned, nil, http.StatusConflict, &refused)
	if refused.Error.Code != string(domain.ErrEvidenceImmutable) || !strings.Contains(refused.Error.Message, "render evidence") {
		t.Fatalf("error = %+v", refused.Error)
	}
	if n := h.listedItemCount(); n != 2 {
		t.Fatalf("item_count after a purge that kept the evidence = %d, want 2: the evidence is still in the trash", n)
	}
	if got := h.collectionEvents(); len(got) != 0 {
		t.Fatalf("collection events = %v, want none", got)
	}
	var trash apitypes.ListTrashResponse
	h.call(http.MethodGet, "/api/v1/vault/trash", nil, http.StatusOK, &trash)
	if trash.Total != 1 || trash.Items[0].ID != pinned {
		t.Fatalf("trash = %+v", trash)
	}
}
