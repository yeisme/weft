package pack

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/evidence"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/ingest"
)

func makeTestPNG(t *testing.T, r, g, b uint8) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, 16, 16))
	for y := 0; y < 16; y++ {
		for x := 0; x < 16; x++ {
			img.SetNRGBA(x, y, color.NRGBA{R: r, G: g, B: b, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	return buf.Bytes()
}

func openTestVault(t *testing.T) (*ingest.Service, *Packer) {
	t.Helper()
	ctx := context.Background()
	svc, err := ingest.NewService(ctx, ingest.Config{
		VaultDir: filepath.Join(t.TempDir(), "vault"),
		Workers:  1,
	})
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}
	t.Cleanup(func() { _ = svc.Close() })
	packer, err := NewPackerFromService(svc)
	if err != nil {
		t.Fatalf("NewPackerFromService: %v", err)
	}
	return svc, packer
}

func TestWeftpackExportPrivacyStoreModeAndImport(t *testing.T) {
	ctx := context.Background()
	srcVault, srcPacker := openTestVault(t)

	// 1. Public-eligible asset in kit "demo".
	pubAsset, _, err := srcVault.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader:      bytes.NewReader(makeTestPNG(t, 200, 40, 40)),
		Kind:        domain.AssetKindSlot,
		Slot:        domain.SlotHeadCore,
		Title:       "Demo Head from /Users/alice/Desktop/head.png",
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
		SourceLabel: "Finder",
		Tags:        []domain.AssetTag{{NS: "style", Value: "studio"}},
	})
	if err != nil {
		t.Fatalf("ingest pub asset: %v", err)
	}

	// 2. User-private asset (MUST be excluded by default).
	privAsset, _, err := srcVault.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader:      bytes.NewReader(makeTestPNG(t, 40, 200, 40)),
		Kind:        domain.AssetKindReference,
		Title:       "Private Client Photo",
		Rights:      domain.RightsUserPrivate,
		Sensitivity: domain.SensitivityNormal,
	})
	if err != nil {
		t.Fatalf("ingest private asset: %v", err)
	}

	// 3. Restricted sensitivity asset (MUST be excluded by default).
	restrictedAsset, _, err := srcVault.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader:      bytes.NewReader(makeTestPNG(t, 40, 40, 200)),
		Kind:        domain.AssetKindReference,
		Title:       "Restricted Portrait",
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityRestricted,
	})
	if err != nil {
		t.Fatalf("ingest restricted asset: %v", err)
	}

	// Create kit "demo" containing all three assets.
	col, err := srcVault.CreateCollection(ctx, domain.Collection{
		Kind: domain.CollectionSubjectKit,
		Name: "demo",
	})
	if err != nil {
		t.Fatalf("CreateCollection: %v", err)
	}
	for i, aid := range []string{pubAsset.ID, privAsset.ID, restrictedAsset.ID} {
		if err := srcVault.UpsertCollectionItem(ctx, domain.CollectionItem{
			CollectionID: col.ID,
			AssetID:      aid,
			Position:     float64(i + 1),
			BindingRole:  "identity_source",
		}); err != nil {
			t.Fatalf("UpsertCollectionItem: %v", err)
		}
	}

	// Create link and evidence for pubAsset.
	_, err = srcVault.CreateLink(ctx, domain.TemplateAssetLink{
		AssetID:              pubAsset.ID,
		RepoID:               "official",
		SolutionRef:          "promptrepo://official/image/demo@1.0.0-beta.1",
		Role:                 "main",
		Locale:               "en",
		Purpose:              domain.LinkCover,
		PinnedTemplateDigest: "sha256:" + strings.Repeat("a", 64),
	})
	if err != nil {
		t.Fatalf("CreateLink: %v", err)
	}

	evStore, err := evidence.NewStore(srcVault.Store())
	if err != nil {
		t.Fatalf("NewStore evidence: %v", err)
	}
	_, err = evStore.Record(ctx, evidence.RecordInput{
		OutputAssetID:  pubAsset.ID,
		SolutionRef:    "promptrepo://official/image/demo@1.0.0-beta.1",
		Role:           "main",
		Locale:         "en",
		TemplateDigest: "sha256:" + strings.Repeat("a", 64),
		Variables:      map[string]any{"subject": "demo", "api_key": "sk-secret-1234"},
		Canonical:      true,
	})
	if err != nil {
		t.Fatalf("Record evidence: %v", err)
	}

	packPath := filepath.Join(t.TempDir(), "demo.weftpack")
	expRes, err := srcPacker.Export(ctx, ExportOptions{
		Kit:        "demo",
		OutputPath: packPath,
	})
	if err != nil {
		t.Fatalf("Export: %v", err)
	}
	if expRes.AssetCount != 1 || expRes.BlobCount != 1 || expRes.SkippedPrivate != 2 {
		t.Fatalf("unexpected export privacy filter counts: %+v", expRes)
	}
	if expRes.LinkCount != 1 || expRes.EvidenceCount != 1 || expRes.CollectionCount != 1 {
		t.Fatalf("unexpected export entity counts: %+v", expRes)
	}

	// Verify ZIP entries are store-mode (zip.Store) and manifest has zero host paths!
	zr, err := zip.OpenReader(packPath)
	if err != nil {
		t.Fatalf("open zip: %v", err)
	}
	for _, f := range zr.File {
		if f.Method != zip.Store {
			t.Errorf("entry %s used compression method %d, expected zip.Store (%d)", f.Name, f.Method, zip.Store)
		}
		if f.Name == "manifest.json" {
			rc, _ := f.Open()
			raw, _ := io.ReadAll(rc)
			_ = rc.Close()
			if strings.Contains(string(raw), "/Users/") || strings.Contains(string(raw), "/private/") {
				t.Errorf("manifest.json leaked host path: %s", string(raw))
			}
		}
	}
	_ = zr.Close()

	// Same-vault dry-run import MUST report conflicts == 0 and deduplicated cleanly!
	sameDry, err := srcPacker.Import(ctx, ImportOptions{InputPath: packPath, DryRun: true})
	if err != nil {
		t.Fatalf("same-vault dry-run import: %v", err)
	}
	if sameDry.Conflicts != 0 || sameDry.BlobsVerified != 1 || sameDry.Deduplicated < 1 {
		t.Fatalf("unexpected same-vault dry-run result: %+v", sameDry)
	}

	// Import into a brand-new target Vault: DryRun first MUST make ZERO DB/CAS writes!
	dstVault, dstPacker := openTestVault(t)
	dryRes, err := dstPacker.Import(ctx, ImportOptions{InputPath: packPath, DryRun: true})
	if err != nil {
		t.Fatalf("dst dry-run import: %v", err)
	}
	if dryRes.Conflicts != 0 || dryRes.Imported != 1 || dryRes.BlobsVerified != 1 {
		t.Fatalf("unexpected dst dry-run result: %+v", dryRes)
	}
	pageAfterDry, err := dstVault.ListAssets(ctx, kernel.ListAssetsQuery{IncludeRestricted: true, IncludeUserPrivate: true})
	if err != nil {
		t.Fatalf("ListAssets after dry-run: %v", err)
	}
	if pageAfterDry.Total != 0 {
		t.Fatalf("dry-run wrote %d assets to DB!", pageAfterDry.Total)
	}
	if dstVault.CAS().Exists(pubAsset.BlobSHA256) {
		t.Fatalf("dry-run wrote blob to CAS!")
	}

	// Real import into target Vault succeeds cleanly.
	impRes, err := dstPacker.Import(ctx, ImportOptions{InputPath: packPath, DryRun: false})
	if err != nil {
		t.Fatalf("dst real import: %v", err)
	}
	if impRes.Conflicts != 0 || impRes.Imported != 1 || impRes.LinksImported != 1 || impRes.CollectionsImported != 1 || impRes.EvidenceImported != 1 {
		t.Fatalf("unexpected dst import result: %+v", impRes)
	}
	if !dstVault.CAS().Exists(pubAsset.BlobSHA256) {
		t.Fatalf("expected imported blob to exist in target CAS")
	}

	// Re-importing same pack into target Vault deduplicates everything with 0 conflicts.
	reImp, err := dstPacker.Import(ctx, ImportOptions{InputPath: packPath, DryRun: false})
	if err != nil {
		t.Fatalf("re-import: %v", err)
	}
	if reImp.Conflicts != 0 || reImp.Imported != 0 || reImp.Deduplicated < 1 || reImp.BlobsDeduplicated != 1 {
		t.Fatalf("unexpected re-import dedupe result: %+v", reImp)
	}
}

