package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

type importRespFixture struct {
	Source         string `json:"source"`
	DryRun         bool   `json:"dry_run"`
	Scanned        int    `json:"scanned"`
	Imported       int    `json:"imported"`
	Deduplicated   int    `json:"deduplicated"`
	Skipped        int    `json:"skipped"`
	FoldersCount   int    `json:"folders_count"`
	TagsCount      int    `json:"tags_count"`
	SampleFolders  []string `json:"sample_folders"`
	SampleTags     []string `json:"sample_tags"`
	SampleTitles   []string `json:"sample_titles"`
	Samples        []struct {
		Title     string   `json:"title"`
		Kind      string   `json:"kind"`
		Folder    string   `json:"folder"`
		Tags      []string `json:"tags"`
		Duplicate bool     `json:"duplicate"`
	} `json:"samples"`
	CollectionID   string   `json:"collection_id"`
	CollectionName string   `json:"collection_name"`
	AssignedCount  int      `json:"assigned_count"`
	Errors         []string `json:"errors"`
}

func makeTinyPNG() []byte {
	return []byte{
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
}

func createFolderFixture(t *testing.T, srv http.Handler, name string) string {
	t.Helper()
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/collections", "test-token", map[string]any{
		"name": name,
		"kind": "folder",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create folder %q -> %d: %s", name, rec.Code, rec.Body.String())
	}
	var col apitypes.CollectionDTO
	if err := json.Unmarshal(rec.Body.Bytes(), &col); err != nil {
		t.Fatalf("decode folder: %v", err)
	}
	return col.ID
}

func TestVaultImportSecurityAndValidation(t *testing.T) {
	srv, _ := newTestServer(t)

	// 1. Unauthenticated request blocked
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/import", "", map[string]any{
		"source":  "dir",
		"path":    t.TempDir(),
		"dry_run": true,
	})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 without token, got %d", rec.Code)
	}

	// 2. Invalid source
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/import", "test-token", map[string]any{
		"source":  "notion",
		"path":    t.TempDir(),
		"dry_run": true,
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for invalid source, got %d: %s", rec.Code, rec.Body.String())
	}

	// 3. Path traversal & sensitive paths must be rejected with 403 PATH_DENIED
	deniedPaths := []string{
		"../etc/passwd",
		"/tmp/../etc/hosts",
		"~/.ssh",
		"/tmp/project/.ssh/keys",
		"/tmp/project/.aws/credentials",
		"/tmp/project/.env",
		"/tmp/project/.env.local",
		"/etc",
		"/etc/hosts",
		"/System/Library",
		"/proc/self",
		"/",
	}
	for _, p := range deniedPaths {
		rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/import", "test-token", map[string]any{
			"source":  "dir",
			"path":    p,
			"dry_run": true,
		})
		if rec.Code != http.StatusForbidden {
			t.Errorf("expected 403 for path %q, got %d: %s", p, rec.Code, rec.Body.String())
		}
		if httpapi.ContainsHostAbsolutePath(rec.Body.String()) {
			t.Errorf("response for %q leaked host path: %s", p, rec.Body.String())
		}
	}

	// 4. Symlink escape to /etc is rejected
	symRoot := t.TempDir()
	symLink := filepath.Join(symRoot, "escape-etc")
	if err := os.Symlink("/etc", symLink); err == nil {
		rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/import", "test-token", map[string]any{
			"source":  "dir",
			"path":    symLink,
			"dry_run": true,
		})
		if rec.Code != http.StatusForbidden {
			t.Fatalf("expected 403 for symlink to /etc, got %d: %s", rec.Code, rec.Body.String())
		}
	}

	// 5. Missing path -> 404 without leaking host absolute path
	missingDir := filepath.Join(t.TempDir(), "does-not-exist")
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/import", "test-token", map[string]any{
		"source":  "dir",
		"path":    missingDir,
		"dry_run": true,
	})
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for missing path, got %d: %s", rec.Code, rec.Body.String())
	}
	if httpapi.ContainsHostAbsolutePath(rec.Body.String()) {
		t.Fatalf("404 response leaked host absolute path: %s", rec.Body.String())
	}

	// 6. Smart folder cannot be used as collection_id target
	smartRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/collections", "test-token", map[string]any{
		"name":       "Smart Sparks",
		"kind":       "smart",
		"query_expr": "stage:spark",
	})
	if smartRec.Code != http.StatusCreated {
		t.Fatalf("create smart folder -> %d", smartRec.Code)
	}
	var smartCol apitypes.CollectionDTO
	_ = json.Unmarshal(smartRec.Body.Bytes(), &smartCol)

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/import", "test-token", map[string]any{
		"source":        "dir",
		"path":          t.TempDir(),
		"dry_run":       true,
		"collection_id": smartCol.ID,
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when importing into smart folder, got %d: %s", rec.Code, rec.Body.String())
	}

	// 7. Bookmarks expects a file, Eagle expects images/ subdir
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/import", "test-token", map[string]any{
		"source":  "bookmarks",
		"path":    t.TempDir(),
		"dry_run": true,
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when bookmarks given a dir, got %d", rec.Code)
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/import", "test-token", map[string]any{
		"source":  "eagle",
		"path":    t.TempDir(),
		"dry_run": true,
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when eagle lacks images/, got %d", rec.Code)
	}
}

