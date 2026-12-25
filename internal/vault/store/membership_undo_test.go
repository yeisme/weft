package store_test

import (
	"context"
	"maps"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

// shelf is a library with three assets and three folders.
type shelf struct {
	t           *testing.T
	st          *store.Store
	x, y, z     string
	a, b, other string
}

func newShelf(t *testing.T) *shelf {
	t.Helper()
	s := &shelf{t: t, st: openStore(t)}
	for _, p := range []struct {
		id  *string
		hex string
	}{{&s.x, "1"}, {&s.y, "2"}, {&s.z, "3"}} {
		asset, err := s.st.CreateAsset(context.Background(), domain.Asset{Title: "asset " + p.hex, SourceType: domain.SourceCLI}, sampleBlob(p.hex))
		if err != nil {
			t.Fatal(err)
		}
		*p.id = asset.ID
	}
	s.a = mustCreateFolder(t, s.st, domain.Collection{Name: "A"}).ID
	s.b = mustCreateFolder(t, s.st, domain.Collection{Name: "B"}).ID
	s.other = mustCreateFolder(t, s.st, domain.Collection{Name: "Other"}).ID
	return s
}

func (s *shelf) put(folder, asset string, position float64) {
	s.t.Helper()
	if err := s.st.UpsertCollectionItem(context.Background(), domain.CollectionItem{CollectionID: folder, AssetID: asset, Position: position}); err != nil {
		s.t.Fatal(err)
	}
}

// in is what a folder holds, with positions.
func (s *shelf) in(folder string) map[string]float64 {
	s.t.Helper()
	out := map[string]float64{}
	for _, item := range mustGetFolder(s.t, s.st, folder).Items {
		out[item.AssetID] = item.Position
	}
	return out
}

func (s *shelf) holds(folder string, want map[string]float64) {
	s.t.Helper()
	if got := s.in(folder); !maps.Equal(got, want) {
		names := map[string]string{s.x: "x", s.y: "y", s.z: "z"}
		named := func(m map[string]float64) (out map[string]float64) {
			out = map[string]float64{}
			for id, p := range m {
				out[names[id]] = p
			}
			return out
		}
		s.t.Fatalf("folder %s holds %v, want %v", mustGetFolder(s.t, s.st, folder).Name, named(got), named(want))
	}
}

func (s *shelf) batch(spec store.BatchMutationSpec) string {
	s.t.Helper()
	res, err := s.st.BatchMutateAssets(context.Background(), spec)
	if err != nil {
		s.t.Fatal(err)
	}
	return res.ChangeID
}

func (s *shelf) move(from, to string) string {
	return s.batch(store.BatchMutationSpec{AssetIDs: []string{s.x, s.y, s.z}, RemoveCollectionID: from, AddCollectionID: to})
}

func (s *shelf) undo(change string) {
	s.t.Helper()
	if _, _, err := s.st.UndoChange(context.Background(), change); err != nil {
		s.t.Fatal(err)
	}
}

func (s *shelf) redo(change string) {
	s.t.Helper()
	if _, _, err := s.st.RedoChange(context.Background(), change); err != nil {
		s.t.Fatal(err)
	}
}

func (s *shelf) changes() int {
	s.t.Helper()
	list, err := s.st.ListChanges(context.Background(), 100)
	if err != nil {
		s.t.Fatal(err)
	}
	return len(list)
}

func TestUndoOfAddingToAFolderTakesOutOnlyWhatWasAdded(t *testing.T) {
	s := newShelf(t)
	s.put(s.b, s.x, 7) // there before
	added := s.batch(store.BatchMutationSpec{AssetIDs: []string{s.x, s.y, s.z}, AddCollectionID: s.b})
	after := map[string]float64{s.x: 7, s.y: 0, s.z: 0}
	s.holds(s.b, after)
	for range 2 {
		s.undo(added)
		s.holds(s.b, map[string]float64{s.x: 7})
		s.redo(added)
		s.holds(s.b, after)
	}
}

func TestUndoOfAMovePutsEveryCardBackWhereItWas(t *testing.T) {
	s := newShelf(t)
	s.put(s.a, s.x, 1.5)
	s.put(s.a, s.y, 2.5)
	s.put(s.a, s.z, 3.5)
	s.put(s.b, s.z, 9) // already where the others are going
	before := s.changes()
	moved := s.move(s.a, s.b)
	if s.changes() != before+1 {
		t.Fatalf("a move is %d entries of the history", s.changes()-before)
	}
	wantA, wantB := map[string]float64{s.x: 1.5, s.y: 2.5, s.z: 3.5}, map[string]float64{s.z: 9}
	movedB := map[string]float64{s.x: 0, s.y: 0, s.z: 9}
	for range 2 {
		s.holds(s.a, map[string]float64{})
		s.holds(s.b, movedB)
		s.undo(moved)
		s.holds(s.a, wantA)
		s.holds(s.b, wantB)
		s.redo(moved)
	}
}

func TestUndoRemovingFromAFolderRestoresThePosition(t *testing.T) {
	s := newShelf(t)
	s.put(s.a, s.x, 4)
	removed := s.batch(store.BatchMutationSpec{AssetIDs: []string{s.x, s.y}, RemoveCollectionID: s.a})
	s.undo(removed)
	s.holds(s.a, map[string]float64{s.x: 4}) // y was never there
	s.redo(removed)
	s.holds(s.a, map[string]float64{})
}

func TestUndoLeavesAloneWhatWasMovedOnByHand(t *testing.T) {
	s := newShelf(t)
	s.put(s.a, s.x, 1)
	s.put(s.a, s.y, 2)
	s.put(s.a, s.z, 3)
	moved := s.move(s.a, s.b)
	// By hand, y goes on to the third folder.
	if err := s.st.RemoveCollectionItem(context.Background(), s.b, s.y); err != nil {
		t.Fatal(err)
	}
	s.put(s.other, s.y, 4)

	s.undo(moved)
	s.holds(s.a, map[string]float64{s.x: 1, s.y: 2, s.z: 3})
	s.holds(s.b, map[string]float64{})
	s.holds(s.other, map[string]float64{s.y: 4}) // where the person put it, it stays
	s.redo(moved)                                // back to how it was before the undo: y is not pulled back into B
	s.holds(s.a, map[string]float64{})
	s.holds(s.b, map[string]float64{s.x: 0, s.z: 0})
	s.holds(s.other, map[string]float64{s.y: 4})
	s.undo(moved)
	s.holds(s.a, map[string]float64{s.x: 1, s.y: 2, s.z: 3})
	s.holds(s.b, map[string]float64{})
}

func TestUndoSkipsAFolderThatWasDeletedSince(t *testing.T) {
	for name, gone := range map[string]func(s *shelf) (deleted, left string){
		"the folder they went to":   func(s *shelf) (string, string) { return s.b, s.a },
		"the folder they came from": func(s *shelf) (string, string) { return s.a, s.b },
	} {
		t.Run(name, func(t *testing.T) {
			s := newShelf(t)
			s.put(s.a, s.x, 1)
			s.put(s.a, s.y, 2)
			s.put(s.a, s.z, 3)
			moved := s.move(s.a, s.b)
			deleted, left := gone(s)
			deletion, err := s.st.DeleteCollectionWithUndo(context.Background(), deleted, 0, "user")
			if err != nil {
				t.Fatal(err)
			}
			restored := map[string]float64{}
			if left == s.a {
				restored = map[string]float64{s.x: 1, s.y: 2, s.z: 3}
			}
			for range 2 {
				s.undo(moved)
				s.holds(left, restored)
				if _, err := s.st.GetCollection(context.Background(), deleted); err == nil {
					t.Fatal("the deleted folder came back")
				}
				s.redo(moved)
				if left == s.a {
					s.holds(s.a, map[string]float64{})
				} else {
					s.holds(s.b, map[string]float64{s.x: 0, s.y: 0, s.z: 0})
				}
			}
			// What was noted for the missing folder is still known when it comes back.
			s.undo(deletion)
			s.undo(moved)
			s.holds(s.a, map[string]float64{s.x: 1, s.y: 2, s.z: 3})
			s.holds(s.b, map[string]float64{})
		})
	}
}

func TestUndoOfAMoveKeepsWhatWasDoneToTheCardsSince(t *testing.T) {
	ctx := context.Background()
	s := newShelf(t)
	s.put(s.a, s.x, 1)
	s.put(s.a, s.y, 2)
	s.put(s.a, s.z, 3)
	moved := s.move(s.a, s.b)
	five := 5
	s.batch(store.BatchMutationSpec{AssetIDs: []string{s.x}, Rating: &five, AddTags: []domain.AssetTag{{NS: "tag", Value: "keep"}}})
	s.batch(store.BatchMutationSpec{AssetIDs: []string{s.y}, Delete: true}) // to the trash
	s.batch(store.BatchMutationSpec{AssetIDs: []string{s.z}, Delete: true})
	if _, err := s.st.PurgeTrashItem(ctx, s.z); err != nil { // and z for good
		t.Fatal(err)
	}

	s.undo(moved)
	x, err := s.st.GetAsset(ctx, s.x)
	if err != nil || x.Rating != 5 || len(x.Tags) != 1 {
		t.Fatalf("x lost what was done since: %v %+v", err, x)
	}
	if _, err := s.st.GetAsset(ctx, s.y); err == nil {
		t.Fatal("undoing a move took y out of the trash")
	}
	// A folder in use does not list what lies in the trash. The card keeps its place there and is back on it when it
	// comes out.
	s.holds(s.a, map[string]float64{s.x: 1})
	if res, err := s.st.RestoreTrash(ctx, store.RestoreSpec{AssetIDs: []string{s.y}}); err != nil || len(res.RestoredIDs) != 1 {
		t.Fatalf("y did not come back: %+v, %v", res, err)
	}
	s.holds(s.a, map[string]float64{s.x: 1, s.y: 2})
	s.holds(s.b, map[string]float64{})
}

// Undoing an older change leaves a thing in the trash that was thrown away since. Only the step that threw it away
// brings it back.
func TestUndoOfAnOldChangeLeavesTheTrashAlone(t *testing.T) {
	ctx := context.Background()
	s := newShelf(t)
	rating := 4
	rated, err := s.st.BatchMutateAssets(ctx, store.BatchMutationSpec{AssetIDs: []string{s.x, s.y}, Rating: &rating})
	if err != nil {
		t.Fatal(err)
	}
	gone, err := s.st.BatchMutateAssets(ctx, store.BatchMutationSpec{AssetIDs: []string{s.x}, Delete: true})
	if err != nil {
		t.Fatal(err)
	}
	inTrash := func(want bool, when string) {
		t.Helper()
		_, err := s.st.GetTrashedAsset(ctx, s.x)
		if (err == nil) != want {
			t.Fatalf("%s: in the trash = %v, want %v", when, err == nil, want)
		}
	}
	if _, _, err := s.st.UndoChange(ctx, rated.ChangeID); err != nil {
		t.Fatal(err)
	}
	inTrash(true, "after undoing the rating")
	if y, err := s.st.GetAsset(ctx, s.y); err != nil || y.Rating != 0 {
		t.Fatalf("the other one kept its rating: %+v, %v", y.Rating, err)
	}
	if _, _, err := s.st.UndoChange(ctx, gone.ChangeID); err != nil {
		t.Fatal(err)
	}
	inTrash(false, "after undoing the step that threw it away")
	if _, _, err := s.st.RedoChange(ctx, gone.ChangeID); err != nil {
		t.Fatal(err)
	}
	inTrash(true, "after doing it again")
}
