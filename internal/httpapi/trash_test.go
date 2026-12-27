package httpapi_test

import (
	"bytes"
	"encoding/json"
	"image/color"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

const trashToken = "test-token"

// trashHTTP is a real temporary library with an index, reached only through the HTTP routes.
type trashHTTP struct {
	t      *testing.T
	srv    *httpapi.Server
	vault  *ingest.Service
	dir    string
	events <-chan domain.Event

	objects, bronze, loose, alone, sparks apitypes.CollectionDTO
	// a1, a2 lie in bronze; a3 in objects and loose; a4 in loose; a5 in nothing.
	a1, a2, a3, a4, a5 apitypes.AssetDTO
}

func newTrashHTTP(t *testing.T) *trashHTTP {
	t.Helper()
	ctx := t.Context()
	dir := t.TempDir()
	hub := events.NewHub(1024)
	vault, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(dir, "vault"), EventHub: hub, Workers: 1})
	if err != nil {
		t.Fatalf("ingest.NewService: %v", err)
	}
	t.Cleanup(func() { _ = vault.Close() })
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: vault, Events: hub})
	h := &trashHTTP{t: t, srv: httpapi.NewServer(core, httpapi.Options{DataDir: dir, APIToken: trashToken, VaultService: vault, EventHub: hub}), vault: vault, dir: dir}

	h.objects = h.folder("Objects", "")
	h.bronze = h.folder("Bronze", h.objects.ID)
	h.loose = h.folder("Loose", "")
	h.alone = h.folder("Alone", "")
	h.sparks = h.smart("Sparks", "stage:spark")
	h.a1 = h.png("a1", color.RGBA{200, 80, 40, 255}, h.bronze.ID)
	h.a2 = h.png("a2", color.RGBA{40, 200, 80, 255}, h.bronze.ID)
	h.a3 = h.png("a3", color.RGBA{80, 40, 200, 255}, h.objects.ID)
	h.file(h.a3.ID, h.loose.ID)
	h.a4 = h.png("a4", color.RGBA{10, 20, 30, 255}, h.loose.ID)
	h.a5 = h.png("a5", color.RGBA{250, 250, 250, 255}, "")
	// A thought, so there is a document too.
	h.a5 = h.png("a5b", color.RGBA{1, 2, 3, 255}, "")

	sub, err := hub.Subscribe(ctx, hub.LatestEventID())
	if err != nil {
		t.Fatalf("Subscribe: %v", err)
	}
	t.Cleanup(sub.Cancel)
	h.events = sub.Events
	h.drain()
	return h
}

func (h *trashHTTP) call(method, path string, body any, wantStatus int, out any) *httptest.ResponseRecorder {
	h.t.Helper()
	rec := doJSONReq(h.t, h.srv, method, path, trashToken, body)
	if rec.Code != wantStatus {
		h.t.Fatalf("%s %s = %d, want %d: %s", method, path, rec.Code, wantStatus, rec.Body.String())
	}
	if out != nil {
		if err := json.Unmarshal(rec.Body.Bytes(), out); err != nil {
			h.t.Fatalf("decode %s %s: %v: %s", method, path, err, rec.Body.String())
		}
	}
	return rec
}

func (h *trashHTTP) drain() {
	for {
		select {
		case <-h.events:
		default:
			return
		}
	}
}

