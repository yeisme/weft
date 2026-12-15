package store_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/yeisme/weft/internal/vault/store"
)

func TestShareLedgerPersistsMetadataWithoutListingCodes(t *testing.T) {
	ctx := context.Background()
	s, err := store.Open(ctx, filepath.Join(t.TempDir(), "vault.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	series, err := s.CreateShareSeries(ctx, "project", "missing-project", "Demo", "sealed", "en")
	if err != nil {
		t.Fatal(err)
	}
	if series.LatestVersion != 0 || series.Visibility != "sealed" {
		t.Fatalf("series = %+v", series)
	}
	if err := s.AddShareVersion(ctx, store.ShareVersionRecord{SeriesID: series.ID, Version: 1, ContentSHA256: "abc", AssetCount: 2, Bytes: 42}); err != nil {
		t.Fatal(err)
	}
	got, err := s.GetShareSeries(ctx, series.ID)
	if err != nil || got.LatestVersion != 1 {
		t.Fatalf("GetShareSeries = %+v, %v", got, err)
	}
	codes, err := s.ListShareCodes(ctx, series.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(codes) != 0 {
		t.Fatalf("codes = %+v", codes)
	}
}
