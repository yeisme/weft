package store_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"path/filepath"
	"reflect"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/store"
)

type folderFixture struct {
	st     *store.Store
	path   string
	assets []string // in folder order, which differs from creation order
	parent domain.Collection
	folder domain.Collection
	sub    domain.Collection
}

// newFolderFixture builds parent > folder > sub, with three assets filed in folder.
func newFolderFixture(t *testing.T) folderFixture {
	t.Helper()
	ctx := context.Background()
	f := folderFixture{path: filepath.Join(t.TempDir(), "weft.db")}
	st, err := store.Open(ctx, f.path)
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	f.st = st

	ids := make([]string, 3)
	for i, hex := range []string{"a", "b", "c"} {
		a, err := st.CreateAsset(ctx, domain.Asset{Title: "asset " + hex, SourceType: domain.SourceCLI}, sampleBlob(hex))
		if err != nil {
			t.Fatalf("CreateAsset: %v", err)
		}
		ids[i] = a.ID
	}
	f.assets = []string{ids[2], ids[0], ids[1]}

	f.parent = mustCreateFolder(t, st, domain.Collection{Name: "Parent"})
	f.folder = mustCreateFolder(t, st, domain.Collection{Name: "Folder", ParentID: f.parent.ID, Icon: "star", Color: "#C45B3A"})
	for i, id := range f.assets {
		if err := st.UpsertCollectionItem(ctx, domain.CollectionItem{CollectionID: f.folder.ID, AssetID: id, Position: float64(i) + 0.5}); err != nil {
			t.Fatalf("UpsertCollectionItem: %v", err)
		}
	}
	f.sub = mustCreateFolder(t, st, domain.Collection{Name: "Sub", ParentID: f.folder.ID})
	f.folder = mustGetFolder(t, st, f.folder.ID)
	return f
}

func mustCreateFolder(t *testing.T, st *store.Store, col domain.Collection) domain.Collection {
	t.Helper()
	created, err := st.CreateCollection(context.Background(), col)
	if err != nil {
		t.Fatalf("CreateCollection %q: %v", col.Name, err)
	}
	return created
}

func mustGetFolder(t *testing.T, st *store.Store, id string) domain.Collection {
	t.Helper()
	col, err := st.GetCollection(context.Background(), id)
	if err != nil {
		t.Fatalf("GetCollection %s: %v", id, err)
	}
	return col
}

func itemIDs(col domain.Collection) []string {
	ids := make([]string, len(col.Items))
	for i, it := range col.Items {
		ids[i] = it.AssetID
	}
	return ids
}

func listedIDs(t *testing.T, st *store.Store) []string {
	t.Helper()
	cols, err := st.ListCollections(context.Background(), "")
	if err != nil {
		t.Fatalf("ListCollections: %v", err)
	}
	ids := make([]string, len(cols))
	for i, c := range cols {
		ids[i] = c.ID
	}
	return ids
}

func TestDeleteFolderUndoRestoresMembersOrderAndSubfolder(t *testing.T) {
	ctx := context.Background()
	f := newFolderFixture(t)
	orderBefore := listedIDs(t, f.st)

	if err := f.st.DeleteCollection(ctx, f.folder.ID, 0); err != nil {
		t.Fatalf("DeleteCollection: %v", err)
	}
	if got := mustGetFolder(t, f.st, f.sub.ID).ParentID; got != f.parent.ID {
		t.Fatalf("sub parent after delete = %q, want the grandparent %q", got, f.parent.ID)
	}

	_, restored, err := f.st.UndoChange(ctx, "")
	if err != nil {
		t.Fatalf("UndoChange: %v", err)
	}
	// The folder keeps its row in the trash, memberships included, so the step names the folder and the
	// subfolder that moved up, not the members.
	if want := []string{f.folder.ID, f.sub.ID}; !reflect.DeepEqual(restored, want) {
		t.Fatalf("restored = %v, want %v", restored, want)
	}

	got, want := mustGetFolder(t, f.st, f.folder.ID), f.folder
	if got.Kind != want.Kind || got.Name != want.Name || got.ParentID != want.ParentID || got.Icon != want.Icon || got.Color != want.Color {
		t.Fatalf("restored folder = %+v, want %+v", got, want)
	}
	if !got.CreatedAt.Equal(want.CreatedAt) {
		t.Fatalf("created_at = %v, want %v", got.CreatedAt, want.CreatedAt)
	}
	if got.Revision != want.Revision+2 {
		t.Fatalf("revision = %d, want %d: going to the trash and coming back are two writes", got.Revision, want.Revision+2)
	}
	if !reflect.DeepEqual(got.Items, want.Items) {
		t.Fatalf("items = %+v, want %+v", got.Items, want.Items)
	}
	if got := mustGetFolder(t, f.st, f.sub.ID).ParentID; got != f.folder.ID {
		t.Fatalf("sub parent after undo = %q, want %q", got, f.folder.ID)
	}
	if got := listedIDs(t, f.st); !reflect.DeepEqual(got, orderBefore) {
		t.Fatalf("list order = %v, want %v", got, orderBefore)
	}
}

