package store_test

import (
	"context"
	"reflect"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

func mustFile(t *testing.T, st *store.Store, folderID, assetID string) {
	t.Helper()
	if err := st.UpsertCollectionItem(context.Background(), domain.CollectionItem{CollectionID: folderID, AssetID: assetID, Position: 9}); err != nil {
		t.Fatalf("UpsertCollectionItem: %v", err)
	}
}

func mustTrash(t *testing.T, st *store.Store, assetIDs ...string) {
	t.Helper()
	for _, id := range assetIDs {
		if err := st.DeleteAsset(context.Background(), id, 0); err != nil {
			t.Fatalf("DeleteAsset: %v", err)
		}
	}
}

func mustExec(t *testing.T, st *store.Store, query string, args ...any) {
	t.Helper()
	if _, err := st.DB().Exec(query, args...); err != nil {
		t.Fatalf("exec %q: %v", query, err)
	}
}

func rowCount(t *testing.T, st *store.Store, query string, args ...any) int {
	t.Helper()
	var n int
	if err := st.DB().QueryRow(query, args...).Scan(&n); err != nil {
		t.Fatalf("count %q: %v", query, err)
	}
	return n
}

func linkTemplate(t *testing.T, st *store.Store, assetID string) {
	t.Helper()
	mustExec(t, st, `INSERT INTO template_asset_links(id,asset_id,repo_id,solution_ref,purpose,created_at) VALUES('lnk_1',?,'repo','sol','cover','2026-01-01T00:00:00Z')`, assetID)
}

func TestPurgeTrashItemRemovesFolderMemberships(t *testing.T) {
	ctx := context.Background()
	f := newFolderFixture(t)
	other := mustCreateFolder(t, f.st, domain.Collection{Name: "Other"})
	inOne, inTwo, live := f.assets[0], f.assets[1], f.assets[2]
	mustFile(t, f.st, other.ID, inTwo)
	mustFile(t, f.st, other.ID, live)
	mustTrash(t, f.st, inOne, inTwo)

	for _, tc := range []struct {
		asset   string
		folders []string
	}{
		{inOne, []string{f.folder.ID}},
		{inTwo, []string{f.folder.ID, other.ID}},
	} {
		folders, err := f.st.PurgeTrashItem(ctx, tc.asset)
		if err != nil || !reflect.DeepEqual(folders, tc.folders) {
			t.Fatalf("PurgeTrashItem = (%v, %v), want %v", folders, err, tc.folders)
		}
		if n := rowCount(t, f.st, `SELECT COUNT(*) FROM assets WHERE id=?`, tc.asset); n != 0 {
			t.Fatalf("purged asset still has %d rows", n)
		}
	}
	for _, id := range []string{f.folder.ID, other.ID} {
		if got := itemIDs(mustGetFolder(t, f.st, id)); !reflect.DeepEqual(got, []string{live}) {
			t.Fatalf("members of %s = %v, want only the live asset", id, got)
		}
	}
}

func TestPurgeTrashItemUnfiledAndTemplateLinked(t *testing.T) {
	ctx := context.Background()
	f := newFolderFixture(t)
	id := f.assets[0]
	if err := f.st.RemoveCollectionItem(ctx, f.folder.ID, id); err != nil {
		t.Fatalf("RemoveCollectionItem: %v", err)
	}
	linkTemplate(t, f.st, id)
	mustTrash(t, f.st, id)

	if folders, err := f.st.PurgeTrashItem(ctx, id); err != nil || len(folders) != 0 {
		t.Fatalf("PurgeTrashItem = (%v, %v)", folders, err)
	}
	if n := rowCount(t, f.st, `SELECT COUNT(*) FROM template_asset_links`); n != 0 {
		t.Fatalf("template links left = %d", n)
	}
}

func TestPurgeTrashItemLeavesLiveAssetFiled(t *testing.T) {
	ctx := context.Background()
	f := newFolderFixture(t)
	linkTemplate(t, f.st, f.assets[0])

	for _, id := range []string{f.assets[0], "ast_missing"} {
		folders, err := f.st.PurgeTrashItem(ctx, id)
		wantCode(t, err, domain.ErrNotFound)
		if len(folders) != 0 {
			t.Fatalf("folders = %v on a refused purge", folders)
		}
	}
	if got := itemIDs(mustGetFolder(t, f.st, f.folder.ID)); !reflect.DeepEqual(got, f.assets) {
		t.Fatalf("members = %v, want %v", got, f.assets)
	}
	if n := rowCount(t, f.st, `SELECT COUNT(*) FROM template_asset_links`); n != 1 {
		t.Fatalf("template links = %d, want 1", n)
	}
}

func TestPurgeTrashItemKeepsRenderEvidenceOutput(t *testing.T) {
	ctx := context.Background()
	f := newFolderFixture(t)
	id := f.assets[0]
	linkTemplate(t, f.st, id)
	mustExec(t, f.st, `INSERT INTO render_evidence(id,output_asset_id,solution_ref,role,locale,template_digest,variables_redacted_json,variables_digest,created_at)
		VALUES('ev_1',?,'sol','cover','en','t','{}','v','2026-01-01T00:00:00Z')`, id)
	mustTrash(t, f.st, id)

	folders, err := f.st.PurgeTrashItem(ctx, id)
	wantCode(t, err, domain.ErrEvidenceImmutable)
	if len(folders) != 0 {
		t.Fatalf("folders = %v on a refused purge", folders)
	}
	// A folder in use does not count its trashed members, so the membership is read from the rows.
	if n := rowCount(t, f.st, `SELECT COUNT(*) FROM collection_items WHERE collection_id=? AND asset_id=?`, f.folder.ID, id); n != 1 {
		t.Fatalf("membership rows = %d, want 1", n)
	}
	if n := rowCount(t, f.st, `SELECT COUNT(*) FROM template_asset_links`); n != 1 {
		t.Fatalf("template links = %d, want 1", n)
	}
	if restored, err := f.st.RestoreTrash(ctx, store.RestoreSpec{AssetIDs: []string{id}}); err != nil || !reflect.DeepEqual(restored.RestoredIDs, []string{id}) {
		t.Fatalf("RestoreTrash = (%+v, %v)", restored, err)
	}
}

func TestRestoreProjectRevisionProtectsTargetAtMaxHistory(t *testing.T) {
	ctx := context.Background()
	f := newFolderFixture(t)
	proj, err := f.st.CreateProject(ctx, domain.CreatorProject{
		Title: "Draft", Summary: "Initial", Stage: domain.ProjectBuilding, MarkdownDoc: "v0",
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	for i := 1; i <= 30; i++ {
		if _, err := f.st.SaveProjectRevision(ctx, proj.ID, "Draft", "Initial", "rev-"+string(rune('A'+i%26)), "user", "edit"); err != nil {
			t.Fatalf("SaveProjectRevision %d: %v", i, err)
		}
	}
	revs, err := f.st.ListProjectRevisions(ctx, proj.ID)
	if err != nil || len(revs) != 30 {
		t.Fatalf("expected 30 revisions, got %d (%v)", len(revs), err)
	}
	oldest := revs[len(revs)-1]

	restored, err := f.st.RestoreProjectRevisionWithDraft(ctx, proj.ID, oldest.ID, &store.ProjectRevisionDraft{
		Title: "Unsaved Title", Summary: "Unsaved Summary", MarkdownDoc: "unsaved draft body",
	})
	if err != nil {
		t.Fatalf("RestoreProjectRevisionWithDraft: %v", err)
	}
	if restored.MarkdownDoc != oldest.MarkdownDoc {
		t.Fatalf("restored doc = %q, want %q", restored.MarkdownDoc, oldest.MarkdownDoc)
	}

	after, err := f.st.ListProjectRevisions(ctx, proj.ID)
	if err != nil || len(after) != 30 {
		t.Fatalf("expected 30 revisions after restore, got %d (%v)", len(after), err)
	}
	foundTarget := false
	foundServer := false
	foundBeforeRestore := false
	for _, r := range after {
		if r.MarkdownDoc == "v0" {
			foundServer = true
		}
		if r.ID == oldest.ID {
			foundTarget = true
		}
		if r.Reason == "before_restore" && r.MarkdownDoc == "unsaved draft body" && r.Title == "Unsaved Title" {
			foundBeforeRestore = true
		}
	}
	if !foundServer {
		t.Fatal("server version lost")
	}
	if !foundTarget {
		t.Fatalf("oldest target revision %s was evicted during restore", oldest.ID)
	}
	if !foundBeforeRestore {
		t.Fatalf("unsaved draft was not captured as before_restore")
	}
}

func TestUpdateProjectWithRevisionAbortsWhenSnapshotFails(t *testing.T) {
	ctx := context.Background()
	f := newFolderFixture(t)
	proj, err := f.st.CreateProject(ctx, domain.CreatorProject{
		Title: "Original", Summary: "Keep", Stage: domain.ProjectBuilding, MarkdownDoc: "# Original\n",
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	// Force revision insert to fail inside the transaction.
	mustExec(t, f.st, `CREATE TRIGGER block_rev_insert BEFORE INSERT ON project_revisions BEGIN SELECT RAISE(ABORT, 'snapshot failed'); END;`)

	newDoc := "# Overwritten\n"
	_, _, err = f.st.UpdateProjectWithRevision(ctx, proj.ID, "agent", "test", func(cur domain.CreatorProject) (store.ProjectPatch, bool, error) {
		return store.ProjectPatch{MarkdownDoc: &newDoc}, true, nil
	})
	if err == nil {
		t.Fatal("expected UpdateProjectWithRevision to fail when snapshot fails")
	}
	got, err := f.st.GetProject(ctx, proj.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.MarkdownDoc != "# Original\n" {
		t.Fatalf("original document was overwritten on snapshot failure: %q", got.MarkdownDoc)
	}
}
