package store_test

import (
	"fmt"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/yeisme/weft/internal/vault/store"
)

// Give every prototype but one two screens, with insertion order opposite
// their positions. The last prototype is intentionally empty.
func prototypeListStore(t testing.TB, count int) *store.Store {
	t.Helper()
	st, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "prototypes.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	if _, err = st.DB().ExecContext(t.Context(), `
		WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n < ?)
		INSERT INTO prototypes(id, slug, title, tags_json, created_at, updated_at)
		SELECT printf('p%04d', n), 'slug-' || n, 'Plate ' || n, CASE WHEN n%2=0 THEN '["PRINT"]' ELSE '[]' END,
			'2026-01-01T00:00:00Z', datetime('2026-01-01', '+' || n || ' seconds') FROM seq`, count); err != nil {
		t.Fatal(err)
	}
	for _, position := range []int{2, 1} {
		if _, err = st.DB().ExecContext(t.Context(), `
			INSERT INTO prototype_screens(id, prototype_id, title, slug, position, created_at, updated_at)
			SELECT id || '-' || ?1, id, title || ' page ' || ?1, 'page-' || ?1, ?1, created_at, updated_at
			FROM prototypes WHERE id <> ?2`, position, fmt.Sprintf("p%04d", count)); err != nil {
			t.Fatal(err)
		}
	}
	return st
}

func TestPrototypeListBatchesScreens(t *testing.T) {
	st := prototypeListStore(t, 402)
	// In this isolated store every standalone query releases its connection.
	// Disable pooling while counting those trips without wrapping the driver.
	db := st.DB()
	db.SetMaxIdleConns(0)
	before := db.Stats().MaxIdleClosed
	items, err := st.ListPrototypes(t.Context(), store.PrototypeFilter{})
	if err != nil || len(items) != 402 {
		t.Fatalf("got %d prototypes: %v", len(items), err)
	}
	trips := db.Stats().MaxIdleClosed - before
	t.Logf("402 prototypes, %d database trips", trips)
	if trips > 3 {
		t.Errorf("expected at most one list query and two screen batches, got %d", trips)
	}
	db.SetMaxIdleConns(1)
	if items[0].Screens == nil || len(items[0].Screens) != 0 {
		t.Fatal("empty screen list must serialize as []")
	}
	for _, i := range []int{0, 1, 399, 400, 401} {
		item := items[i]
		if item.ID != fmt.Sprintf("p%04d", 402-i) {
			t.Fatalf("unexpected prototype at %d: %s", i, item.ID)
		}
		want, err := st.ListPrototypeScreens(t.Context(), item.ID)
		if err != nil || !reflect.DeepEqual(want, item.Screens) {
			t.Fatalf("wrong screens at %d: %v", i, err)
		}
	}
}

func TestPrototypeListReportsScreenReadFailureAfterFiltering(t *testing.T) {
	st := prototypeListStore(t, 4)
	if _, err := st.DB().ExecContext(t.Context(), `UPDATE prototype_screens SET position='invalid' WHERE prototype_id='p0001'`); err != nil {
		t.Fatal(err)
	}
	good, err := st.ListPrototypes(t.Context(), store.PrototypeFilter{Tag: " print ", Query: "plate"})
	if err != nil || len(good) != 2 || len(good[1].Screens) != 2 {
		t.Fatalf("unrelated screen affected filtered list: %d %v", len(good), err)
	}
	if items, err := st.ListPrototypes(t.Context(), store.PrototypeFilter{}); err == nil || items != nil {
		t.Fatalf("broken screen reported as a valid list: %d, %v", len(items), err)
	}
}

func BenchmarkListPrototypesWithScreens(b *testing.B) {
	st := prototypeListStore(b, 402)
	b.ReportAllocs()
	for b.Loop() {
		items, err := st.ListPrototypes(b.Context(), store.PrototypeFilter{})
		if err != nil || len(items) != 402 {
			b.Fatal(len(items), err)
		}
	}
}