func mustDeleteFolder(t *testing.T, st *store.Store, id string) string {
	t.Helper()
	changeID, err := st.DeleteCollectionWithUndo(context.Background(), id, 0, "user")
	if err != nil || changeID == "" {
		t.Fatalf("DeleteCollectionWithUndo %s = (%q, %v)", id, changeID, err)
	}
	return changeID
}

func mustUndo(t *testing.T, st *store.Store, changeID string) []string {
	t.Helper()
	_, restored, err := st.UndoChange(context.Background(), changeID)
	if err != nil {
		t.Fatalf("UndoChange %s: %v", changeID, err)
	}
	return restored
}

func mustMoveFolder(t *testing.T, st *store.Store, id, parentID string) {
	t.Helper()
	if _, err := st.UpdateCollection(context.Background(), id, 0, kernel.UpdateCollectionPatch{ParentID: &parentID}); err != nil {
		t.Fatalf("move %s under %q: %v", id, parentID, err)
	}
}

func wantCode(t *testing.T, err error, code domain.ErrorCode) {
	t.Helper()
	var apiErr *domain.APIError
	if !errors.As(err, &apiErr) || apiErr.Code != code {
		t.Fatalf("err = %v, want code %s", err, code)
	}
}

func changeByID(t *testing.T, st *store.Store, id string) domain.ChangeLogEntry {
	t.Helper()
	changes, err := st.ListChanges(context.Background(), 0)
	if err != nil {
		t.Fatalf("ListChanges: %v", err)
	}
	for _, c := range changes {
		if c.ID == id {
			return c
		}
	}
	t.Fatalf("change %s not found", id)
	return domain.ChangeLogEntry{}
}

func TestDeleteFolderRecordsSnapshot(t *testing.T) {
	ctx := context.Background()
	f := newFolderFixture(t)

	// A stale revision deletes and records nothing.
	_, err := f.st.DeleteCollectionWithUndo(ctx, f.folder.ID, f.folder.Revision+1, "user")
	wantCode(t, err, domain.ErrRevisionConflict)
	if changes, err := f.st.ListChanges(ctx, 0); err != nil || len(changes) != 0 {
		t.Fatalf("changes after refused delete = (%+v, %v)", changes, err)
	}

	changeID, err := f.st.DeleteCollectionWithUndo(ctx, f.folder.ID, f.folder.Revision, "mcp")
	if err != nil {
		t.Fatalf("DeleteCollectionWithUndo: %v", err)
	}
	entry := changeByID(t, f.st, changeID)
	// A deletion is a trash step now: the folder and the subfolder that moved up, each with its state before and after.
	if entry.EntityKind != "trash" || entry.Actor != "mcp" || entry.Summary != "Deleted folder Folder" || entry.AffectedCount != 2 || entry.Undone {
		t.Fatalf("change = %+v", entry)
	}
	var payload struct {
		Rows []struct {
			Kind   string `json:"kind"`
			ID     string `json:"id"`
			Before struct {
				DeletedAt string `json:"deleted_at"`
				ParentID  string `json:"parent_id"`
			} `json:"before"`
			After struct {
				DeletedAt string `json:"deleted_at"`
				TrashRoot string `json:"trash_root"`
				ParentID  string `json:"parent_id"`
			} `json:"after"`
		} `json:"rows"`
	}
	if err := json.Unmarshal([]byte(entry.UndoPayloadJSON), &payload); err != nil || len(payload.Rows) != 2 {
		t.Fatalf("payload = %q: %v", entry.UndoPayloadJSON, err)
	}
	folder, sub := payload.Rows[0], payload.Rows[1]
	if folder.ID != f.folder.ID || folder.After.DeletedAt == "" || folder.After.TrashRoot != f.folder.ID || folder.After.ParentID != f.parent.ID {
		t.Fatalf("folder row = %+v", folder)
	}
	if sub.ID != f.sub.ID || sub.After.DeletedAt != "" || sub.Before.ParentID != f.folder.ID || sub.After.ParentID != f.parent.ID {
		t.Fatalf("subfolder row = %+v", sub)
	}
	if col, err := f.st.GetCollectionInTrash(ctx, f.folder.ID); err != nil || col.DeletedAt == nil || !reflect.DeepEqual(itemIDs(col), f.assets) {
		t.Fatalf("folder in the trash = (%+v, %v), want its three members kept", col, err)
	}

	_, err = f.st.DeleteCollectionWithUndo(ctx, f.folder.ID, 0, "user")
	wantCode(t, err, domain.ErrNotFound)
}

