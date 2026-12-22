package store_test

import (
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

func createTestImageAsset(t *testing.T, st *store.Store, shaSuffix, title string) domain.Asset {
	t.Helper()
	sha := strings.Repeat("a", 64-len(shaSuffix)) + shaSuffix
	a, err := st.CreateAsset(t.Context(), domain.Asset{
		Title:       title,
		BlobSHA256:  sha,
		Stage:       domain.StageSpark,
		SourceType:  domain.SourceLocal,
		Rights:      domain.RightsLicensed,
		Sensitivity: domain.SensitivityNormal,
		QAStatus:    domain.QAPending,
	}, domain.BlobMeta{
		SHA256:    sha,
		Size:      1024,
		MIME:      "image/png",
		MediaKind: "image",
		Width:     1200,
		Height:    800,
	})
	if err != nil {
		t.Fatalf("CreateAsset: %v", err)
	}
	return a
}

func TestAssetRegionsCRUDSoftDeleteUndoRedo(t *testing.T) {
	ctx := t.Context()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	defer st.Close()

	asset := createTestImageAsset(t, st, "01", "Landing Hero")

	// Validation errors
	if _, err := st.CreateAssetRegion(ctx, domain.AssetRegion{AssetID: asset.ID, Kind: domain.RegionKindRect, X: 0.1, Y: 0.1, W: 0, H: 0.2}); err == nil {
		t.Fatal("expected error for zero-width rect")
	}
	if _, err := st.CreateAssetRegion(ctx, domain.AssetRegion{AssetID: asset.ID, Kind: domain.RegionKindPin, X: 1.2, Y: 0.5}); err == nil {
		t.Fatal("expected error for out-of-range x")
	}
	if _, err := st.CreateAssetRegion(ctx, domain.AssetRegion{AssetID: asset.ID, Kind: domain.RegionKindPin, X: 0.5, Y: 0.5, ColorHex: "not-a-color"}); err == nil {
		t.Fatal("expected error for invalid color_hex")
	}
	if _, err := st.CreateAssetRegion(ctx, domain.AssetRegion{AssetID: asset.ID, Kind: domain.RegionKindPin, X: 0.5, Y: 0.5, LinkedRef: "javascript:alert(1)"}); err == nil {
		t.Fatal("expected error for non-weft linked_ref")
	}

	// Create rect and pin
	rect, err := st.CreateAssetRegion(ctx, domain.AssetRegion{
		AssetID:   asset.ID,
		Kind:      domain.RegionKindRect,
		X:         0.1,
		Y:         0.2,
		W:         0.35,
		H:         0.25,
		Label:     "Primary CTA",
		Note:      "High-contrast button",
		ColorHex:  "#a8482a",
		Tags:      []string{"cta", "#CTA", "nav"},
		LinkedRef: "weft://asset/" + asset.ID,
	})
	if err != nil {
		t.Fatalf("CreateAssetRegion(rect): %v", err)
	}
	if rect.ColorHex != "#A8482A" || len(rect.Tags) != 2 || rect.Revision != 1 {
		t.Fatalf("unexpected rect: %+v", rect)
	}

	pin, err := st.CreateAssetRegion(ctx, domain.AssetRegion{
		AssetID: asset.ID,
		Kind:    domain.RegionKindPin,
		X:       0.75,
		Y:       0.4,
		W:       0.2, // forced to 0 for pin
		H:       0.2,
		Label:   "Type scale",
	})
	if err != nil {
		t.Fatalf("CreateAssetRegion(pin): %v", err)
	}
	if pin.W != 0 || pin.H != 0 {
		t.Fatalf("expected pin W/H == 0, got %+v", pin)
	}

	list, err := st.ListAssetRegions(ctx, asset.ID)
	if err != nil || len(list) != 2 {
		t.Fatalf("ListAssetRegions = (%d, %v), want 2", len(list), err)
	}

	// Search by query and tag
	hits, err := st.SearchAssetRegions(ctx, "contrast", "cta", 10)
	if err != nil || len(hits) != 1 || hits[0].ID != rect.ID {
		t.Fatalf("SearchAssetRegions = (%+v, %v)", hits, err)
	}

	// Update with stale revision rejected
	newLabel := "Updated CTA"
	if _, _, err := st.UpdateAssetRegion(ctx, asset.ID, rect.ID, 99, store.AssetRegionPatch{Label: &newLabel}, "user"); err == nil {
		t.Fatal("expected revision conflict")
	}

	updated, editChangeID, err := st.UpdateAssetRegion(ctx, asset.ID, rect.ID, 1, store.AssetRegionPatch{Label: &newLabel}, "user")
	if err != nil || updated.Label != "Updated CTA" || updated.Revision != 2 || editChangeID == "" {
		t.Fatalf("UpdateAssetRegion = (%+v, %q, %v)", updated, editChangeID, err)
	}

	// Undo edit -> restores "Primary CTA"
	if undoneID, _, err := st.UndoChange(ctx, editChangeID); err != nil || undoneID != editChangeID {
		t.Fatalf("UndoChange(edit) = (%q, %v)", undoneID, err)
	}
	reverted, err := st.GetAssetRegion(ctx, asset.ID, rect.ID)
	if err != nil || reverted.Label != "Primary CTA" {
		t.Fatalf("after undo edit got %+v err=%v", reverted, err)
	}

	// Redo edit -> restores "Updated CTA"
	if redoneID, _, err := st.RedoChange(ctx, editChangeID); err != nil || redoneID != editChangeID {
		t.Fatalf("RedoChange(edit) = (%q, %v)", redoneID, err)
	}
	redone, err := st.GetAssetRegion(ctx, asset.ID, rect.ID)
	if err != nil || redone.Label != "Updated CTA" {
		t.Fatalf("after redo edit got %+v err=%v", redone, err)
	}

	// Soft-delete -> hidden from List/Get, restored by UndoChange, re-deleted by RedoChange
	delChangeID, err := st.DeleteAssetRegion(ctx, asset.ID, rect.ID, 0, "user")
	if err != nil || delChangeID == "" {
		t.Fatalf("DeleteAssetRegion = (%q, %v)", delChangeID, err)
	}
	if _, err := st.GetAssetRegion(ctx, asset.ID, rect.ID); err == nil {
		t.Fatal("expected soft-deleted region to return not found")
	}
	list, err = st.ListAssetRegions(ctx, asset.ID)
	if err != nil || len(list) != 1 || list[0].ID != pin.ID {
		t.Fatalf("expected only pin after soft-delete, got %+v err=%v", list, err)
	}

	if _, _, err := st.UndoChange(ctx, delChangeID); err != nil {
		t.Fatalf("UndoChange(delete): %v", err)
	}
	restored, err := st.GetAssetRegion(ctx, asset.ID, rect.ID)
	if err != nil || restored.Label != "Updated CTA" {
		t.Fatalf("restored region = (%+v, %v)", restored, err)
	}

	if _, _, err := st.RedoChange(ctx, delChangeID); err != nil {
		t.Fatalf("RedoChange(delete): %v", err)
	}
	if _, err := st.GetAssetRegion(ctx, asset.ID, rect.ID); err == nil {
		t.Fatal("expected region re-deleted after redo")
	}
}

func TestCompanionClientsHashedTokenAuthOriginAndRevocation(t *testing.T) {
	ctx := t.Context()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	defer st.Close()

	rawToken := "wft_cmp_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
	origin := "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

	created, err := st.CreateCompanionClient(ctx, domain.CompanionClient{
		Name:          "Weft Clipper",
		Kind:          domain.CompanionClipper,
		AllowedOrigin: origin,
		Scopes:        []domain.CompanionScope{domain.ScopeCapture, domain.ScopeRead, domain.ScopeTag},
	}, rawToken)
	if err != nil {
		t.Fatalf("CreateCompanionClient: %v", err)
	}
	if created.ID == "" || created.TokenHash != store.HashCompanionToken(rawToken) {
		t.Fatalf("unexpected created client: %+v", created)
	}

	// Ensure plaintext token is NEVER stored anywhere in companion_clients.
	var storedHash string
	if err := st.DB().QueryRowContext(ctx, `SELECT token_hash FROM companion_clients WHERE id=?`, created.ID).Scan(&storedHash); err != nil {
		t.Fatalf("query token_hash: %v", err)
	}
	if storedHash == rawToken || strings.Contains(storedHash, "wft_cmp_") || len(storedHash) != 64 {
		t.Fatalf("token_hash appears unsafe: %q", storedHash)
	}

	// Authenticate valid token & verify last_used_at updates.
	authed, ok, err := st.AuthenticateCompanionToken(ctx, rawToken)
	if err != nil || !ok || authed.ID != created.ID || authed.LastUsedAt == nil {
		t.Fatalf("AuthenticateCompanionToken = (%+v, %v, %v)", authed, ok, err)
	}
	if !authed.HasScope(domain.ScopeCapture) || !authed.HasScope(domain.ScopeRead) || authed.HasScope(domain.ScopeFull) {
		t.Fatalf("unexpected scopes: %+v", authed.Scopes)
	}

	// Wrong token rejected.
	if _, ok, err := st.AuthenticateCompanionToken(ctx, rawToken+"x"); err != nil || ok {
		t.Fatalf("expected invalid token rejected, got ok=%v err=%v", ok, err)
	}

	// Active origin matched.
	if has, err := st.HasActiveCompanionOrigin(ctx, origin); err != nil || !has {
		t.Fatalf("HasActiveCompanionOrigin = (%v, %v), want true", has, err)
	}

	// Revoke immediately blocks token and origin.
	if err := st.RevokeCompanionClient(ctx, created.ID); err != nil {
		t.Fatalf("RevokeCompanionClient: %v", err)
	}
	if _, ok, err := st.AuthenticateCompanionToken(ctx, rawToken); err != nil || ok {
		t.Fatalf("revoked token still accepted: ok=%v err=%v", ok, err)
	}
	if has, err := st.HasActiveCompanionOrigin(ctx, origin); err != nil || has {
		t.Fatalf("revoked origin still active: has=%v err=%v", has, err)
	}
	activeList, err := st.ListCompanionClients(ctx, false)
	if err != nil || len(activeList) != 0 {
		t.Fatalf("expected 0 active clients after revoke, got %+v err=%v", activeList, err)
	}
	allList, err := st.ListCompanionClients(ctx, true)
	if err != nil || len(allList) != 1 || allList[0].RevokedAt == nil {
		t.Fatalf("expected 1 revoked client with includeRevoked=true, got %+v err=%v", allList, err)
	}
}
