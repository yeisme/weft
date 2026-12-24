package watch_test

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/watch"
)

func makePNGBytes(t *testing.T, c color.RGBA) []byte {
	t.Helper()
	var buf bytes.Buffer
	img := image.NewRGBA(image.Rect(0, 0, 8, 8))
	for y := 0; y < 8; y++ {
		for x := 0; x < 8; x++ {
			img.Set(x, y, c)
		}
	}
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	return buf.Bytes()
}

func TestValidateWatchDirSafetyAndPermissions(t *testing.T) {
	root := t.TempDir()
	dataDir := filepath.Join(root, "weft-data")
	watchDir := filepath.Join(root, "screenshots")
	nestedInData := filepath.Join(dataDir, "vault")
	if err := os.MkdirAll(nestedInData, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(watchDir, 0o755); err != nil {
		t.Fatal(err)
	}

	// Valid sibling directory succeeds.
	got, err := watch.ValidateWatchDir(watchDir, dataDir)
	if err != nil || got == "" {
		t.Fatalf("ValidateWatchDir(valid) = (%q, %v)", got, err)
	}

	// Reject filesystem root, system directories, WEFT_DATA itself, child of WEFT_DATA, parent of WEFT_DATA.
	forbidden := []string{
		"/",
		"/etc",
		"/usr",
		"/bin",
		"/var",
		dataDir,
		nestedInData,
		root, // parent of WEFT_DATA would self-ingest WEFT_DATA
	}
	if runtime.GOOS == "darwin" {
		forbidden = append(forbidden, "/System", "/Library")
	}
	for _, bad := range forbidden {
		if _, err := os.Stat(bad); err != nil {
			continue
		}
		if res, err := watch.ValidateWatchDir(bad, dataDir); err == nil {
			t.Fatalf("expected %q to be rejected, got %q", bad, res)
		}
	}

	// ConfigStore must persist strictly at ${WEFT_DATA}/watch_folders.json with 0600 permissions.
	cs := watch.NewConfigStore(dataDir)
	rule, err := cs.Add(watch.AddRuleInput{
		Path:      watchDir,
		Tags:      []string{"screenshot", "inbox"},
		Stage:     "curated",
		Recursive: true,
	})
	if err != nil {
		t.Fatalf("ConfigStore.Add: %v", err)
	}
	if rule.ID == "" || !rule.Enabled || !rule.Recursive || rule.Stage != "curated" {
		t.Fatalf("unexpected rule: %+v", rule)
	}
	info, err := os.Stat(filepath.Join(dataDir, watch.ConfigFileName))
	if err != nil {
		t.Fatalf("stat watch_folders.json: %v", err)
	}
	if runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Fatalf("watch_folders.json perm = %o, want 0600", info.Mode().Perm())
	}

	// Duplicate path rejected.
	if _, err := cs.Add(watch.AddRuleInput{Path: watchDir}); err == nil {
		t.Fatal("expected duplicate watch folder to be rejected")
	}
}