func TestDeleteFolderUndoLeavesMovedSubfolder(t *testing.T) {
	f := newFolderFixture(t)
	stays := mustCreateFolder(t, f.st, domain.Collection{Name: "Stays", ParentID: f.folder.ID})
	elsewhere := mustCreateFolder(t, f.st, domain.Collection{Name: "Elsewhere"})

	changeID := mustDeleteFolder(t, f.st, f.folder.ID)
	mustMoveFolder(t, f.st, f.sub.ID, elsewhere.ID)
	restored := mustUndo(t, f.st, changeID)

	if len(restored) != 2 {
		t.Fatalf("restored = %v, want the folder and the subfolder it named", restored)
	}
	if got := mustGetFolder(t, f.st, f.sub.ID).ParentID; got != elsewhere.ID {
		t.Fatalf("moved subfolder parent = %q, want %q", got, elsewhere.ID)
	}
	if got := mustGetFolder(t, f.st, stays.ID).ParentID; got != f.folder.ID {
		t.Fatalf("untouched subfolder parent = %q, want %q", got, f.folder.ID)
	}
}

func TestDeleteFolderUndoReturnsToRootWhenParentGone(t *testing.T) {
	f := newFolderFixture(t)
	changeID := mustDeleteFolder(t, f.st, f.folder.ID)
	mustDeleteFolder(t, f.st, f.parent.ID) // moves sub from parent to the root
	mustUndo(t, f.st, changeID)

	got := mustGetFolder(t, f.st, f.folder.ID)
	if got.ParentID != "" || !reflect.DeepEqual(itemIDs(got), f.assets) {
		t.Fatalf("restored folder parent = %q items = %v", got.ParentID, itemIDs(got))
	}
	// Sub is no longer where the first deletion put it, so it stays.
	if got := mustGetFolder(t, f.st, f.sub.ID).ParentID; got != "" {
		t.Fatalf("sub parent = %q, want root", got)
	}
}

func TestDeleteNestedFoldersUndoInReverseRestoresTree(t *testing.T) {
	f := newFolderFixture(t)
	first := mustDeleteFolder(t, f.st, f.folder.ID)
	second := mustDeleteFolder(t, f.st, f.parent.ID)
	mustUndo(t, f.st, second)
	mustUndo(t, f.st, first)

	for id, want := range map[string]string{f.parent.ID: "", f.folder.ID: f.parent.ID, f.sub.ID: f.folder.ID} {
		if got := mustGetFolder(t, f.st, id).ParentID; got != want {
			t.Fatalf("parent of %s = %q, want %q", id, got, want)
		}
	}
}

