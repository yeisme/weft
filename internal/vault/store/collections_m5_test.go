package store_test

import (
	"context"
	"encoding/json"
	"path/filepath"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/store"
)

func TestM5CollectionRevisionAndCascade(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	asset, err := st.CreateAsset(ctx, domain.Asset{Title: "Clay"}, sampleBlob("c"))
	if err != nil {
		t.Fatal(err)
	}
	kit, err := st.CreateCollection(ctx, domain.Collection{Kind: domain.CollectionSubjectKit, Name: "hero", DefaultsJSON: json.RawMessage(`{"size":1}`)})
	if err != nil {
		t.Fatal(err)
	}
	if err := st.UpsertCollectionItem(ctx, domain.CollectionItem{CollectionID: kit.ID, AssetID: asset.ID}); err != nil {
		t.Fatal(err)
	}
	wantError := func(err error, code domain.ErrorCode) {
		t.Helper()
		api, ok := domain.AsAPIError(err)
		if !ok || api.Code != code {
			t.Fatalf("got %v, want %s", err, code)
		}
	}
	for _, patch := range []kernel.UpdateCollectionPatch{{Name: new(" ")}, {Kind: new(domain.CollectionKind("invalid"))}, {DefaultsJSON: json.RawMessage("{")}} {
		_, err := st.UpdateCollection(ctx, kit.ID, 2, patch)
		wantError(err, domain.ErrInvalidArgument)
	}
	_, err = st.UpdateCollection(ctx, kit.ID, 1, kernel.UpdateCollectionPatch{})
	wantError(err, domain.ErrRevisionConflict)
	wantError(st.DeleteCollection(ctx, kit.ID, 1), domain.ErrRevisionConflict)
	start := make(chan struct{})
	results := make(chan error, 2)
	for _, name := range []string{"  Winner A ", " Winner B  "} {
		go func() {
			<-start
			_, err := st.UpdateCollection(ctx, kit.ID, 2, kernel.UpdateCollectionPatch{Name: &name})
			results <- err
		}()
	}
	close(start)
	successes := 0
	for range 2 {
		if err := <-results; err == nil {
			successes++
		} else {
			wantError(err, domain.ErrRevisionConflict)
		}
	}
	if successes != 1 {
		t.Fatalf("%d successful writes to revision 2", successes)
	}
	updated, err := st.GetCollection(ctx, kit.ID)
	if err != nil {
		t.Fatal(err)
	}
	if updated.Revision != 3 || (updated.Name != "Winner A" && updated.Name != "Winner B") || updated.Kind != kit.Kind || string(updated.DefaultsJSON) != string(kit.DefaultsJSON) || len(updated.Items) != 1 {
		t.Fatalf("lost partial-update fields: %+v", updated)
	}
	if err := st.DeleteCollection(ctx, kit.ID, 3); err != nil {
		t.Fatal(err)
	}
	wantError(st.DeleteCollection(ctx, kit.ID, 3), domain.ErrNotFound)
	_, err = st.UpdateCollection(ctx, kit.ID, 3, kernel.UpdateCollectionPatch{})
	wantError(err, domain.ErrNotFound)
	var memberships int
	if err := st.DB().QueryRowContext(ctx, "SELECT COUNT(*) FROM collection_items WHERE collection_id=?", kit.ID).Scan(&memberships); err != nil || memberships != 0 {
		t.Fatalf("memberships after deletion %d, %v", memberships, err)
	}
	if _, err := st.GetAsset(ctx, asset.ID); err != nil {
		t.Fatalf("member asset after deletion: %v", err)
	}
}