func TestWatcherDebounceDedupeRecursiveAndSymlinkEscape(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	dataDir := filepath.Join(root, "weft-data")
	watchDir := filepath.Join(root, "inspo")
	subDir := filepath.Join(watchDir, "nested")
	outsideDir := filepath.Join(root, "outside")
	for _, d := range []string{dataDir, subDir, outsideDir} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}

	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(dataDir, "vault"), Workers: 1})
	if err != nil {
		t.Fatal(err)
	}
	defer vaultSvc.Close()
	idx := index.New()
	_ = idx.Hydrate(ctx, vaultSvc.Store())

	col, err := vaultSvc.Store().CreateCollection(ctx, domain.Collection{Name: "Inspo Watch", Kind: domain.CollectionFolder})
	if err != nil {
		t.Fatal(err)
	}

	now := time.Now().UTC()
	svc := watch.NewService(dataDir, vaultSvc, idx, nil, watch.Options{
		DebounceWindow: 2 * time.Second,
		Now:            func() time.Time { return now },
	})

	rule, err := svc.Config().Add(watch.AddRuleInput{
		Path:         watchDir,
		CollectionID: col.ID,
		Tags:         []string{"inspo"},
		Stage:        "curated",
		Recursive:    false,
	})
	if err != nil {
		t.Fatal(err)
	}

	// Write fresh PNG + nested PNG + escaping symlink + dotfile + partial download.
	png1 := makePNGBytes(t, color.RGBA{180, 70, 40, 255})
	png2 := makePNGBytes(t, color.RGBA{40, 120, 180, 255})
	topFile := filepath.Join(watchDir, "shot1.png")
	nestedFile := filepath.Join(subDir, "shot2.png")
	outsideFile := filepath.Join(outsideDir, "secret.png")
	if err := os.WriteFile(topFile, png1, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(nestedFile, png2, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(outsideFile, makePNGBytes(t, color.RGBA{9, 9, 9, 255}), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(watchDir, ".hidden.png"), png1, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(watchDir, "writing.crdownload"), png1, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outsideFile, filepath.Join(watchDir, "escape.png")); err != nil {
		t.Fatal(err)
	}
	// Set mtime to "now" so debounce triggers on first non-immediate scan.
	_ = os.Chtimes(topFile, now, now)

	// 1. First background scan: fresh file is debounced (skipped), symlink is rejected, nested skipped because recursive=false.
	r1, err := svc.ScanAll(ctx, false)
	if err != nil {
		t.Fatalf("ScanAll(1): %v", err)
	}
	if r1.SkippedTypes[".crdownload"] != 1 || r1.SkippedTypes[".png"] != 1 {
		t.Fatalf("missing skipped extensions: %+v", r1)
	}
	if r1.Ingested != 0 || r1.Rejected < 1 {
		t.Fatalf("expected 0 ingested (debounced) and >=1 rejected (symlink), got %+v", r1)
	}

	// 2. Advance clock past DebounceWindow -> topFile ingests with folder, tags, stage!
	now = now.Add(3 * time.Second)
	r2, err := svc.ScanAll(ctx, false)
	if err != nil {
		t.Fatalf("ScanAll(2): %v", err)
	}
	if r2.Ingested != 1 || len(r2.AssetIDs) != 1 {
		t.Fatalf("expected 1 ingested after debounce, got %+v", r2)
	}
	a1, err := vaultSvc.GetAsset(ctx, r2.AssetIDs[0])
	if err != nil {
		t.Fatal(err)
	}
	if a1.Stage != domain.StageCurated || len(a1.CollectionIDs) != 1 || a1.CollectionIDs[0] != col.ID || len(a1.Tags) != 1 || a1.Tags[0].Key() != "inspo" {
		t.Fatalf("unexpected ingested asset metadata: %+v", a1)
	}

	// 3. Re-scan identical file (and a duplicate copy with same bytes) -> CAS idempotent deduplication!
	if err := os.WriteFile(filepath.Join(watchDir, "shot1_copy.png"), png1, 0o644); err != nil {
		t.Fatal(err)
	}
	r3, err := svc.ScanRule(ctx, rule.ID)
	if err != nil {
		t.Fatalf("ScanRule: %v", err)
	}
	if r3.Ingested != 0 || r3.Deduplicated != 1 {
		t.Fatalf("expected 0 ingested and 1 deduplicated, got %+v", r3)
	}

	// 4. Enable recursive=true -> nestedFile is now ingested!
	recTrue := true
	if _, err := svc.Config().Update(rule.ID, watch.UpdateRulePatch{Recursive: &recTrue}); err != nil {
		t.Fatal(err)
	}
	r4, err := svc.ScanRule(ctx, rule.ID)
	if err != nil {
		t.Fatalf("ScanRule(recursive): %v", err)
	}
	if r4.Ingested != 1 {
		t.Fatalf("expected nested file ingested after recursive=true, got %+v", r4)
	}

	// 5. Disable rule -> ScanAll skips it cleanly!
	enFalse := false
	if _, err := svc.Config().Update(rule.ID, watch.UpdateRulePatch{Enabled: &enFalse}); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(watchDir, "shot3.png"), makePNGBytes(t, color.RGBA{255, 200, 10, 255}), 0o644); err != nil {
		t.Fatal(err)
	}
	r5, err := svc.ScanAll(ctx, true)
	if err != nil {
		t.Fatal(err)
	}
	if r5.Ingested != 0 {
		t.Fatalf("expected disabled watch folder not scanned, got %+v", r5)
	}
}

func TestDefaultDebounceWindowDefersFreshFile(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	dataDir := filepath.Join(root, "weft-data")
	watchDir := filepath.Join(root, "shots")
	for _, d := range []string{dataDir, watchDir} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(dataDir, "vault"), Workers: 1})
	if err != nil {
		t.Fatal(err)
	}
	defer vaultSvc.Close()

	now := time.Now().UTC()
	// Zero DebounceWindow MUST default to DefaultDebounceWindow (1500ms).
	svc := watch.NewService(dataDir, vaultSvc, nil, nil, watch.Options{
		Now: func() time.Time { return now },
	})
	if _, err := svc.Config().Add(watch.AddRuleInput{Path: watchDir}); err != nil {
		t.Fatal(err)
	}
	freshFile := filepath.Join(watchDir, "fresh.png")
	if err := os.WriteFile(freshFile, makePNGBytes(t, color.RGBA{22, 88, 144, 255}), 0o644); err != nil {
		t.Fatal(err)
	}
	_ = os.Chtimes(freshFile, now, now)

	// Immediate background scan must defer the freshly written file.
	r1, err := svc.ScanAll(ctx, false)
	if err != nil {
		t.Fatalf("ScanAll(initial): %v", err)
	}
	if r1.Ingested != 0 || r1.Skipped != 1 {
		t.Fatalf("expected fresh file deferred by DefaultDebounceWindow, got %+v", r1)
	}

	// Advancing less than DefaultDebounceWindow still defers.
	now = now.Add(watch.DefaultDebounceWindow - 200*time.Millisecond)
	r2, err := svc.ScanAll(ctx, false)
	if err != nil {
		t.Fatalf("ScanAll(mid): %v", err)
	}
	if r2.Ingested != 0 {
		t.Fatalf("expected file still deferred before DefaultDebounceWindow, got %+v", r2)
	}

	// Once DefaultDebounceWindow elapses with unchanged size/mtime, file ingests cleanly.
	now = now.Add(300 * time.Millisecond)
	r3, err := svc.ScanAll(ctx, false)
	if err != nil {
		t.Fatalf("ScanAll(settled): %v", err)
	}
	if r3.Ingested != 1 {
		t.Fatalf("expected file ingested after DefaultDebounceWindow, got %+v", r3)
	}
}