func TestDeleteFolderUndoKeepsTrashedMemberAndSkipsPurged(t *testing.T) {
	ctx := context.Background()
	f := newFolderFixture(t)
	trashed, purged, live := f.assets[0], f.assets[1], f.assets[2]
	for _, id := range []string{trashed, purged} {
		if err := f.st.DeleteAsset(ctx, id, 0); err != nil {
			t.Fatalf("DeleteAsset: %v", err)
		}
	}
	changeID := mustDeleteFolder(t, f.st, f.folder.ID)
	if _, err := f.st.PurgeTrashItem(ctx, purged); err != nil {
		t.Fatalf("PurgeTrashItem: %v", err)
	}

	if restored, want := mustUndo(t, f.st, changeID), []string{f.folder.ID, f.sub.ID}; !reflect.DeepEqual(restored, want) {
		t.Fatalf("restored = %v, want %v", restored, want)
	}
	// A folder in use lists only the members in use; the trashed one keeps its row until it comes back.
	if got := itemIDs(mustGetFolder(t, f.st, f.folder.ID)); !reflect.DeepEqual(got, []string{live}) {
		t.Fatalf("members = %v", got)
	}
	if n := rowCount(t, f.st, `SELECT COUNT(*) FROM collection_items WHERE collection_id=? AND asset_id=?`, f.folder.ID, trashed); n != 1 {
		t.Fatalf("membership rows for the trashed member = %d, want 1", n)
	}
	if _, err := f.st.RestoreTrash(ctx, store.RestoreSpec{AssetIDs: []string{trashed}}); err != nil {
		t.Fatalf("RestoreTrash: %v", err)
	}
	if a, err := f.st.GetAsset(ctx, trashed); err != nil || !reflect.DeepEqual(a.CollectionIDs, []string{f.folder.ID}) {
		t.Fatalf("restored asset folders = (%v, %v)", a.CollectionIDs, err)
	}
}

func TestDeleteSmartFolderUndo(t *testing.T) {
	ctx := context.Background()
	f := newFolderFixture(t)
	smart := mustCreateFolder(t, f.st, domain.Collection{Kind: domain.CollectionSmart, Name: "Sparks", QueryExpr: "stage:spark", Icon: "bolt", Color: "#2563EB"})

	changeID := mustDeleteFolder(t, f.st, smart.ID)
	if got := changeByID(t, f.st, changeID).Summary; got != "Deleted smart folder Sparks" {
		t.Fatalf("summary = %q", got)
	}
	if restored := mustUndo(t, f.st, changeID); !reflect.DeepEqual(restored, []string{smart.ID}) {
		t.Fatalf("restored = %v", restored)
	}
	got, err := f.st.GetCollection(ctx, smart.ID)
	if err != nil {
		t.Fatalf("GetCollection: %v", err)
	}
	if got.Kind != smart.Kind || got.Name != smart.Name || got.QueryExpr != smart.QueryExpr || got.Icon != smart.Icon || got.Color != smart.Color ||
		!got.CreatedAt.Equal(smart.CreatedAt) || got.Revision != smart.Revision+2 {
		t.Fatalf("restored smart folder = %+v, want %+v", got, smart)
	}
}

// Seeded smart folders have millisecond timestamps that can end in zero. Lists compare the
// text, so undo must write the same text back for the folder to keep its place.
func TestDeleteSeededSmartFolderUndoKeepsPlace(t *testing.T) {
	f := newFolderFixture(t)
	db, err := sql.Open("sqlite", f.path)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	defer db.Close()
	if _, err := db.Exec(`UPDATE collections SET created_at='2026-01-02T03:04:05.120Z' WHERE kind='smart'`); err != nil {
		t.Fatalf("set created_at: %v", err)
	}
	before := listedIDs(t, f.st)

	mustUndo(t, f.st, mustDeleteFolder(t, f.st, before[0]))

	if got := listedIDs(t, f.st); !reflect.DeepEqual(got, before) {
		t.Fatalf("list order = %v, want %v", got, before)
	}
}

