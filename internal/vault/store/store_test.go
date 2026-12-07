package store_test

import (
	"context"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/migrate"
	"github.com/yeisme/weft/internal/vault/store"
)

func sampleBlob(hexChar string) domain.BlobMeta {
	return domain.BlobMeta{
		SHA256:          strings.Repeat(hexChar, 64),
		Size:            4096,
		MIME:            "image/png",
		Width:           512,
		Height:          512,
		AnalysisVersion: 1,
		CreatedAt:       time.Now().UTC(),
	}
}

func TestFTS5TrigramCJK(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "weft.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	defer st.Close()

	a1, err := st.CreateAsset(ctx, domain.Asset{
		Kind:        domain.AssetKindSlot,
		Slot:        domain.SlotHeadCore,
		Title:       "赛博朋克角色真肤质人像",
		Note:        "cyberpunk realtexture studio portrait",
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
		Tags: []domain.AssetTag{
			{NS: "style", Value: "cyberpunk_neon"},
		},
	}, sampleBlob("1"))
	if err != nil {
		t.Fatalf("CreateAsset a1: %v", err)
	}

	_, err = st.CreateAsset(ctx, domain.Asset{
		Kind:        domain.AssetKindReference,
		Slot:        domain.SlotEnvironmentShell,
		Title:       "古风庭院空场景壳",
		Note:        "empty courtyard shell",
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
		Tags: []domain.AssetTag{
			{NS: "scene", Value: "courtyard"},
		},
	}, sampleBlob("2"))
	if err != nil {
		t.Fatalf("CreateAsset a2: %v", err)
	}

	// 1. 3+ rune CJK trigram queries ("真肤质", "赛博朋克") must match a1 via FTS5.
	for _, q := range []string{"真肤质", "赛博朋克", "berpu"} {
		page, err := st.ListAssets(ctx, kernel.ListAssetsQuery{
			Query:              q,
			IncludeRestricted:  true,
			IncludeUserPrivate: true,
		})
		if err != nil {
			t.Fatalf("ListAssets(%q): %v", q, err)
		}
		if page.Total != 1 || len(page.Items) != 1 || page.Items[0].ID != a1.ID {
			t.Fatalf("ListAssets(%q) = total:%d items:%v, want [%s]", q, page.Total, page.Items, a1.ID)
		}
	}

	// 2. <3 rune CJK query ("人像") must fall back to LIKE and match a1.
	shortPage, err := st.ListAssets(ctx, kernel.ListAssetsQuery{
		Query:              "人像",
		IncludeRestricted:  true,
		IncludeUserPrivate: true,
	})
	if err != nil {
		t.Fatalf("ListAssets(<3 rune): %v", err)
	}
	if shortPage.Total != 1 || shortPage.Items[0].ID != a1.ID {
		t.Fatalf("ListAssets(\"人像\") = total:%d, want 1 (%s)", shortPage.Total, a1.ID)
	}

	// 3. CRITICAL contentless_delete=1 full-column UPDATE test:
	// Updating title/note/tags MUST succeed and immediately update trigram search index!
	newTitle := "蒸汽波机械义体头部核心"
	updated, err := st.UpdateAsset(ctx, a1.ID, a1.Revision, kernel.UpdateAssetPatch{
		Title:       &newTitle,
		Tags:        []domain.AssetTag{{NS: "style", Value: "vaporwave"}},
		ReplaceTags: true,
	})
	if err != nil {
		t.Fatalf("UpdateAsset FTS refresh: %v", err)
	}
	if updated.Revision != 2 {
		t.Fatalf("updated.Revision = %d, want 2", updated.Revision)
	}

	// Old title term "赛博朋克" should no longer match; new term "蒸汽波" MUST match!
	oldPage, err := st.ListAssets(ctx, kernel.ListAssetsQuery{
		Query:              "赛博朋克",
		IncludeRestricted:  true,
		IncludeUserPrivate: true,
	})
	if err != nil {
		t.Fatalf("ListAssets(old term): %v", err)
	}
	if oldPage.Total != 0 {
		t.Fatalf("expected 0 hits for replaced title term, got %d", oldPage.Total)
	}

	newPage, err := st.ListAssets(ctx, kernel.ListAssetsQuery{
		Query:              "蒸汽波",
		IncludeRestricted:  true,
		IncludeUserPrivate: true,
	})
	if err != nil {
		t.Fatalf("ListAssets(new term): %v", err)
	}
	if newPage.Total != 1 || newPage.Items[0].ID != a1.ID {
		t.Fatalf("expected 1 hit for updated CJK term '蒸汽波', got total=%d", newPage.Total)
	}
}