func TestWeftpackImportRemapsConflictingIDsAndRejectsCorruptChecksum(t *testing.T) {
	ctx := context.Background()
	srcVault, srcPacker := openTestVault(t)
	dstVault, dstPacker := openTestVault(t)

	// Ingest asset A in srcVault with explicit ID "ast_SHAREDID".
	pngA := makeTestPNG(t, 10, 20, 30)
	infoA, err := srcVault.CAS().Put(bytes.NewReader(pngA))
	if err != nil {
		t.Fatalf("cas put A: %v", err)
	}
	_, err = srcVault.Store().CreateAsset(ctx, domain.Asset{
		ID:          "ast_SHAREDID",
		Kind:        domain.AssetKindSlot,
		Slot:        domain.SlotHeadCore,
		Title:       "Source Asset A",
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
	}, domain.BlobMeta{SHA256: infoA.SHA256, Size: infoA.Size, MIME: infoA.MIME, Width: infoA.Width, Height: infoA.Height})
	if err != nil {
		t.Fatalf("create src asset: %v", err)
	}

	// Ingest DIFFERENT blob B in dstVault with the SAME ID "ast_SHAREDID".
	pngB := makeTestPNG(t, 220, 180, 90)
	infoB, err := dstVault.CAS().Put(bytes.NewReader(pngB))
	if err != nil {
		t.Fatalf("cas put B: %v", err)
	}
	_, err = dstVault.Store().CreateAsset(ctx, domain.Asset{
		ID:          "ast_SHAREDID",
		Kind:        domain.AssetKindSlot,
		Slot:        domain.SlotBodyCore,
		Title:       "Dest Asset B",
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
	}, domain.BlobMeta{SHA256: infoB.SHA256, Size: infoB.Size, MIME: infoB.MIME, Width: infoB.Width, Height: infoB.Height})
	if err != nil {
		t.Fatalf("create dst asset: %v", err)
	}

	packPath := filepath.Join(t.TempDir(), "remap.weftpack")
	if _, err := srcPacker.Export(ctx, ExportOptions{OutputPath: packPath}); err != nil {
		t.Fatalf("export: %v", err)
	}

	res, err := dstPacker.Import(ctx, ImportOptions{InputPath: packPath})
	if err != nil {
		t.Fatalf("import remap: %v", err)
	}
	if res.Remapped != 1 || res.Conflicts != 0 || res.AssetIDMap["ast_SHAREDID"] == "ast_SHAREDID" || res.AssetIDMap["ast_SHAREDID"] == "" {
		t.Fatalf("expected conflicting asset ID to be remapped cleanly, got: %+v", res)
	}

	// Tampered blob checksum inside zip MUST be rejected!
	corruptPath := filepath.Join(t.TempDir(), "corrupt.weftpack")
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	mBytes, _ := json.Marshal(Manifest{Schema: SchemaVersion})
	w1, _ := zw.CreateHeader(&zip.FileHeader{Name: "manifest.json", Method: zip.Store})
	_, _ = w1.Write(mBytes)
	fakeSHA := strings.Repeat("b", 64)
	w2, _ := zw.CreateHeader(&zip.FileHeader{Name: "objects/sha256/" + fakeSHA, Method: zip.Store})
	_, _ = w2.Write([]byte("not matching sha256"))
	_ = zw.Close()
	if err := os.WriteFile(corruptPath, buf.Bytes(), 0o600); err != nil {
		t.Fatalf("write corrupt pack: %v", err)
	}

	_, err = dstPacker.Import(ctx, ImportOptions{InputPath: corruptPath, DryRun: true})
	if err == nil {
		t.Fatal("expected checksum mismatch error on tampered weftpack")
	}
}

