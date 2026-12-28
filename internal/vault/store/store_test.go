package store_test

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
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

func TestCreatorAssetsTagsUndoAndProjects(t *testing.T) {
	ctx := context.Background()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "weft.db"))
	if err != nil {
		t.Fatalf("store.Open: %v", err)
	}
	defer st.Close()

	a1, err := st.CreateAsset(ctx, domain.Asset{
		Title:       "赛博朋克灵感参考",
		Note:        "Minimalist layout study",
		Stage:       domain.StageSpark,
		Rating:      4,
		SourceType:  domain.SourceWeb,
		SourceURL:   "https://sooty.app",
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
		Tags:        []domain.AssetTag{{NS: "tag", Value: "灵感"}, {NS: "site", Value: "sooty"}},
	}, sampleBlob("1"))
	if err != nil {
		t.Fatalf("CreateAsset a1: %v", err)
	}
	a2, err := st.CreateAsset(ctx, domain.Asset{
		Title:       "Go Bitset Notes",
		Stage:       domain.StageCurated,
		SourceType:  domain.SourceCLI,
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
		Tags:        []domain.AssetTag{{NS: "tag", Value: "ai"}},
	}, sampleBlob("2"))
	if err != nil {
		t.Fatalf("CreateAsset a2: %v", err)
	}

	// Verify batched ListAssets & CJK/short queries
	page, err := st.ListAssets(ctx, kernel.ListAssetsQuery{Query: "灵感", IncludeRestricted: true, IncludeUserPrivate: true})
	if err != nil || page.Total != 1 || page.Items[0].ID != a1.ID || len(page.Items[0].Tags) != 2 {
		t.Fatalf("ListAssets CJK = %+v err=%v", page, err)
	}

	// Optimistic locking conflict check
	newTitle := "Updated Title"
	if _, err := st.UpdateAsset(ctx, a1.ID, 99, kernel.UpdateAssetPatch{Title: &newTitle}); err == nil {
		t.Fatal("expected revision conflict")
	}

	// Tag group + rename + merge + undo
	grp, err := st.CreateTagGroup(ctx, "Topics", "#2563EB")
	if err != nil || grp.ID == "" {
		t.Fatalf("CreateTagGroup: %+v %v", grp, err)
	}
	if _, err := st.UpsertTagMeta(ctx, "ai", &grp.ID, nil, nil); err != nil {
		t.Fatalf("UpsertTagMeta: %v", err)
	}
	aff, chgID, _, err := st.RenameTag(ctx, "ai", "agentic", "user")
	if err != nil || aff != 1 || chgID == "" {
		t.Fatalf("RenameTag = (%d, %q, %v)", aff, chgID, err)
	}
	gotA2, _ := st.GetAsset(ctx, a2.ID)
	if len(gotA2.Tags) != 1 || gotA2.Tags[0].Key() != "agentic" {
		t.Fatalf("expected renamed tag agentic, got %+v", gotA2.Tags)
	}
	undoneID, restored, err := st.UndoChange(ctx, chgID)
	if err != nil || undoneID != chgID || len(restored) != 1 {
		t.Fatalf("UndoChange = (%q, %v, %v)", undoneID, restored, err)
	}
	gotA2, _ = st.GetAsset(ctx, a2.ID)
	if len(gotA2.Tags) != 1 || gotA2.Tags[0].Key() != "ai" {
		t.Fatalf("expected tag restored to ai after undo, got %+v", gotA2.Tags)
	}

	// Batch mutation + undo
	curated := domain.StageCurated
	batchRes, err := st.BatchMutateAssets(ctx, store.BatchMutationSpec{
		Actor:    "mcp",
		AssetIDs: []string{a1.ID},
		Stage:    &curated,
		AddTags:  []domain.AssetTag{{NS: "tag", Value: "featured"}},
	})
	if err != nil || len(batchRes.UpdatedIDs) != 1 || batchRes.ChangeID == "" {
		t.Fatalf("BatchMutateAssets = (%+v, %v)", batchRes, err)
	}
	gotA1, _ := st.GetAsset(ctx, a1.ID)
	if gotA1.Stage != domain.StageCurated {
		t.Fatalf("expected curated stage, got %s", gotA1.Stage)
	}
	if _, _, err := st.UndoChange(ctx, ""); err != nil {
		t.Fatalf("UndoChange latest: %v", err)
	}
	gotA1, _ = st.GetAsset(ctx, a1.ID)
	if gotA1.Stage != domain.StageSpark {
		t.Fatalf("expected stage restored to spark, got %s", gotA1.Stage)
	}

	// Creator Project + asset link + promote cascade + HydrateAllForIndex
	proj, err := st.CreateProject(ctx, domain.CreatorProject{
		Title:       "SOOTY UI Kit",
		Summary:     "Minimalist tokens",
		Stage:       domain.ProjectBuilding,
		MarkdownDoc: "# Spec\nweft://asset/" + a1.ID,
		LicenseTier: domain.LicensePaid,
		PriceCents:  2900,
	}, []string{a1.ID})
	if err != nil || proj.ID == "" || len(proj.Assets) != 1 {
		t.Fatalf("CreateProject = (%+v, %v)", proj, err)
	}
	promoted, cascaded, err := st.PromoteProject(ctx, proj.ID, domain.ProjectRealized, true)
	if err != nil || promoted.Stage != domain.ProjectRealized || len(cascaded) != 1 {
		t.Fatalf("PromoteProject = (%+v, %v, %v)", promoted, cascaded, err)
	}

	snap, err := st.HydrateAllForIndex(ctx)
	if err != nil || len(snap.Assets) != 2 || len(snap.Collections) < 4 || len(snap.Projects) != 1 {
		t.Fatalf("HydrateAllForIndex = (assets=%d cols=%d projs=%d) err=%v", len(snap.Assets), len(snap.Collections), len(snap.Projects), err)
	}
}