func TestRevisionConflict(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "weft.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	defer st.Close()

	asset, err := st.CreateAsset(ctx, domain.Asset{
		Kind:  domain.AssetKindReference,
		Title: "Initial",
	}, sampleBlob("3"))
	if err != nil {
		t.Fatalf("CreateAsset: %v", err)
	}
	if asset.Revision != 1 {
		t.Fatalf("initial revision = %d, want 1", asset.Revision)
	}

	// Missing precondition (rev <= 0) -> PRECONDITION_REQUIRED (428).
	t0 := "Nope"
	_, err = st.UpdateAsset(ctx, asset.ID, 0, kernel.UpdateAssetPatch{Title: &t0})
	apiErr, ok := domain.AsAPIError(err)
	if !ok || apiErr.Code != domain.ErrPreconditionRequired {
		t.Fatalf("expected PRECONDITION_REQUIRED, got %v", err)
	}

	// Valid rev 1 -> succeeds and bumps revision to 2.
	t1 := "Updated v2"
	v2, err := st.UpdateAsset(ctx, asset.ID, 1, kernel.UpdateAssetPatch{Title: &t1})
	if err != nil {
		t.Fatalf("UpdateAsset rev 1: %v", err)
	}
	if v2.Revision != 2 {
		t.Fatalf("revision after update = %d, want 2", v2.Revision)
	}

	// Stale rev 1 -> REVISION_CONFLICT (412) with current weak ETag W/"2".
	t2 := "Stale write"
	_, err = st.UpdateAsset(ctx, asset.ID, 1, kernel.UpdateAssetPatch{Title: &t2})
	apiErr, ok = domain.AsAPIError(err)
	if !ok || apiErr.Code != domain.ErrRevisionConflict {
		t.Fatalf("expected REVISION_CONFLICT, got %v", err)
	}
	if apiErr.Details["current"] != `W/"2"` {
		t.Fatalf("conflict details.current = %v, want W/\"2\"", apiErr.Details["current"])
	}

	// Stale rev 1 on DeleteAsset -> REVISION_CONFLICT (412).
	err = st.DeleteAsset(ctx, asset.ID, 1)
	apiErr, ok = domain.AsAPIError(err)
	if !ok || apiErr.Code != domain.ErrRevisionConflict {
		t.Fatalf("DeleteAsset stale rev expected REVISION_CONFLICT, got %v", err)
	}

	// Current rev 2 on DeleteAsset -> succeeds, and subsequent GetAsset returns NOT_FOUND.
	if err := st.DeleteAsset(ctx, asset.ID, 2); err != nil {
		t.Fatalf("DeleteAsset rev 2: %v", err)
	}
	_, err = st.GetAsset(ctx, asset.ID)
	apiErr, ok = domain.AsAPIError(err)
	if !ok || apiErr.Code != domain.ErrNotFound {
		t.Fatalf("GetAsset after soft-delete expected NOT_FOUND, got %v", err)
	}
}

func TestMigrationsUpDown(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "weft.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	defer st.Close()

	ver, err := migrate.Version(ctx, st.DB())
	if err != nil || ver != 4 {
		t.Fatalf("initial migration version = (%d, %v), want (4, nil)", ver, err)
	}

	// Verify WAL & foreign_keys PRAGMAs are active.
	var journalMode string
	if err := st.DB().QueryRowContext(ctx, `PRAGMA journal_mode;`).Scan(&journalMode); err != nil || !strings.EqualFold(journalMode, "wal") {
		t.Fatalf("PRAGMA journal_mode = (%q, %v), want wal", journalMode, err)
	}
	var fk int
	if err := st.DB().QueryRowContext(ctx, `PRAGMA foreign_keys;`).Scan(&fk); err != nil || fk != 1 {
		t.Fatalf("PRAGMA foreign_keys = (%d, %v), want 1", fk, err)
	}

	if err := migrate.Down(ctx, st.DB()); err != nil {
		t.Fatalf("migrate.Down: %v", err)
	}
	ver, err = migrate.Version(ctx, st.DB())
	if err != nil || ver != 0 {
		t.Fatalf("version after Down = (%d, %v), want (0, nil)", ver, err)
	}

	if err := migrate.Up(ctx, st.DB()); err != nil {
		t.Fatalf("migrate.Up after Down: %v", err)
	}
	ver, err = migrate.Version(ctx, st.DB())
	if err != nil || ver != 4 {
		t.Fatalf("version after re-Up = (%d, %v), want (4, nil)", ver, err)
	}
}