func TestPushS101DiffPackAndSSHValidation(t *testing.T) {
	ctx := context.Background()
	srcVault, srcPacker := openTestVault(t)
	remoteVault, remotePacker := openTestVault(t)

	// Ingest 2 public assets locally; pre-seed 1 of them on remoteVault.
	png1 := makeTestPNG(t, 11, 22, 33)
	png2 := makeTestPNG(t, 77, 88, 99)

	a1, _, err := srcVault.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader:      bytes.NewReader(png1),
		Kind:        domain.AssetKindReference,
		Title:       "Already On Remote",
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
	})
	if err != nil {
		t.Fatalf("ingest a1: %v", err)
	}
	a2, _, err := srcVault.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader:      bytes.NewReader(png2),
		Kind:        domain.AssetKindReference,
		Title:       "Only Local",
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
	})
	if err != nil {
		t.Fatalf("ingest a2: %v", err)
	}
	if _, _, err := remoteVault.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader:      bytes.NewReader(png1),
		Kind:        domain.AssetKindReference,
		Title:       "Already On Remote",
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
	}); err != nil {
		t.Fatalf("seed remote vault: %v", err)
	}

	// Reject malicious SSH host and remote path injections.
	if _, err := srcPacker.PushS101(ctx, PushOptions{RemoteHost: "-oProxyCommand=id", RemotePath: "/srv/weft"}); err == nil {
		t.Fatal("expected rejection of leading-dash SSH host")
	}
	if _, err := srcPacker.PushS101(ctx, PushOptions{RemoteHost: "s101", RemotePath: "/srv/weft; rm -rf /"}); err == nil {
		t.Fatal("expected rejection of shell metacharacter in remote path")
	}

	// Inject fake SSH runner wired to remotePacker!
	var recordedArgs [][]string
	var streamedPackBytes []byte
	runner := SSHRunnerFunc(func(ctx context.Context, args []string, stdin io.Reader) ([]byte, []byte, error) {
		recordedArgs = append(recordedArgs, append([]string(nil), args...))
		// Verify hardening flags on EVERY SSH invocation: -o BatchMode=yes and -- <host>.
		joined := strings.Join(args, " ")
		if !strings.Contains(joined, "-o BatchMode=yes") || !strings.Contains(joined, "-- s101") {
			t.Fatalf("missing required SSH hardening flags in argv: %v", args)
		}
		if strings.Contains(joined, "weft.db") || strings.Contains(joined, "rsync") {
			t.Fatalf("forbidden SQLite/rsync invocation in SSH argv: %v", args)
		}
		if strings.Contains(joined, "vault blobs") {
			shas, lErr := remotePacker.ListLocalBlobSHA256s(ctx)
			if lErr != nil {
				return nil, nil, lErr
			}
			out, _ := json.Marshal(shas)
			return out, nil, nil
		}
		if strings.Contains(joined, "vault import") {
			raw, _ := io.ReadAll(stdin)
			streamedPackBytes = raw
			impRes, iErr := remotePacker.ImportFromReader(ctx, bytes.NewReader(raw), ImportOptions{DryRun: false})
			if iErr != nil {
				return nil, nil, iErr
			}
			out, _ := json.Marshal(impRes)
			return out, nil, nil
		}
		t.Fatalf("unexpected SSH command: %v", args)
		return nil, nil, nil
	})

	pushRes, err := srcPacker.PushS101(ctx, PushOptions{
		RemoteHost: "s101",
		RemotePath: "/srv/weft/data",
		Runner:     runner,
	})
	if err != nil {
		t.Fatalf("PushS101: %v", err)
	}
	if len(recordedArgs) != 2 {
		t.Fatalf("expected 2 SSH calls (list blobs + stream import), got %d", len(recordedArgs))
	}
	if pushRes.BlobsSent != 1 || pushRes.BlobsSkippedRemote != 1 || pushRes.ExportedAssets != 2 {
		t.Fatalf("expected diff pack to send only 1 missing blob and skip 1 remote blob, got %+v", pushRes)
	}
	if !remoteVault.CAS().Exists(a2.BlobSHA256) {
		t.Fatalf("expected missing blob %s to be imported into remote CAS", a2.BlobSHA256)
	}

	// Verify the streamed diff .weftpack contained ONLY a2's blob and NOT a1's blob!
	zr, err := zip.NewReader(bytes.NewReader(streamedPackBytes), int64(len(streamedPackBytes)))
	if err != nil {
		t.Fatalf("inspect streamed diff pack: %v", err)
	}
	foundA1, foundA2 := false, false
	for _, zf := range zr.File {
		if zf.Name == "objects/sha256/"+a1.BlobSHA256 {
			foundA1 = true
		}
		if zf.Name == "objects/sha256/"+a2.BlobSHA256 {
			foundA2 = true
		}
	}
	if foundA1 || !foundA2 {
		t.Fatalf("diff pack mismatch: foundA1=%v (want false), foundA2=%v (want true)", foundA1, foundA2)
	}

	// Sanity check unused import guard.
	sum := sha256.Sum256(png2)
	if !cas.IsValidSHA256(hex.EncodeToString(sum[:])) {
		t.Fatal("invalid sha256")
	}
}