// collectionEvents drains the queue and returns the data of each vault.collection event since.
func (h *trashHTTP) collectionEvents() []map[string]string {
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

func (h *trashHTTP) folder(name, parentID string) apitypes.CollectionDTO {
	h.t.Helper()
	body := map[string]any{"name": name, "kind": "folder"}
	if parentID != "" {
		body["parent_id"] = parentID
	}
	var col apitypes.CollectionDTO
	h.call(http.MethodPost, "/api/v1/vault/collections", body, http.StatusCreated, &col)
	return col
}

func (h *trashHTTP) smart(name, query string) apitypes.CollectionDTO {
	h.t.Helper()
	var col apitypes.CollectionDTO
	h.call(http.MethodPost, "/api/v1/vault/collections", map[string]any{"name": name, "kind": "smart", "query_expr": query}, http.StatusCreated, &col)
	return col
}

func (h *trashHTTP) file(assetID, collectionID string) {
	h.t.Helper()
	h.call(http.MethodPost, "/api/v1/vault/collections/"+collectionID+"/items", map[string]any{"asset_id": assetID}, http.StatusOK, nil)
}

// png ingests a picture of one colour through the upload route, so a real file lies on the disk.
func (h *trashHTTP) png(title string, c color.RGBA, collectionID string) apitypes.AssetDTO {
	h.t.Helper()
	return ingestPNGAsset(h.t, h.srv, trashToken, title, collectionID, c)
}

func (h *trashHTTP) getAsset(id string) apitypes.AssetDTO {
	h.t.Helper()
	var a apitypes.AssetDTO
	h.call(http.MethodGet, "/api/v1/vault/assets/"+id, nil, http.StatusOK, &a)
	return a
}

func (h *trashHTTP) getCollection(id string) apitypes.CollectionDTO {
	h.t.Helper()
	var c apitypes.CollectionDTO
	h.call(http.MethodGet, "/api/v1/vault/collections/"+id, nil, http.StatusOK, &c)
	return c
}

func (h *trashHTTP) listCollections() []apitypes.CollectionDTO {
	h.t.Helper()
	var res apitypes.ListCollectionsResponse
	h.call(http.MethodGet, "/api/v1/vault/collections", nil, http.StatusOK, &res)
	return res.Items
}

func (h *trashHTTP) trashList(query string) apitypes.ListTrashResponse {
	h.t.Helper()
	var res apitypes.ListTrashResponse
	h.call(http.MethodGet, "/api/v1/vault/trash"+query, nil, http.StatusOK, &res)
	return res
}

func (h *trashHTTP) putIn(body apitypes.TrashRequest) apitypes.TrashResponse {
	h.t.Helper()
	var res apitypes.TrashResponse
	h.call(http.MethodPost, "/api/v1/vault/trash", body, http.StatusOK, &res)
	// Times are kept to the millisecond, and the newest comes first. Nobody throws two things away within one.
	time.Sleep(2 * time.Millisecond)
	return res
}

func (h *trashHTTP) putBack(body apitypes.RestoreTrashRequest) apitypes.RestoreTrashResponse {
	h.t.Helper()
	var res apitypes.RestoreTrashResponse
	h.call(http.MethodPost, "/api/v1/vault/trash:restore", body, http.StatusOK, &res)
	return res
}

func (h *trashHTTP) undo(changeID string) apitypes.UndoChangeResponse {
	h.t.Helper()
	var res apitypes.UndoChangeResponse
	h.call(http.MethodPost, "/api/v1/changes:undo", map[string]any{"change_id": changeID}, http.StatusOK, &res)
	return res
}

func (h *trashHTTP) redo(changeID string) apitypes.ChangesRedoResponse {
	h.t.Helper()
	var res apitypes.ChangesRedoResponse
	h.call(http.MethodPost, "/api/v1/changes:redo", map[string]any{"change_id": changeID}, http.StatusOK, &res)
	return res
}

func (h *trashHTTP) listAssets(query string) []apitypes.AssetDTO {
	h.t.Helper()
	var res apitypes.ListAssetsResponse
	h.call(http.MethodGet, "/api/v1/vault/assets?"+query, nil, http.StatusOK, &res)
	return res.Items
}

func (h *trashHTTP) hits(query string) int {
	h.t.Helper()
	var res apitypes.ListAssetsResponse
	h.call(http.MethodGet, "/api/v1/vault/assets?"+query, nil, http.StatusOK, &res)
	return res.Total
}

func (h *trashHTTP) blobPath(sha string) string {
	p, _ := h.vault.CAS().ObjectPath(sha)
	return p
}

func idsOf(cols []apitypes.CollectionDTO) []string {
	out := make([]string, len(cols))
	for i, c := range cols {
		out[i] = c.ID
	}
	return out
}

func itemIDs(c apitypes.CollectionDTO) []string {
	out := make([]string, len(c.Items))
	for i, it := range c.Items {
		out[i] = it.AssetID
	}
	return out
}

func sorted(ss []string) []string {
	out := slices.Clone(ss)
	slices.Sort(out)
	return out
}

// 1. Every row of the table in design.md.
func TestTrashTableRowsOverHTTP(t *testing.T) {
	h := newTrashHTTP(t)
	if res := h.putIn(apitypes.TrashRequest{AssetIDs: []string{h.a5.ID}}); len(res.AssetIDs) != 1 || res.ChangeID == "" {
		t.Fatalf("asset alone = %+v", res)
	}
	// A subfolder that goes to the trash on its own first stays an entry of its own.
	subAlone := h.folder("Early", h.objects.ID)
	h.putIn(apitypes.TrashRequest{FolderIDs: []string{subAlone.ID}})
	h.drain()

	// Objects with its assets: bronze goes along, a3 lies in loose as well and stays.
	res := h.putIn(apitypes.TrashRequest{FolderIDs: []string{h.objects.ID}, WithAssets: true})
	if !reflect.DeepEqual(res.FolderIDs, []string{h.objects.ID, h.bronze.ID}) || !reflect.DeepEqual(res.AssetIDs, []string{h.a1.ID, h.a2.ID}) || res.KeptAssets != 1 {
		t.Fatalf("folder with assets = %+v", res)
	}
	// Every row of the group carries the same instant and the root's ID; the root carries its own.
	var rows []struct {
		ID        string `json:"id"`
		DeletedAt string `json:"deleted_at"`
		TrashRoot string `json:"trash_root"`
	}
	for _, q := range []string{
		`SELECT id,deleted_at,trash_root FROM collections WHERE id IN (?,?)`,
	} {
		r, err := h.vault.Store().DB().Query(q, h.objects.ID, h.bronze.ID)
		if err != nil {
			t.Fatal(err)
		}
		for r.Next() {
			var row struct {
				ID        string `json:"id"`
				DeletedAt string `json:"deleted_at"`
				TrashRoot string `json:"trash_root"`
			}
			if err := r.Scan(&row.ID, &row.DeletedAt, &row.TrashRoot); err != nil {
				t.Fatal(err)
			}
			rows = append(rows, row)
		}
		r.Close()
	}
	r, _ := h.vault.Store().DB().Query(`SELECT id,deleted_at,trash_root FROM assets WHERE id IN (?,?)`, h.a1.ID, h.a2.ID)
	for r.Next() {
		var row struct {
			ID        string `json:"id"`
			DeletedAt string `json:"deleted_at"`
			TrashRoot string `json:"trash_root"`
		}
		if err := r.Scan(&row.ID, &row.DeletedAt, &row.TrashRoot); err != nil {
			t.Fatal(err)
		}
		rows = append(rows, row)
	}
	r.Close()
	if len(rows) != 4 {
		t.Fatalf("rows = %+v", rows)
	}
	instants := map[string]bool{}
	for _, row := range rows {
		instants[row.DeletedAt] = true
		want := h.objects.ID
		if row.ID == h.objects.ID {
			want = row.ID
		}
		if row.TrashRoot != want {
			t.Fatalf("row %s: trash_root = %q, want %q", row.ID, row.TrashRoot, want)
		}
	}
	if len(instants) != 1 {
		t.Fatalf("the group went at different instants: %+v", rows)
	}

	// The trash lists the entries on their own; the inside of a folder is asked for separately.
	list := h.trashList("")
	if list.EntryCount != 3 || list.Total != 3 || len(list.Folders) != 2 || len(list.Items) != 1 {
		t.Fatalf("entries = %+v", list)
	}
	if list.Folders[0].ID != h.objects.ID || list.Folders[0].AssetCount != 2 || list.Folders[0].FolderCount != 1 || list.Folders[0].ParentPath != "" {
		t.Fatalf("objects in the trash = %+v", list.Folders[0])
	}
	if list.AssetCount != 3 || list.FolderCount != 3 || list.FreesBytes != h.a1.Blob.Size+h.a2.Blob.Size+h.a5.Blob.Size {
		t.Fatalf("whole trash = %+v", list)
	}
	// Right inside Objects lies only Bronze; the two assets are one step further in.
	if inside := h.trashList("?in=" + h.objects.ID); inside.Total != 1 || len(inside.Folders) != 1 || inside.Folders[0].AssetCount != 2 || len(inside.Items) != 0 || inside.EntryCount != 3 {
		t.Fatalf("inside objects = %+v", inside)
	}
	inside := h.trashList("?in=" + h.bronze.ID)
	if inside.Total != 2 || len(inside.Folders) != 0 || len(inside.Items) != 2 || inside.EntryCount != 3 {
		t.Fatalf("inside bronze = %+v", inside)
	}
	for _, it := range inside.Items {
		if len(it.From) == 0 || it.From[0].Live || it.Asset.ID != it.ID || it.Asset.ContentURL == "" {
			t.Fatalf("item inside = %+v", it)
		}
	}
	// Retention is nil unless clearing is switched on.
	if list.Items[0].RetentionDaysLeft != nil || list.AutoClearDays != 0 {
		t.Fatalf("retention = %v with clearing off", list.Items[0].RetentionDaysLeft)
	}
	// The events name what went.
	ops := map[string]int{}
	for _, ev := range h.collectionEvents() {
		ops[ev["op"]+"/"+ev["id"]]++
	}
	if ops["trashed/"+h.objects.ID] != 1 || ops["trashed/"+h.bronze.ID] != 1 {
		t.Fatalf("events = %v", ops)
	}
	// keep_subfolders: they move up and stay.
	other := h.folder("Keep", "")
	child := h.folder("KeepChild", other.ID)
	h.putIn(apitypes.TrashRequest{FolderIDs: []string{other.ID}, KeepSubfolders: true})
	if got := h.getCollection(child.ID).ParentID; got != "" {
		t.Fatalf("child kept = parent %q, want top level", got)
	}
	if list := h.trashList(""); list.FolderCount != 4 {
		t.Fatalf("folders in the trash = %d, want 4 (Objects, Bronze, Early, Keep)", list.FolderCount)
	}
}

// 2. Put back: parent in use, in the trash, deleted for good; asset whose folder is in the trash; into; all.
func TestRestoreOverHTTP(t *testing.T) {
	h := newTrashHTTP(t)
	// Parent in use: bronze comes back under objects, a1 with it, filed as before.
	h.putIn(apitypes.TrashRequest{FolderIDs: []string{h.bronze.ID}, WithAssets: true})
	h.drain()
	res := h.putBack(apitypes.RestoreTrashRequest{FolderIDs: []string{h.bronze.ID}})
	if !reflect.DeepEqual(res.RestoredFolders, []string{h.bronze.ID}) || !reflect.DeepEqual(res.RestoredIDs, []string{h.a1.ID, h.a2.ID}) {
		t.Fatalf("restore = %+v", res)
	}
	if got := h.getCollection(h.bronze.ID); got.ParentID != h.objects.ID || !reflect.DeepEqual(itemIDs(got), []string{h.a1.ID, h.a2.ID}) {
		t.Fatalf("bronze back = %+v", got)
	}
	if got := h.getAsset(h.a1.ID).CollectionIDs; !reflect.DeepEqual(got, []string{h.bronze.ID}) {
		t.Fatalf("a1 folders = %v", got)
	}
	if evs := h.collectionEvents(); len(evs) != 1 || evs[0]["op"] != "restored" || evs[0]["id"] != h.bronze.ID {
		t.Fatalf("events = %v", evs)
	}

	// Parent in the trash: the subfolder comes back under the nearest ancestor in use.
	h.putIn(apitypes.TrashRequest{FolderIDs: []string{h.objects.ID}})
	h.putIn(apitypes.TrashRequest{FolderIDs: []string{h.bronze.ID}})
	h.drain()
	h.putBack(apitypes.RestoreTrashRequest{FolderIDs: []string{h.bronze.ID}})
	if got := h.getCollection(h.bronze.ID).ParentID; got != "" {
		t.Fatalf("bronze back with its parent in the trash = under %q, want the top level", got)
	}

	// Parent deleted for good: the top level.
	h.putIn(apitypes.TrashRequest{FolderIDs: []string{h.bronze.ID}})
	var empty apitypes.EmptyTrashResponse
	h.call(http.MethodDelete, "/api/v1/vault/trash/"+h.objects.ID, nil, http.StatusOK, &empty)
	if empty.Deleted != h.objects.ID || empty.FolderCount != 1 {
		t.Fatalf("purge objects = %+v", empty)
	}
	h.putBack(apitypes.RestoreTrashRequest{FolderIDs: []string{h.bronze.ID}})
	if got := h.getCollection(h.bronze.ID).ParentID; got != "" {
		t.Fatalf("bronze back with its parent gone = under %q, want the top level", got)
	}

	// An asset whose folder is in the trash comes back, without that folder.
	h.putIn(apitypes.TrashRequest{FolderIDs: []string{h.loose.ID}})
	h.putIn(apitypes.TrashRequest{AssetIDs: []string{h.a3.ID}})
	h.drain()
	h.putBack(apitypes.RestoreTrashRequest{AssetIDs: []string{h.a3.ID}})
	if got := h.getAsset(h.a3.ID).CollectionIDs; len(got) != 0 {
		t.Fatalf("a3 folders = %v, want none while loose is in the trash", got)
	}
	h.putBack(apitypes.RestoreTrashRequest{FolderIDs: []string{h.loose.ID}})
	if got := h.getAsset(h.a3.ID).CollectionIDs; !reflect.DeepEqual(got, []string{h.loose.ID}) {
		t.Fatalf("a3 folders after loose came back = %v", got)
	}

	// into: the assets are filed there as well, and the folders go under it.
	target := h.folder("Target", "")
	h.putIn(apitypes.TrashRequest{AssetIDs: []string{h.a3.ID, h.a5.ID}, FolderIDs: []string{h.bronze.ID}})
	h.drain()
	res = h.putBack(apitypes.RestoreTrashRequest{AssetIDs: []string{h.a3.ID, h.a5.ID}, FolderIDs: []string{h.bronze.ID}, Into: target.ID})
	if res.RestoredCount != 2 || !reflect.DeepEqual(res.RestoredFolders, []string{h.bronze.ID}) {
		t.Fatalf("restore into = %+v", res)
	}
	if got := h.getAsset(h.a5.ID).CollectionIDs; !reflect.DeepEqual(got, []string{target.ID}) {
		t.Fatalf("a5 folders = %v, want the target", got)
	}
	if got := h.getAsset(h.a3.ID).CollectionIDs; !reflect.DeepEqual(sorted(got), sorted([]string{h.loose.ID, target.ID})) {
		t.Fatalf("a3 folders = %v, want its old one and the target", got)
	}
	if got := h.getCollection(h.bronze.ID).ParentID; got != target.ID {
		t.Fatalf("bronze under = %q, want the target", got)
	}
	// A smart folder cannot take things.
	h.putIn(apitypes.TrashRequest{AssetIDs: []string{h.a5.ID}})
	h.call(http.MethodPost, "/api/v1/vault/trash:restore", apitypes.RestoreTrashRequest{AssetIDs: []string{h.a5.ID}, Into: h.sparks.ID}, http.StatusBadRequest, nil)

	// all: everything that lies there comes back.
	h.putIn(apitypes.TrashRequest{FolderIDs: []string{h.loose.ID}, WithAssets: true})
	h.putIn(apitypes.TrashRequest{AssetIDs: []string{h.a4.ID}})
	h.drain()
	if before := h.trashList(""); before.EntryCount == 0 {
		t.Fatal("nothing in the trash to put back with all")
	}
	res = h.putBack(apitypes.RestoreTrashRequest{All: true})
	if list := h.trashList(""); list.EntryCount != 0 || res.RestoredCount == 0 {
		t.Fatalf("after all: trash = %+v, restored = %+v", list, res)
	}
	for _, id := range []string{h.a1.ID, h.a2.ID, h.a3.ID, h.a4.ID, h.a5.ID} {
		h.getAsset(id)
	}
	// Objects was deleted for good above, so it stays gone; everything else is back.
	for _, id := range []string{h.bronze.ID, h.loose.ID, h.alone.ID} {
		h.getCollection(id)
	}
	if list := h.trashList(""); list.EntryCount != 0 {
		t.Fatalf("trash after all = %+v", list)
	}
}

// 3. Undo and redo of put in, put back and put back into; undo after somebody else changed the asset.
func TestTrashUndoRedoOverHTTP(t *testing.T) {
	h := newTrashHTTP(t)
	// Put in: undo puts back, redo puts in.
	in := h.putIn(apitypes.TrashRequest{AssetIDs: []string{h.a5.ID}, FolderIDs: []string{h.bronze.ID}, WithAssets: true})
	h.drain()
	if u := h.undo(in.ChangeID); u.RestoredCount != 4 {
		t.Fatalf("undo put in = %+v, want the folder, two assets and the two moved up", u)
	}
	h.getAsset(h.a5.ID)
	h.getCollection(h.bronze.ID)
	if rd := h.redo(in.ChangeID); rd.RestoredCount != 4 {
		t.Fatalf("redo put in = %+v", rd)
	}
	h.call(http.MethodGet, "/api/v1/vault/assets/"+h.a5.ID, nil, http.StatusNotFound, nil)
	h.call(http.MethodGet, "/api/v1/vault/collections/"+h.bronze.ID, nil, http.StatusNotFound, nil)
	// Redo put the whole group back: the folder and what went with it lie in the trash again.
	if list := h.trashList("?in=" + h.bronze.ID); list.Total != 2 {
		t.Fatalf("bronze in the trash again = %+v", list)
	}

	// Put back: undo puts in again, redo puts back.
	back := h.putBack(apitypes.RestoreTrashRequest{FolderIDs: []string{h.bronze.ID}})
	h.drain()
	if u := h.undo(back.ChangeID); u.RestoredCount != 3 {
		t.Fatalf("undo put back = %+v", u)
	}
	h.call(http.MethodGet, "/api/v1/vault/collections/"+h.bronze.ID, nil, http.StatusNotFound, nil)
	if list := h.trashList("?in=" + h.bronze.ID); list.Total != 2 {
		t.Fatalf("bronze in the trash again = %+v", list)
	}
	if rd := h.redo(back.ChangeID); rd.RestoredCount != 3 {
		t.Fatalf("redo put back = %+v", rd)
	}
	h.getCollection(h.bronze.ID)
	h.getAsset(h.a1.ID)

	// Put back into: undo takes the membership away, redo gives it back.
	target := h.folder("Target", "")
	h.putIn(apitypes.TrashRequest{AssetIDs: []string{h.a5.ID}})
	h.drain()
	into := h.putBack(apitypes.RestoreTrashRequest{AssetIDs: []string{h.a5.ID}, Into: target.ID})
	if got := h.getAsset(h.a5.ID).CollectionIDs; !reflect.DeepEqual(got, []string{target.ID}) {
		t.Fatalf("a5 folders after into = %v", got)
	}
	// Undo of a put back puts in again, and takes the membership the step gave; redo gives both back.
	h.undo(into.ChangeID)
	h.call(http.MethodGet, "/api/v1/vault/assets/"+h.a5.ID, nil, http.StatusNotFound, nil)
	if n := h.hits("has:folder"); n != 5 {
		t.Fatalf("filed assets after undo of into = %d, want 5", n)
	}
	h.redo(into.ChangeID)
	if got := h.getAsset(h.a5.ID).CollectionIDs; !reflect.DeepEqual(got, []string{target.ID}) {
		t.Fatalf("a5 folders after redo of into = %v", got)
	}

	// Undo after somebody else changed the asset in between: it was put back by hand and renamed, so the step
	// leaves it alone.
	changed := h.putIn(apitypes.TrashRequest{AssetIDs: []string{h.a4.ID}})
	h.putBack(apitypes.RestoreTrashRequest{AssetIDs: []string{h.a4.ID}})
	var patched apitypes.AssetDTO
	h.call(http.MethodPatch, "/api/v1/vault/assets/"+h.a4.ID, map[string]any{"title": "Renamed by hand"}, http.StatusOK, &patched)
	h.drain()
	h.undo(changed.ChangeID)
	if got := h.getAsset(h.a4.ID); got.Title != "Renamed by hand" || len(got.CollectionIDs) != 1 {
		t.Fatalf("asset after undo that left it alone = %+v", got)
	}
	// Redo checks the state the step started from: the asset is in use again, so it goes to the trash.
	h.redo(changed.ChangeID)
	h.call(http.MethodGet, "/api/v1/vault/assets/"+h.a4.ID, nil, http.StatusNotFound, nil)
	var trashed apitypes.AssetDTO
	h.call(http.MethodGet, "/api/v1/vault/assets/"+h.a4.ID+"?trashed=1", nil, http.StatusOK, &trashed)
	if trashed.Title != "Renamed by hand" || !bytes.Contains([]byte(trashed.ContentURL), []byte("trashed=1")) {
		t.Fatalf("trashed asset = %+v", trashed)
	}
	// Each of its addresses opens, the one of the original without a variant included.
	for _, url := range []string{trashed.ContentURL, trashed.DisplayURL, trashed.PreviewURL, trashed.ThumbURL} {
		h.call(http.MethodGet, url, nil, http.StatusOK, nil)
	}
}

// 4. For good: two assets with one file; evidence; a folder that holds evidence; before; an import of the same
// content at the same time; the bytes in the answer against what the disk says.
func TestPurgeOverHTTP(t *testing.T) {
	h := newTrashHTTP(t)
	// Two assets with one file: the second is made over the same blob by hand, as an import of the same content does.
	twin, err := h.vault.Store().CreateAsset(t.Context(), domain.Asset{Title: "twin", SourceType: domain.SourceLocal, BlobSHA256: h.a1.BlobSHA256}, domain.BlobMeta{
		SHA256: h.a1.BlobSHA256, Size: h.a1.Blob.Size, MIME: h.a1.Blob.MIME, MediaKind: "image", Width: 16, Height: 16,
	})
	if err != nil {
		t.Fatal(err)
	}
	path := h.blobPath(h.a1.BlobSHA256)
	sizeBefore, _ := os.Stat(path)
	h.putIn(apitypes.TrashRequest{AssetIDs: []string{h.a1.ID, h.a2.ID, h.a3.ID}})
	h.drain()
	var res apitypes.EmptyTrashResponse
	h.call(http.MethodDelete, "/api/v1/vault/trash/"+h.a1.ID, nil, http.StatusOK, &res)
	if res.Deleted != h.a1.ID || res.AssetCount != 1 || res.FreedBytes != 0 || len(res.Kept) != 0 {
		t.Fatalf("purge one of two with one file = %+v, want nothing freed", res)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("the shared file went: %v", err)
	}
	h.call(http.MethodPost, "/api/v1/vault/assets:batch", map[string]any{"asset_ids": []string{twin.ID}, "delete": true}, http.StatusOK, nil)
	h.call(http.MethodDelete, "/api/v1/vault/trash/"+twin.ID, nil, http.StatusOK, &res)
	if res.AssetCount != 1 || res.FreedBytes != sizeBefore.Size() {
		t.Fatalf("purge the other = %+v, want the file's size freed", res)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("the file is still there: %v", err)
	}
	// The bytes in the answer are what the disk says.
	a2Path := h.blobPath(h.a2.BlobSHA256)
	a2Info, _ := os.Stat(a2Path)
	h.call(http.MethodDelete, "/api/v1/vault/trash/"+h.a2.ID, nil, http.StatusOK, &res)
	if res.FreedBytes != a2Info.Size() {
		t.Fatalf("freed = %d, disk says %d", res.FreedBytes, a2Info.Size())
	}
	if _, err := os.Stat(a2Path); !os.IsNotExist(err) {
		t.Fatalf("a2's file is still there: %v", err)
	}

	// Evidence stays and is named; a folder that holds it goes and the asset becomes an entry of its own.
	if _, err := h.vault.Store().DB().Exec(`INSERT INTO render_evidence(id,output_asset_id,solution_ref,role,locale,template_digest,variables_redacted_json,variables_digest,created_at)
		VALUES('ev_1',?,'sol','cover','en','t','{}','v','2026-01-01T00:00:00Z')`, h.a4.ID); err != nil {
		t.Fatal(err)
	}
	h.putIn(apitypes.TrashRequest{FolderIDs: []string{h.loose.ID}, WithAssets: true})
	h.drain()
	res = apitypes.EmptyTrashResponse{}
	h.call(http.MethodPost, "/api/v1/vault/trash:empty", apitypes.EmptyTrashRequest{FolderIDs: []string{h.loose.ID}}, http.StatusOK, &res)
	if res.Deleted != "" || res.FolderCount != 1 || len(res.Kept) != 1 || res.Kept[0].ID != h.a4.ID || res.Kept[0].Reason != "evidence" {
		t.Fatalf("empty a folder with evidence = %+v", res)
	}
	// a3 was put in earlier and never deleted for good, so it is an entry too; the folder is gone.
	list := h.trashList("")
	var ids []string
	for _, it := range list.Items {
		ids = append(ids, it.ID)
	}
	if !reflect.DeepEqual(sorted(ids), sorted([]string{h.a3.ID, h.a4.ID})) || len(list.Folders) != 0 || list.EntryCount != 2 {
		t.Fatalf("after: the evidence is an entry of its own = %+v", list)
	}
	h.call(http.MethodGet, "/api/v1/vault/assets/"+h.a4.ID+"?trashed=1", nil, http.StatusOK, nil)

	// before: what landed after the person looked stays. It is compared as a time, not as text.
	h.putIn(apitypes.TrashRequest{AssetIDs: []string{h.a5.ID}})
	seen := h.trashList("").Items[0].DeletedAt
	time.Sleep(2 * time.Millisecond)
	late := h.png("late", color.RGBA{9, 9, 9, 255}, "")
	h.putIn(apitypes.TrashRequest{AssetIDs: []string{late.ID}})
	// A text with a different shape but the same instant or earlier must count as seen.
	// The same instant written another way (an offset instead of Z) counts as seen: compared as times, not as text.
	seenAsTime, _ := time.Parse(time.RFC3339Nano, seen)
	before := seenAsTime.In(time.FixedZone("plus", 0)).Format("2006-01-02T15:04:05.000000000-00:00")
	if before == seen {
		t.Fatalf("the reshaped text is the same as the stored one: %s", before)
	}
	h.call(http.MethodPost, "/api/v1/vault/trash:empty", apitypes.EmptyTrashRequest{All: true, Before: before}, http.StatusOK, &res)
	// a3 and a5 were seen and went; the evidence stays and is named.
	if res.AssetCount != 2 || len(res.Kept) != 1 {
		t.Fatalf("empty all before = %+v", res)
	}
	list = h.trashList("")
	var left []string
	for _, it := range list.Items {
		left = append(left, it.ID)
	}
	if !reflect.DeepEqual(sorted(left), sorted([]string{h.a4.ID, late.ID})) {
		t.Fatalf("what stayed = %v, want the evidence and the late one", left)
	}
	h.call(http.MethodPost, "/api/v1/vault/trash:empty", apitypes.EmptyTrashRequest{All: true}, http.StatusBadRequest, nil)
}

// An import of the same content while the trash is being emptied never revives a file that is about to go. The
// lock in the ingest service keeps the two apart; run with -race.
func TestPurgeWhileImportingSameContentOverHTTP(t *testing.T) {
	for round := 0; round < 8; round++ {
		h := newTrashHTTP(t)
		c := color.RGBA{uint8(round), 120, 200, 255}
		a := h.png("same", c, "")
		h.putIn(apitypes.TrashRequest{AssetIDs: []string{a.ID}})
		h.drain()
		path := h.blobPath(a.BlobSHA256)
		done := make(chan struct{}, 2)
		go func() {
			defer func() { done <- struct{}{} }()
			var res apitypes.EmptyTrashResponse
			rec := doJSONReq(t, h.srv, http.MethodDelete, "/api/v1/vault/trash/"+a.ID, trashToken, nil)
			if rec.Code != http.StatusOK {
				t.Errorf("purge = %d: %s", rec.Code, rec.Body.String())
			}
			_ = json.Unmarshal(rec.Body.Bytes(), &res)
		}()
		go func() {
			defer func() { done <- struct{}{} }()
			h.png("same again", c, "")
		}()
		<-done
		<-done
		// Either the import won and the file is there with an asset in use, or the purge won and it is gone.
		_, statErr := os.Stat(path)
		var live int
		_ = h.vault.Store().DB().QueryRow(`SELECT COUNT(*) FROM assets WHERE blob_sha256=? AND deleted_at IS NULL`, a.BlobSHA256).Scan(&live)
		if (statErr == nil) != (live > 0) {
			t.Fatalf("round %d: file there = %v, assets in use with it = %d", round, statErr == nil, live)
		}
	}
}
