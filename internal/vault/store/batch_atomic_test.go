package store_test

import (
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

func TestBatchFailureRollsBack(t *testing.T) {
	for name, ddl := range map[string]string{
		"rating": "CREATE TRIGGER fault BEFORE UPDATE OF rating ON assets WHEN OLD.title='asset 2' BEGIN SELECT RAISE(ABORT,'rating'); END",
		"tags":   "CREATE TRIGGER fault BEFORE INSERT ON asset_tags BEGIN SELECT RAISE(ABORT,'tags'); END",
		"folder": "CREATE TRIGGER fault BEFORE INSERT ON collection_items BEGIN SELECT RAISE(ABORT,'folder'); END",
		"fts":    "DROP TABLE asset_fts",
		"log":    "CREATE TRIGGER fault BEFORE INSERT ON change_log BEGIN SELECT RAISE(ABORT,'log'); END",
	} {
		t.Run(name, func(t *testing.T) {
			s := newShelf(t)
			ctx := t.Context()
			rating := 5
			old, err := s.st.GetAsset(ctx, s.x)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := s.st.DB().ExecContext(ctx, ddl); err != nil {
				t.Fatal(err)
			}
			res, err := s.st.BatchMutateAssets(ctx, store.BatchMutationSpec{AssetIDs: []string{s.x, s.y}, Rating: &rating, AddTags: []domain.AssetTag{{NS: "tag", Value: "fresh"}}, AddCollectionID: s.a})
			if err == nil || res.ChangeID != "" || len(res.UpdatedIDs) > 0 {
				t.Fatal(res, err)
			}
			a, err := s.st.GetAsset(ctx, s.x)
			if err != nil || a.Rating != old.Rating || len(a.Tags) != 0 || a.Revision != old.Revision {
				t.Fatal(a, err)
			}
			s.holds(s.a, map[string]float64{})
			changes, err := s.st.ListChanges(ctx, 100)
			if err != nil || len(changes) != 0 {
				t.Fatal(changes, err)
			}
		})
	}
}
func TestBatchUndoPreservesLaterEdits(t *testing.T) {
	s := newShelf(t)
	ctx := t.Context()
	rating := 5
	id := s.batch(store.BatchMutationSpec{AssetIDs: []string{s.x}, AddTags: []domain.AssetTag{{NS: "tag", Value: "first"}}})
	rated := s.batch(store.BatchMutationSpec{AssetIDs: []string{s.x}, Rating: &rating, AddTags: []domain.AssetTag{{NS: "tag", Value: "second"}}})
	if _, _, err := s.st.UndoChange(ctx, id); err != nil {
		t.Fatal(err)
	}
	a, err := s.st.GetAsset(ctx, s.x)
	if err != nil || a.Rating != 5 || len(a.Tags) != 1 || a.Tags[0].Value != "second" {
		t.Fatal(a, err)
	}
	if _, _, err := s.st.RedoChange(ctx, id); err != nil {
		t.Fatal(err)
	}
	rating = 3
	s.batch(store.BatchMutationSpec{AssetIDs: []string{s.x}, Rating: &rating})
	if _, _, err := s.st.UndoChange(ctx, rated); err == nil {
		t.Fatal("overwrote newer rating")
	}
}

func TestDeleteOwnershipAndReplay(t *testing.T) {
	s := newShelf(t)
	ctx := t.Context()
	spec := store.BatchMutationSpec{AssetIDs: []string{s.x, s.y}, Delete: true}
	a := s.batch(spec)
	if _, _, err := s.st.UndoChange(ctx, a); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.st.RedoChange(ctx, a); err != nil {
		t.Fatal(err)
	}
	if _, err := s.st.RestoreTrash(ctx, store.RestoreSpec{AssetIDs: []string{s.y}}); err != nil {
		t.Fatal(err)
	}
	b := s.batch(store.BatchMutationSpec{AssetIDs: []string{s.y}, Delete: true})
	if _, _, err := s.st.UndoChange(ctx, a); err == nil {
		t.Fatal("stale undo succeeded")
	}
	var n int
	if err := s.st.DB().QueryRowContext(ctx, "SELECT count(*) FROM assets WHERE id IN (?,?) AND deleted_at IS NOT NULL", s.x, s.y).Scan(&n); err != nil || n != 2 {
		t.Fatal(n, err)
	}
	if _, _, err := s.st.UndoChange(ctx, b); err != nil {
		t.Fatal(err)
	}
}

func TestDeleteFTSRollback(t *testing.T) {
	for _, mode := range []string{"direct", "trash", "redo"} {
		t.Run(mode, func(t *testing.T) {
			s := newShelf(t)
			ctx := t.Context()
			spec := store.TrashSpec{AssetIDs: []string{s.x}}
			var id string
			if mode == "redo" {
				r, err := s.st.Trash(ctx, spec)
				if err != nil {
					t.Fatal(err)
				}
				id = r.ChangeID
				if _, _, err := s.st.UndoChange(ctx, id); err != nil {
					t.Fatal(err)
				}
			}
			old, err := s.st.GetAsset(ctx, s.x)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := s.st.DB().ExecContext(ctx, "DROP TABLE asset_fts"); err != nil {
				t.Fatal(err)
			}
			switch mode {
			case "direct":
				err = s.st.DeleteAsset(ctx, s.x, 0)
			case "trash":
				_, err = s.st.Trash(ctx, spec)
			case "redo":
				_, _, err = s.st.RedoChange(ctx, id)
			}
			if err == nil {
				t.Fatal("FTS failure ignored")
			}
			got, err := s.st.GetAsset(ctx, s.x)
			if err != nil || got.Revision != old.Revision {
				t.Fatal(got, err)
			}
		})
	}
}

func TestCreatedAssetDeletionOwnershipCycles(t *testing.T) {
	s := newShelf(t)
	ctx := t.Context()
	id, err := s.st.RecordCreatedAssets(ctx, "research", "created", []string{s.x})
	if err != nil || id == "" {
		t.Fatal(id, err)
	}
	for range 2 {
		if _, _, err := s.st.UndoChange(ctx, id); err != nil {
			t.Fatal(err)
		}
		if _, _, err := s.st.RedoChange(ctx, id); err != nil {
			t.Fatal(err)
		}
		if _, err := s.st.GetAsset(ctx, s.x); err != nil {
			t.Fatal(err)
		}
	}
}
