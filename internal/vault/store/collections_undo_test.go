package store_test

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"path/filepath"
	"reflect"
	"testing"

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
	if want := append([]string{f.folder.ID}, f.assets...); !reflect.DeepEqual(restored, want) {
		t.Fatalf("restored = %v, want %v", restored, want)
	}

	got, want := mustGetFolder(t, f.st, f.folder.ID), f.folder
	if got.Kind != want.Kind || got.Name != want.Name || got.ParentID != want.ParentID || got.Icon != want.Icon || got.Color != want.Color {
		t.Fatalf("restored folder = %+v, want %+v", got, want)
	}
	if !got.CreatedAt.Equal(want.CreatedAt) {
		t.Fatalf("created_at = %v, want %v", got.CreatedAt, want.CreatedAt)
	}
	if got.Revision != want.Revision+1 {
		t.Fatalf("revision = %d, want %d", got.Revision, want.Revision+1)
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
	if entry.EntityKind != "collection" || entry.Actor != "mcp" || entry.Summary != "Deleted folder Folder" || entry.AffectedCount != 4 || entry.Undone {
		t.Fatalf("change = %+v", entry)
	}
	var snaps []domain.CollectionUndoSnapshot
	if err := json.Unmarshal([]byte(entry.UndoPayloadJSON), &snaps); err != nil || len(snaps) != 1 {
		t.Fatalf("payload = %q: %v", entry.UndoPayloadJSON, err)
	}
	if snaps[0].Collection.ID != f.folder.ID || !reflect.DeepEqual(snaps[0].Collection.Items, f.folder.Items) || !reflect.DeepEqual(snaps[0].ChildIDs, []string{f.sub.ID}) {
		t.Fatalf("snapshot = %+v", snaps[0])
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

	if len(restored) != 4 {
		t.Fatalf("restored = %v, want the folder and three assets", restored)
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

	if restored, want := mustUndo(t, f.st, changeID), []string{f.folder.ID, trashed, live}; !reflect.DeepEqual(restored, want) {
		t.Fatalf("restored = %v, want %v", restored, want)
	}
	if got := itemIDs(mustGetFolder(t, f.st, f.folder.ID)); !reflect.DeepEqual(got, []string{trashed, live}) {
		t.Fatalf("members = %v", got)
	}
	if _, err := f.st.RestoreTrash(ctx, []string{trashed}); err != nil {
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
		!got.CreatedAt.Equal(smart.CreatedAt) || got.Revision != smart.Revision+1 {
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
	members := append(append([]string{}, f.assets...), extra.ID)

	redoneID, removed, err := f.st.RedoChange(ctx, changeID)
	if err != nil || redoneID != changeID {
		t.Fatalf("RedoChange = (%q, %v)", redoneID, err)
	}
	if want := append([]string{f.folder.ID}, members...); !reflect.DeepEqual(removed, want) {
		t.Fatalf("removed = %v, want %v", removed, want)
	}
	_, err = f.st.GetCollection(ctx, f.folder.ID)
	wantCode(t, err, domain.ErrNotFound)
	if got := mustGetFolder(t, f.st, added.ID).ParentID; got != f.parent.ID {
		t.Fatalf("added subfolder parent after redo = %q, want %q", got, f.parent.ID)
	}
	if changeByID(t, f.st, changeID).Undone {
		t.Fatal("redone change still marked undone")
	}

	mustUndo(t, f.st, changeID)
	got := mustGetFolder(t, f.st, f.folder.ID)
	if got.Name != name || !reflect.DeepEqual(got.Items, beforeRedo.Items) || got.Revision != beforeRedo.Revision+1 {
		t.Fatalf("after second undo = %+v, want %+v", got, beforeRedo)
	}
	if got := mustGetFolder(t, f.st, added.ID).ParentID; got != f.folder.ID {
		t.Fatalf("added subfolder parent after second undo = %q", got)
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

	_, _, err := f.st.RedoChange(context.Background(), changeID)
	wantCode(t, err, domain.ErrNotFound)
	if !changeByID(t, f.st, changeID).Undone {
		t.Fatal("refused redo marked the change as redone")
	}
}

func TestDeleteFolderUndoConflictsWhenIDExists(t *testing.T) {
	ctx := context.Background()
	f := newFolderFixture(t)
	changeID := mustDeleteFolder(t, f.st, f.folder.ID)
	other := mustCreateFolder(t, f.st, domain.Collection{ID: f.folder.ID, Name: "Same ID"})

	_, restored, err := f.st.UndoChange(ctx, changeID)
	wantCode(t, err, domain.ErrRevisionConflict)
	if len(restored) != 0 {
		t.Fatalf("restored = %v on conflict", restored)
	}
	if got := mustGetFolder(t, f.st, f.folder.ID); got.Name != other.Name || got.Revision != other.Revision || len(got.Items) != 0 {
		t.Fatalf("existing folder changed: %+v", got)
	}
	if got := mustGetFolder(t, f.st, f.sub.ID).ParentID; got != f.parent.ID {
		t.Fatalf("sub moved on conflict: %q", got)
	}
	if changeByID(t, f.st, changeID).Undone {
		t.Fatal("conflicting undo marked the change as undone")
	}
}