func TestDeleteFolderUndoRedoUndo(t *testing.T) {
	ctx := context.Background()
	f := newFolderFixture(t)
	changeID := mustDeleteFolder(t, f.st, f.folder.ID)
	mustUndo(t, f.st, changeID)

	// The creator keeps working on the folder before pressing redo.
	name := "Renamed"
	if _, err := f.st.UpdateCollection(ctx, f.folder.ID, 0, kernel.UpdateCollectionPatch{Name: &name}); err != nil {
		t.Fatalf("rename: %v", err)
	}
	extra, err := f.st.CreateAsset(ctx, domain.Asset{Title: "asset d", SourceType: domain.SourceCLI}, sampleBlob("d"))
	if err != nil {
		t.Fatalf("CreateAsset: %v", err)
	}
	if err := f.st.UpsertCollectionItem(ctx, domain.CollectionItem{CollectionID: f.folder.ID, AssetID: extra.ID, Position: 9}); err != nil {
		t.Fatalf("UpsertCollectionItem: %v", err)
	}
	mustMoveFolder(t, f.st, f.sub.ID, "")
	added := mustCreateFolder(t, f.st, domain.Collection{Name: "Added", ParentID: f.folder.ID})
	beforeRedo := mustGetFolder(t, f.st, f.folder.ID)

	redoneID, removed, err := f.st.RedoChange(ctx, changeID)
	if err != nil || redoneID != changeID {
		t.Fatalf("RedoChange = (%q, %v)", redoneID, err)
	}
	// The subfolder had moved on and was left alone; the one made since moved up, as the step did the first time.
	if want := []string{f.folder.ID, added.ID}; !reflect.DeepEqual(removed, want) {
		t.Fatalf("removed = %v, want %v", removed, want)
	}
	_, err = f.st.GetCollection(ctx, f.folder.ID)
	wantCode(t, err, domain.ErrNotFound)
	// It moved up, so it is in use under the grandparent.
	if got := mustGetFolder(t, f.st, added.ID).ParentID; got != f.parent.ID {
		t.Fatalf("added subfolder parent after redo = %q, want %q", got, f.parent.ID)
	}
	if changeByID(t, f.st, changeID).Undone {
		t.Fatal("redone change still marked undone")
	}

	mustUndo(t, f.st, changeID)
	got := mustGetFolder(t, f.st, f.folder.ID)
	if got.Name != name || !reflect.DeepEqual(got.Items, beforeRedo.Items) || got.Revision != beforeRedo.Revision+2 {
		t.Fatalf("after second undo = %+v, want %+v", got, beforeRedo)
	}
	if got := mustGetFolder(t, f.st, added.ID).ParentID; got != f.folder.ID {
		t.Fatalf("added subfolder parent after second undo = %q", got)
	}
	if got := mustGetFolder(t, f.st, f.folder.ID); len(got.Items) != 4 {
		t.Fatalf("members after second undo = %v, want the four the folder had before redo", itemIDs(got))
	}
	if got := mustGetFolder(t, f.st, f.sub.ID).ParentID; got != "" {
		t.Fatalf("sub moved out before redo, parent = %q, want root", got)
	}
}

func TestDeleteFolderRedoWhenAlreadyDeleted(t *testing.T) {
	f := newFolderFixture(t)
	changeID := mustDeleteFolder(t, f.st, f.folder.ID)
	mustUndo(t, f.st, changeID)
	mustDeleteFolder(t, f.st, f.folder.ID)

	// The second deletion is the newer state of the folder, so the first step's redo leaves it alone.
	if _, _, err := f.st.RedoChange(context.Background(), changeID); err != nil {
		t.Fatalf("RedoChange: %v", err)
	}
	if _, err := f.st.GetCollection(context.Background(), f.folder.ID); err == nil {
		t.Fatal("redone first deletion took the folder out of the trash")
	}
	if changeByID(t, f.st, changeID).Undone {
		t.Fatal("redo marked the change as still undone")
	}
}

func TestDeleteFolderUndoConflictsWhenIDExists(t *testing.T) {
	ctx := context.Background()
	f := newFolderFixture(t)
	changeID := mustDeleteFolder(t, f.st, f.folder.ID)
	// The row stays while the folder is in the trash, so the ID cannot be taken again until it is deleted for good.
	_, err := f.st.CreateCollection(ctx, domain.Collection{ID: f.folder.ID, Name: "Same ID"})
	wantCode(t, err, domain.ErrRevisionConflict)

	_, restored, err := f.st.UndoChange(ctx, changeID)
	if err != nil || !reflect.DeepEqual(restored, []string{f.folder.ID, f.sub.ID}) {
		t.Fatalf("undo = (%v, %v)", restored, err)
	}
	if got := mustGetFolder(t, f.st, f.folder.ID); got.Name != f.folder.Name || !reflect.DeepEqual(itemIDs(got), f.assets) {
		t.Fatalf("restored folder changed: %+v", got)
	}
	if got := mustGetFolder(t, f.st, f.sub.ID).ParentID; got != f.folder.ID {
		t.Fatalf("sub not back under the folder: %q", got)
	}
}

