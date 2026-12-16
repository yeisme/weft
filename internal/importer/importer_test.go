package importer

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/yeisme/weft/internal/vault/ingest"
)

func newTestIngestSvc(t *testing.T) *ingest.Service {
	t.Helper()
	svc, err := ingest.NewService(context.Background(), ingest.Config{VaultDir: t.TempDir(), Workers: 1})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = svc.Close() })
	return svc
}

func TestImportEagleObsidianBookmarksAndDedup(t *testing.T) {
	ctx := context.Background()
	svc := newTestIngestSvc(t)

	// 1. Eagle .library fixture
	eagleDir := filepath.Join(t.TempDir(), "Studio.library")
	itemDir := filepath.Join(eagleDir, "images", "ITEM123.info")
	if err := os.MkdirAll(itemDir, 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(eagleDir, "metadata.json"), []byte(`{"folders":[{"id":"fld1","name":"Swiss Grid"}]}`), 0o600)
	_ = os.WriteFile(filepath.Join(itemDir, "metadata.json"), []byte(`{
		"id":"ITEM123","name":"Editorial Cover","ext":"png",
		"tags":["typography","minimal"],"folders":["fld1"],
		"url":"https://example.com/editorial","annotation":"Great margins","star":5
	}`), 0o600)
	pngBytes := []byte{
		0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
		0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
		0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
		0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
		0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
		0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
		0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d,
		0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
		0x44, 0xae, 0x42, 0x60, 0x82,
	}
	_ = os.WriteFile(filepath.Join(itemDir, "Editorial Cover.png"), pngBytes, 0o600)

	dry, err := ImportEagle(ctx, svc, eagleDir, Options{DryRun: true})
	if err != nil || dry.Scanned != 1 || dry.Imported != 1 {
		t.Fatalf("ImportEagle dry-run = %+v, err=%v", dry, err)
	}
	rep, err := ImportEagle(ctx, svc, eagleDir, Options{})
	if err != nil || rep.Imported != 1 || rep.Deduplicated != 0 {
		t.Fatalf("ImportEagle real = %+v, err=%v", rep, err)
	}
	rep2, err := ImportEagle(ctx, svc, eagleDir, Options{})
	if err != nil || rep2.Deduplicated != 1 {
		t.Fatalf("ImportEagle second run expected dedupe=1, got %+v, err=%v", rep2, err)
	}

	// 2. Obsidian vault fixture
	obsDir := t.TempDir()
	_ = os.MkdirAll(filepath.Join(obsDir, "Design"), 0o755)
	_ = os.WriteFile(filepath.Join(obsDir, "Design", "Pricing Notes.md"), []byte("---\ntags: [saas, pricing]\n---\n\nKeep tiers crisp #editorial\n"), 0o600)
	obsRep, err := ImportObsidian(ctx, svc, obsDir, Options{})
	if err != nil || obsRep.Imported != 1 {
		t.Fatalf("ImportObsidian = %+v, err=%v", obsRep, err)
	}

	// 3. Netscape HTML bookmarks fixture
	bmPath := filepath.Join(t.TempDir(), "bookmarks.html")
	bmHTML := `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3>Design Systems</H3>
  <DL><p>
    <DT><A HREF="https://stripe.com/docs">Stripe Docs</A>
    <DT><A HREF="javascript:alert(1)">Unsafe JS</A>
  </DL><p>
</DL><p>`
	_ = os.WriteFile(bmPath, []byte(bmHTML), 0o600)
	bmRep, err := ImportBookmarks(ctx, svc, bmPath, Options{})
	if err != nil || bmRep.Imported != 1 || bmRep.Skipped != 1 {
		t.Fatalf("ImportBookmarks = %+v, err=%v", bmRep, err)
	}
}