func TestCollectionsLinksReadOnlyAndBlobGC(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "weft.db")
	st, err := store.Open(ctx, dbPath)
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}

	// SourceLabel containing host absolute path MUST be sanitized before persistence.
	asset, err := st.CreateAsset(ctx, domain.Asset{
		Kind:        domain.AssetKindSlot,
		Slot:        domain.SlotHeadCore,
		Title:       "Hero Head",
		SourceLabel: "/Users/alice/Pictures/secret.png",
		Rights:      domain.RightsInternal,
	}, sampleBlob("4"))
	if err != nil {
		t.Fatalf("CreateAsset: %v", err)
	}
	if strings.Contains(asset.SourceLabel, "/Users/") {
		t.Fatalf("host path leaked into source_label: %q", asset.SourceLabel)
	}
	if !strings.HasPrefix(asset.ID, "ast_") {
		t.Fatalf("asset ID %q missing ast_ prefix", asset.ID)
	}

	// Collections + modular-visual-assets-v2 default inherit/forbid rules.
	kit, err := st.CreateCollection(ctx, domain.Collection{
		Kind: domain.CollectionSubjectKit,
		Name: "Hero Kit v1",
	})
	if err != nil {
		t.Fatalf("CreateCollection: %v", err)
	}
	if err := st.UpsertCollectionItem(ctx, domain.CollectionItem{
		CollectionID: kit.ID,
		AssetID:      asset.ID,
		Position:     1.5,
		BindingRole:  "identity_source",
	}); err != nil {
		t.Fatalf("UpsertCollectionItem: %v", err)
	}
	gotKit, err := st.GetCollection(ctx, kit.ID)
	if err != nil {
		t.Fatalf("GetCollection: %v", err)
	}
	if len(gotKit.Items) != 1 || gotKit.Items[0].Position != 1.5 {
		t.Fatalf("unexpected kit items: %+v", gotKit.Items)
	}
	var forbid []string
	if err := json.Unmarshal(gotKit.Items[0].ForbidJSON, &forbid); err != nil || len(forbid) == 0 {
		t.Fatalf("expected non-empty default forbid_json for identity_source, got %s", gotKit.Items[0].ForbidJSON)
	}

	// Template asset links: reject unversioned ref, accept versioned promptrepo:// ref.
	_, err = st.CreateLink(ctx, domain.TemplateAssetLink{
		AssetID:     asset.ID,
		RepoID:      "official",
		SolutionRef: "promptrepo://official/image/hero",
		Purpose:     domain.LinkCover,
	})
	if err == nil {
		t.Fatal("expected unversioned solution_ref to be rejected")
	}

	link, err := st.CreateLink(ctx, domain.TemplateAssetLink{
		AssetID:              asset.ID,
		RepoID:               "official",
		SolutionRef:          "promptrepo://official/image/hero@1.0.0-beta.1",
		Role:                 "main",
		Locale:               "en",
		Purpose:              domain.LinkCover,
		PinnedTemplateDigest: "sha256:abcdef",
	})
	if err != nil {
		t.Fatalf("CreateLink: %v", err)
	}
	links, err := st.ListLinks(ctx, "promptrepo://official/image/hero@1.0.0-beta.1", "main", "en")
	if err != nil || len(links) != 1 || links[0].ID != link.ID {
		t.Fatalf("ListLinks = (%+v, %v), want 1 link", links, err)
	}

	// Read-only fallback store must read cleanly and reject writes with DAEMON_REQUIRED.
	ro, err := store.OpenReadOnly(ctx, dbPath)
	if err != nil {
		t.Fatalf("OpenReadOnly: %v", err)
	}
	defer ro.Close()
	if _, err := ro.GetAsset(ctx, asset.ID); err != nil {
		t.Fatalf("OpenReadOnly GetAsset: %v", err)
	}
	_, err = ro.CreateCollection(ctx, domain.Collection{Kind: domain.CollectionBoard, Name: "Blocked"})
	apiErr, ok := domain.AsAPIError(err)
	if !ok || apiErr.Code != domain.ErrDaemonRequired {
		t.Fatalf("read-only write expected DAEMON_REQUIRED, got %v", err)
	}
	_ = ro.Close()

	// 30-day unreferenced blob GC:
	// Soft-delete asset -> GC before 30 days sweeps nothing; GC after 31 days sweeps the blob!
	if err := st.DeleteAsset(ctx, asset.ID, asset.Revision); err != nil {
		t.Fatalf("DeleteAsset for GC: %v", err)
	}
	sweptEarly, err := st.SweepUnreferencedBlobs(ctx, time.Now().UTC().Add(10*24*time.Hour), store.DefaultBlobGCRetention, nil)
	if err != nil || len(sweptEarly) != 0 {
		t.Fatalf("early GC swept %v (err=%v), want 0", sweptEarly, err)
	}
	var diskDeleted []string
	sweptLate, err := st.SweepUnreferencedBlobs(ctx, time.Now().UTC().Add(31*24*time.Hour), store.DefaultBlobGCRetention, func(sha string) error {
		diskDeleted = append(diskDeleted, sha)
		return nil
	})
	if err != nil || len(sweptLate) != 1 || sweptLate[0] != asset.BlobSHA256 || len(diskDeleted) != 1 {
		t.Fatalf("late GC swept=%v diskDeleted=%v err=%v", sweptLate, diskDeleted, err)
	}
	_ = st.Close()
}
