package pack_test

import (
	"bytes"
	"context"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/pack"
)

func TestCreatorPackExportPrivacyAndRoundTrip(t *testing.T) {
	ctx := context.Background()
	srcVault, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(t.TempDir(), "src")})
	if err != nil {
		t.Fatal(err)
	}
	defer srcVault.Close()

	pubAsset, _, err := srcVault.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: "guide.md",
		Reader:       strings.NewReader("# Creator Guide\nReusable design system tokens."),
		Title:        "Creator Guide",
		Stage:        domain.StageRealized,
		Rights:       domain.RightsPublicEval,
		Sensitivity:  domain.SensitivityNormal,
	})
	if err != nil {
		t.Fatal(err)
	}
	privAsset, _, err := srcVault.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: "private.md",
		Reader:       strings.NewReader("Secret personal notes"),
		Title:        "Private Note",
		Rights:       domain.RightsUserPrivate,
		Sensitivity:  domain.SensitivityRestricted,
	})
	if err != nil {
		t.Fatal(err)
	}

	proj, err := srcVault.Store().CreateProject(ctx, domain.CreatorProject{
		Title:       "Token Starter Pack",
		Stage:       domain.ProjectMonetized,
		LicenseTier: domain.LicensePaid,
		PriceCents:  1900,
	}, []string{pubAsset.ID, privAsset.ID})
	if err != nil {
		t.Fatal(err)
	}

	packer, err := pack.NewPackerFromService(srcVault)
	if err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	expRes, err := packer.ExportToWriter(ctx, &buf, pack.ExportOptions{ProjectID: proj.ID})
	if err != nil {
		t.Fatalf("ExportToWriter: %v", err)
	}
	if expRes.AssetCount != 1 || expRes.SkippedPrivate != 1 || expRes.ProjectCount != 1 {
		t.Fatalf("unexpected export privacy result: %+v", expRes)
	}

	// Import into a brand new target vault
	dstVault, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(t.TempDir(), "dst")})
	if err != nil {
		t.Fatal(err)
	}
	defer dstVault.Close()
	dstPacker, _ := pack.NewPackerFromService(dstVault)

	impRes, err := dstPacker.ImportFromReaderAt(ctx, bytes.NewReader(buf.Bytes()), int64(buf.Len()), false)
	if err != nil {
		t.Fatalf("ImportFromReaderAt: %v", err)
	}
	if impRes.Imported != 1 || impRes.BlobsVerified != 1 || impRes.ProjectsImported != 1 {
		t.Fatalf("unexpected import result: %+v", impRes)
	}

	// Second import deduplicates cleanly
	impRes2, err := dstPacker.ImportFromReaderAt(ctx, bytes.NewReader(buf.Bytes()), int64(buf.Len()), false)
	if err != nil || impRes2.Deduplicated != 1 || impRes2.BlobsDeduplicated != 1 {
		t.Fatalf("expected deduplicated second import, got %+v err=%v", impRes2, err)
	}
}