// An entry as commit 441ccf5 wrote it: the folder's row was deleted, and the payload is the snapshot it kept. Such an
// entry must still undo and redo.
func TestOldCollectionEntryStillUndoesAndRedoes(t *testing.T) {
	ctx := context.Background()
	f := newFolderFixture(t)
	orderBefore := listedIDs(t, f.st)

	// Delete the way the old code did: subfolders up, members and row gone, one entry of kind "collection".
	if _, err := f.st.DB().Exec(`UPDATE collections SET parent_id=? WHERE parent_id=?`, f.parent.ID, f.folder.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.st.DB().Exec(`DELETE FROM collections WHERE id=?`, f.folder.ID); err != nil {
		t.Fatal(err)
	}
	snapshot := []collectionUndoRecordOld{
		{Collection: oldCollection(f.folder), ChildIDs: []string{f.sub.ID}, CreatedAtText: formatOld(f.folder.CreatedAt)},
	}
	raw, _ := json.Marshal(snapshot)
	changeID, err := insertChangeLogOld(f.st, "collection", string(raw))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.st.DB().Exec(`DELETE FROM collection_items WHERE collection_id=?`, f.folder.ID); err != nil {
		t.Fatal(err)
	}

	// Undo rebuilds the folder with its members and its subfolder; redo takes it away again.
	want := []string{f.folder.ID, f.assets[0], f.assets[1], f.assets[2]}
	_, restored, err := f.st.UndoChange(ctx, changeID)
	if err != nil {
		t.Fatalf("UndoChange of an old entry: %v", err)
	}
	if !reflect.DeepEqual(restored, want) {
		t.Fatalf("restored = %v, want %v", restored, want)
	}
	got := mustGetFolder(t, f.st, f.folder.ID)
	if got.Name != f.folder.Name || got.ParentID != f.parent.ID || got.Icon != f.folder.Icon || got.Color != f.folder.Color || !reflect.DeepEqual(got.Items, f.folder.Items) {
		t.Fatalf("rebuilt folder = %+v, want %+v", got, f.folder)
	}
	if got := mustGetFolder(t, f.st, f.sub.ID).ParentID; got != f.folder.ID {
		t.Fatalf("subfolder parent after undo = %q", got)
	}
	// The old entries knew no order; the folder goes to the end of its level, after its parent.
	if !(got.Position > mustGetFolder(t, f.st, f.parent.ID).Position) {
		t.Fatalf("the rebuilt folder does not stand after its parent: %+v", got)
	}
	if _, _, err := f.st.RedoChange(ctx, changeID); err != nil {
		t.Fatalf("RedoChange of an old entry: %v", err)
	}
	if _, err := f.st.GetCollection(ctx, f.folder.ID); err == nil {
		t.Fatal("folder still there after redo")
	}
	if _, restored, err := f.st.UndoChange(ctx, changeID); err != nil || !reflect.DeepEqual(restored, want) {
		t.Fatalf("second undo = (%v, %v)", restored, err)
	}
	// The old entries knew no order, so the folder comes back at the end of its level, after its parent, rather than
	// exactly where it stood.
	if ids := listedIDs(t, f.st); !contains(ids, f.folder.ID) || !beforeIn(ids, f.parent.ID, f.folder.ID) {
		t.Fatalf("list after the round trip = %v, want the parent before the folder", ids)
	}
	_ = orderBefore
}

func beforeIn(ss []string, a, b string) bool {
	seenA := false
	for _, s := range ss {
		if s == a {
			seenA = true
		}
		if s == b {
			return seenA
		}
	}
	return false
}

func contains(ss []string, s string) bool {
	for _, x := range ss {
		if x == s {
			return true
		}
	}
	return false
}

// collectionUndoRecordOld and oldCollection build a payload of the old shape through the public JSON.
type collectionUndoRecordOld struct {
	Collection    domain.Collection `json:"collection"`
	ChildIDs      []string          `json:"child_ids,omitempty"`
	CreatedAtText string            `json:"created_at_text,omitempty"`
}

func oldCollection(c domain.Collection) domain.Collection {
	c.DeletedAt, c.TrashRoot = nil, ""
	return c
}

func formatOld(t time.Time) string { return t.UTC().Format(time.RFC3339Nano) }

func insertChangeLogOld(st *store.Store, kind, payload string) (string, error) {
	id := "chg_" + store.NewULID()
	_, err := st.DB().Exec(`INSERT INTO change_log(id,actor,summary,affected_count,undo_payload_json,redo_payload_json,entity_kind,undone,undone_at,created_at) VALUES(?,?,?,?,?,?,?,0,'',?)`,
		id, "user", "Deleted folder Folder", 4, payload, payload, kind, time.Now().UTC().Format(time.RFC3339Nano))
	return id, err
}