func TestVaultImportEagleObsidianBookmarksDirAndSSE(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	hub := events.NewHub(64)
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(dir, "vault"), EventHub: hub, Workers: 1})
	if err != nil {
		t.Fatalf("ingest.NewService: %v", err)
	}
	t.Cleanup(func() { _ = vaultSvc.Close() })
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: vaultSvc, Events: hub})
	srv := httpapi.NewServer(core, httpapi.Options{
		DataDir:      dir,
		APIToken:     "test-token",
		VaultService: vaultSvc,
		EventHub:     hub,
	})

	sub, err := hub.Subscribe(ctx, 0)
	if err != nil {
		t.Fatalf("hub.Subscribe: %v", err)
	}
	defer sub.Cancel()

	// Target folders
	eagleColID := createFolderFixture(t, srv, "Eagle Archive")
	obsColID := createFolderFixture(t, srv, "Obsidian Notes")
	bmColID := createFolderFixture(t, srv, "Bookmarks Import")
	dirColID := createFolderFixture(t, srv, "Local Refs")

	// --- 1. Eagle .library ---
	eagleDir := filepath.Join(t.TempDir(), "Studio.library")
	itemDir := filepath.Join(eagleDir, "images", "ITEM1.info")
	if err := os.MkdirAll(itemDir, 0o755); err != nil {
		t.Fatal(err)
	}
	_ = os.WriteFile(filepath.Join(eagleDir, "metadata.json"), []byte(`{"folders":[{"id":"f1","name":"Swiss Grid"}]}`), 0o600)
	_ = os.WriteFile(filepath.Join(itemDir, "metadata.json"), []byte(`{
		"id":"ITEM1","name":"Editorial Cover","ext":"png",
		"tags":["typography","minimal"],"folders":["f1"],
		"url":"https://example.com/editorial","annotation":"Great margins","star":5
	}`), 0o600)
	_ = os.WriteFile(filepath.Join(itemDir, "Editorial Cover.png"), makeTinyPNG(), 0o600)

	// Dry-run preview must NOT mutate DB
	dryRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/import", "test-token", map[string]any{
		"source":        "eagle",
		"path":          eagleDir,
		"dry_run":       true,
		"collection_id": eagleColID,
	})
	if dryRec.Code != http.StatusOK {
		t.Fatalf("eagle dry-run -> %d: %s", dryRec.Code, dryRec.Body.String())
	}
	var dryResp importRespFixture
	if err := json.Unmarshal(dryRec.Body.Bytes(), &dryResp); err != nil {
		t.Fatalf("decode dry-run: %v", err)
	}
	if !dryResp.DryRun || dryResp.Scanned != 1 || dryResp.Imported != 1 || dryResp.Deduplicated != 0 || dryResp.FoldersCount != 1 || dryResp.TagsCount < 3 {
		t.Fatalf("unexpected eagle dry-run: %+v", dryResp)
	}
	if len(dryResp.SampleTitles) != 1 || dryResp.SampleTitles[0] != "Editorial Cover" {
		t.Fatalf("unexpected eagle sample_titles: %+v", dryResp.SampleTitles)
	}
	// Verify DB still has 0 assets
	listRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/assets", "test-token", nil)
	var listResp apitypes.ListAssetsResponse
	_ = json.Unmarshal(listRec.Body.Bytes(), &listResp)
	if listResp.Total != 0 {
		t.Fatalf("expected 0 assets after dry-run, got %d", listResp.Total)
	}

	// Real Eagle import into eagleColID
	realRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/import", "test-token", map[string]any{
		"source":        "eagle",
		"path":          eagleDir,
		"dry_run":       false,
		"collection_id": eagleColID,
	})
	if realRec.Code != http.StatusOK {
		t.Fatalf("eagle real import -> %d: %s", realRec.Code, realRec.Body.String())
	}
	if httpapi.ContainsHostAbsolutePath(realRec.Body.String()) {
		t.Fatalf("real import response leaked host path: %s", realRec.Body.String())
	}
	var realResp importRespFixture
	_ = json.Unmarshal(realRec.Body.Bytes(), &realResp)
	if realResp.DryRun || realResp.Imported != 1 || realResp.AssignedCount != 1 || realResp.CollectionName != "Eagle Archive" {
		t.Fatalf("unexpected eagle real response: %+v", realResp)
	}

	// RAM index must immediately serve the imported asset under eagleColID
	listRec = doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/assets?collection_id="+eagleColID, "test-token", nil)
	_ = json.Unmarshal(listRec.Body.Bytes(), &listResp)
	if listResp.Total != 1 || listResp.Items[0].Title != "Editorial Cover" {
		t.Fatalf("expected 1 asset in Eagle Archive collection, got %+v", listResp)
	}

	// Second dry-run must report deduplicated == 1, imported == 0
	dryAgainRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/import", "test-token", map[string]any{
		"source":  "eagle",
		"path":    eagleDir,
		"dry_run": true,
	})
	var dryAgain importRespFixture
	_ = json.Unmarshal(dryAgainRec.Body.Bytes(), &dryAgain)
	if dryAgain.Deduplicated != 1 || dryAgain.Imported != 0 {
		t.Fatalf("expected dedupe=1 imported=0 on second dry-run, got %+v", dryAgain)
	}

	// --- 2. Obsidian vault ---
	obsDir := t.TempDir()
	_ = os.MkdirAll(filepath.Join(obsDir, "Design"), 0o755)
	_ = os.WriteFile(filepath.Join(obsDir, "Design", "Pricing Notes.md"), []byte("---\ntags: [saas, pricing]\n---\n\nKeep tiers crisp #editorial\n"), 0o600)
	obsRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/import", "test-token", map[string]any{
		"source":        "obsidian",
		"path":          obsDir,
		"dry_run":       false,
		"collection_id": obsColID,
	})
	if obsRec.Code != http.StatusOK {
		t.Fatalf("obsidian import -> %d: %s", obsRec.Code, obsRec.Body.String())
	}
	var obsResp importRespFixture
	_ = json.Unmarshal(obsRec.Body.Bytes(), &obsResp)
	if obsResp.Imported != 1 || obsResp.FoldersCount != 1 || obsResp.AssignedCount != 1 {
		t.Fatalf("unexpected obsidian import response: %+v", obsResp)
	}

	// --- 3. Browser Bookmarks HTML ---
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
	bmRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/import", "test-token", map[string]any{
		"source":        "bookmarks",
		"path":          bmPath,
		"dry_run":       false,
		"collection_id": bmColID,
	})
	if bmRec.Code != http.StatusOK {
		t.Fatalf("bookmarks import -> %d: %s", bmRec.Code, bmRec.Body.String())
	}
	var bmResp importRespFixture
	_ = json.Unmarshal(bmRec.Body.Bytes(), &bmResp)
	if bmResp.Imported != 1 || bmResp.Skipped != 1 || bmResp.FoldersCount != 1 || bmResp.AssignedCount != 1 {
		t.Fatalf("unexpected bookmarks import response: %+v", bmResp)
	}

	// --- 4. Recursive Local Dir ---
	localDir := t.TempDir()
	_ = os.MkdirAll(filepath.Join(localDir, "Nested"), 0o755)
	_ = os.WriteFile(filepath.Join(localDir, "Nested", "brief.md"), []byte("# Launch Brief\n\nWarm editorial tone.\n"), 0o600)
	dirRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/import", "test-token", map[string]any{
		"source":        "dir",
		"path":          localDir,
		"dry_run":       false,
		"collection_id": dirColID,
	})
	if dirRec.Code != http.StatusOK {
		t.Fatalf("dir import -> %d: %s", dirRec.Code, dirRec.Body.String())
	}
	var dirResp importRespFixture
	_ = json.Unmarshal(dirRec.Body.Bytes(), &dirResp)
	if dirResp.Imported != 1 || dirResp.FoldersCount != 1 || dirResp.AssignedCount != 1 {
		t.Fatalf("unexpected dir import response: %+v", dirResp)
	}

	// Confirm SSE emitted vault.asset imported event
	seenImportEvent := false
	deadline := time.After(500 * time.Millisecond)
drain:
	for {
		select {
		case ev := <-sub.Events:
			if ev.Type == domain.EventVaultAsset && strings.Contains(string(ev.Data), `"op":"imported"`) {
				seenImportEvent = true
				break drain
			}
		case <-deadline:
			break drain
		}
	}
	if !seenImportEvent {
		t.Fatalf("expected SSE vault.asset imported event")
	}
}
