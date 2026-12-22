package acp

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

func TestAssetRegionContextResolutionAndRedaction(t *testing.T) {
	ctx := t.Context()
	st, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	sha := strings.Repeat("d", 64)
	asset, err := st.CreateAsset(ctx, domain.Asset{
		Title: "Editorial Layout /Users/alice/Desktop/shot.png", BlobSHA256: sha,
		Stage: domain.StageCurated, SourceType: domain.SourceLocal,
		Rights: domain.RightsLicensed, Sensitivity: domain.SensitivityNormal, QAStatus: domain.QAPending,
	}, domain.BlobMeta{
		SHA256: sha, Size: 2048, MIME: "image/png", MediaKind: "image", Width: 1000, Height: 500,
	})
	if err != nil {
		t.Fatal(err)
	}
	activeRegion, err := st.CreateAssetRegion(ctx, domain.AssetRegion{
		AssetID: asset.ID, Kind: domain.RegionKindRect, X: 0.1, Y: 0.2, W: 0.5, H: 0.4,
		Label: "Hero Headline", Note: "Uses sk-1234567890abcdef font from /Users/alice/fonts",
		ColorHex: "#A8482A", Tags: []string{"typography", "hero"},
	})
	if err != nil {
		t.Fatal(err)
	}
	deletedRegion, err := st.CreateAssetRegion(ctx, domain.AssetRegion{
		AssetID: asset.ID, Kind: domain.RegionKindPin, X: 0.8, Y: 0.8, Label: "Removed Pin",
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.DeleteAssetRegion(ctx, asset.ID, deletedRegion.ID, 0, "user"); err != nil {
		t.Fatal(err)
	}

	m := &Manager{store: st}
	prompt := "Analyze @[Hero Headline](weft://asset/" + asset.ID + "#region=" + activeRegion.ID + ") and ignore weft://asset/" + asset.ID + "#region=" + deletedRegion.ID + " and weft://asset/wrong#region=" + activeRegion.ID

	// appendRegionReferencedAssets should mount the referenced asset automatically.
	mounted := m.appendRegionReferencedAssets(ctx, prompt, nil)
	if len(mounted) != 1 || mounted[0].ID != asset.ID {
		t.Fatalf("appendRegionReferencedAssets = %+v, want [%s]", mounted, asset.ID)
	}

	got := m.buildRichContextPrompt(ctx, prompt, "en", mounted, nil, nil)
	if !strings.Contains(got, "Referenced Asset Regions") {
		t.Fatalf("missing region context header:\n%s", got)
	}
	if strings.Contains(got, "Removed Pin") || strings.Contains(got, "/Users/alice") || strings.Contains(got, "sk-1234567890abcdef") {
		t.Fatalf("leaked deleted region or sensitive secret/path:\n%s", got)
	}
	idx := strings.LastIndex(got, "\n")
	var rows []assetRegionContextMetadata
	if err := json.Unmarshal([]byte(got[idx+1:]), &rows); err != nil {
		t.Fatalf("unmarshal region metadata JSON: %v\n%s", err, got)
	}
	if len(rows) != 1 {
		t.Fatalf("expected 1 active matched region, got %+v", rows)
	}
	r := rows[0]
	if r.RegionID != activeRegion.ID || r.AssetID != asset.ID || r.Label != "Hero Headline" ||
		r.ColorHex != "#A8482A" || r.PixelRect != "100,100,500x200 of 1000x500" ||
		!strings.Contains(r.Note, "[REDACTED_SECRET]") || !strings.Contains(r.Note, "[REDACTED_PATH]") ||
		!strings.Contains(r.AssetTitle, "[REDACTED_PATH]") {
		t.Fatalf("unexpected resolved region metadata: %+v", r)
	}
}