func TestDramaPackExportSkipsDeletedAssetsAndCollections(t *testing.T) {
	ctx := context.Background()
	vault, packer := openTestVault(t)

	liveAsset, _, err := vault.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader:      bytes.NewReader(makeTestPNG(t, 12, 180, 140)),
		Kind:        domain.AssetKindSlot,
		Slot:        domain.SlotHeadCore,
		Title:       "Live Character Asset",
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
	})
	if err != nil {
		t.Fatalf("IngestAsset: %v", err)
	}

	proj, err := vault.CreateDramaProject(ctx, domain.DramaProject{
		Title: "Stale Link Regression Drama",
		Genre: "cinematic",
		Items: []domain.DramaStageItem{
			{
				Stage:           "character",
				Position:        1,
				Title:           "Hero Card",
				KitCollectionID: "col_missing_deleted",
				LinkedAssetIDs:  []string{liveAsset.ID, "ast_missing_deleted"},
				Status:          "ready",
			},
		},
	})
	if err != nil {
		t.Fatalf("CreateDramaProject: %v", err)
	}

	var buf bytes.Buffer
	res, err := packer.ExportToWriter(ctx, &buf, ExportOptions{
		Project:  &proj,
		PackMeta: &PackMeta{Name: proj.Title, Tier: "pro"},
	})
	if err != nil {
		t.Fatalf("ExportToWriter with stale links: %v", err)
	}
	if res.Schema != SchemaVersionV2 || res.AssetCount != 1 {
		t.Fatalf("unexpected export result: %+v", res)
	}

	imp, err := packer.ImportFromReader(ctx, bytes.NewReader(buf.Bytes()), ImportOptions{DryRun: true})
	if err != nil {
		t.Fatalf("ImportFromReader dry_run: %v", err)
	}
	if imp.Schema != SchemaVersionV2 || imp.ProjectsImported != 1 || imp.ItemsImported != 1 {
		t.Fatalf("unexpected dry_run import result: %+v", imp)
	}
}