func TestReadOnlyAndBlobGC(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "ro.db")
	rw, err := store.Open(ctx, dbPath)
	if err != nil {
		t.Fatal(err)
	}
	a, err := rw.CreateAsset(ctx, domain.Asset{Title: "GC target"}, sampleBlob("9"))
	if err != nil {
		t.Fatal(err)
	}
	if err := rw.DeleteAsset(ctx, a.ID, a.Revision); err != nil {
		t.Fatal(err)
	}
	// What lies in the trash can be put back, however long it has been there.
	later := time.Now().UTC().Add(100 * 24 * time.Hour)
	if swept, err := rw.SweepUnreferencedBlobs(ctx, later, store.DefaultBlobGCRetention, nil); err != nil || len(swept) != 0 {
		t.Fatalf("with the asset in the trash: SweepUnreferencedBlobs = (%v, %v)", swept, err)
	}
	if back, err := rw.RestoreTrash(ctx, store.RestoreSpec{AssetIDs: []string{a.ID}}); err != nil || len(back.RestoredIDs) != 1 {
		t.Fatalf("put back after the clean-up: %+v, %v", back, err)
	}
	// Content without any asset, as after an import that broke off, goes once it is old enough.
	left := sampleBlob("7")
	if _, err := rw.DB().ExecContext(ctx, `INSERT INTO blobs(sha256,size,mime,media_kind,created_at) VALUES(?,?,?,?,?)`,
		left.SHA256, left.Size, left.MIME, "image", time.Now().UTC().Format(time.RFC3339Nano)); err != nil {
		t.Fatal(err)
	}
	if swept, err := rw.SweepUnreferencedBlobs(ctx, time.Now().UTC(), store.DefaultBlobGCRetention, nil); err != nil || len(swept) != 0 {
		t.Fatalf("just stored: SweepUnreferencedBlobs = (%v, %v)", swept, err)
	}
	if swept, err := rw.SweepUnreferencedBlobs(ctx, later, store.DefaultBlobGCRetention, nil); err != nil || len(swept) != 1 || swept[0] != left.SHA256 {
		t.Fatalf("SweepUnreferencedBlobs = (%v, %v), want %s", swept, err, left.SHA256)
	}
	_ = rw.Close()

	ro, err := store.OpenReadOnly(ctx, dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer ro.Close()
	if _, err := ro.CreateAsset(ctx, domain.Asset{Title: "fail"}, sampleBlob("8")); err == nil {
		t.Fatal("expected read-only error")
	}
}
