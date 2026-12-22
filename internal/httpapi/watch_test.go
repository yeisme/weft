package httpapi_test

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestWatchFoldersAPIPrimaryAuthOnlyAndScan(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	dataDir := filepath.Join(root, "data")
	watchDir := filepath.Join(root, "inbox")
	if err := os.MkdirAll(watchDir, 0o755); err != nil {
		t.Fatal(err)
	}

	hub := events.NewHub(32)
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(dataDir, "vault"), EventHub: hub, Workers: 1})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = vaultSvc.Close() })
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: vaultSvc, Events: hub})
	srv := httpapi.NewServer(core, httpapi.Options{
		DataDir:      dataDir,
		APIToken:     "primary-secret",
		VaultService: vaultSvc,
		EventHub:     hub,
	})
	primaryTok := "primary-secret"

	// Pair a full-scoped companion token — MUST STILL get 403 on all /api/v1/watch/* routes!
	cmpTok := "wft_cmp_watch_guard_token_0123456789abcdef0123456789abcdef"
	if _, err := vaultSvc.Store().CreateCompanionClient(ctx, domain.CompanionClient{
		Name:   "Full Companion",
		Kind:   domain.CompanionCustom,
		Scopes: []domain.CompanionScope{domain.ScopeFull},
	}, cmpTok); err != nil {
		t.Fatal(err)
	}

	// Unauthenticated and companion token requests MUST be rejected (403).
	for _, tok := range []string{"", cmpTok} {
		if rec := doJSONReq(t, srv, http.MethodGet, "/api/v1/watch/folders", tok, nil); rec.Code != http.StatusForbidden {
			t.Fatalf("GET /watch/folders with tok=%q -> %d, want 403", tok, rec.Code)
		}
		if rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/watch/folders", tok, map[string]any{"path": watchDir}); rec.Code != http.StatusForbidden {
			t.Fatalf("POST /watch/folders with tok=%q -> %d, want 403", tok, rec.Code)
		}
	}

	// Unsafe paths rejected (403 PATH_DENIED).
	if rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/watch/folders", primaryTok, map[string]any{"path": dataDir}); rec.Code != http.StatusForbidden {
		t.Fatalf("POST /watch/folders with WEFT_DATA -> %d, want 403", rec.Code)
	}
	if rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/watch/folders", primaryTok, map[string]any{"path": "/"}); rec.Code != http.StatusForbidden {
		t.Fatalf("POST /watch/folders with / -> %d, want 403", rec.Code)
	}

	// Create valid watch folder with primary auth.
	createRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/watch/folders", primaryTok, map[string]any{
		"path":      watchDir,
		"tags":      []string{"screenshots"},
		"stage":     "curated",
		"recursive": true,
	})
	if createRec.Code != http.StatusCreated {
		t.Fatalf("POST /watch/folders -> %d: %s", createRec.Code, createRec.Body.String())
	}
	var created apitypes.WatchFolderConfigDTO
	if err := json.Unmarshal(createRec.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if created.ID == "" || !created.Enabled || created.Paused || !created.Recursive || created.Stage != "curated" {
		t.Fatalf("unexpected watch folder DTO: %+v", created)
	}

	// Companion token MUST get 403 on PATCH, :scan, and DELETE too!
	if rec := doJSONReq(t, srv, http.MethodPatch, "/api/v1/watch/folders/"+created.ID, cmpTok, map[string]any{"enabled": false}); rec.Code != http.StatusForbidden {
		t.Fatalf("PATCH /watch/folders with companion token -> %d, want 403", rec.Code)
	}
	if rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/watch/folders/"+created.ID+":scan", cmpTok, nil); rec.Code != http.StatusForbidden {
		t.Fatalf("POST /watch/folders/:scan with companion token -> %d, want 403", rec.Code)
	}
	if rec := doJSONReq(t, srv, http.MethodDelete, "/api/v1/watch/folders/"+created.ID, cmpTok, nil); rec.Code != http.StatusForbidden {
		t.Fatalf("DELETE /watch/folders with companion token -> %d, want 403", rec.Code)
	}

	// Drop a PNG into watchDir and invoke :scan
	var imgBuf bytes.Buffer
	img := image.NewRGBA(image.Rect(0, 0, 8, 8))
	img.Set(0, 0, color.RGBA{200, 100, 50, 255})
	if err := png.Encode(&imgBuf, img); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(watchDir, "drop.png"), imgBuf.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
	scanRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/watch/folders/"+created.ID+":scan", primaryTok, nil)
	if scanRec.Code != http.StatusOK {
		t.Fatalf("POST :scan -> %d: %s", scanRec.Code, scanRec.Body.String())
	}
	var scanRes apitypes.WatchScanResultDTO
	_ = json.Unmarshal(scanRec.Body.Bytes(), &scanRes)
	if scanRes.Ingested != 1 || len(scanRes.AssetIDs) != 1 {
		t.Fatalf("unexpected scan result: %+v", scanRes)
	}

	// PATCH disable + list
	patchRec := doJSONReq(t, srv, http.MethodPatch, "/api/v1/watch/folders/"+created.ID, primaryTok, map[string]any{"enabled": false})
	if patchRec.Code != http.StatusOK {
		t.Fatalf("PATCH -> %d: %s", patchRec.Code, patchRec.Body.String())
	}
	var patched apitypes.WatchFolderConfigDTO
	_ = json.Unmarshal(patchRec.Body.Bytes(), &patched)
	if patched.Enabled || !patched.Paused || patched.ImportedCount != 1 || patched.LastScanAt == nil {
		t.Fatalf("unexpected patched watch folder: %+v", patched)
	}

	listRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/watch/folders", primaryTok, nil)
	if listRec.Code != http.StatusOK {
		t.Fatalf("GET /watch/folders -> %d", listRec.Code)
	}
	var listed apitypes.ListWatchFoldersResponse
	_ = json.Unmarshal(listRec.Body.Bytes(), &listed)
	if len(listed.Items) != 1 || listed.Items[0].ID != created.ID {
		t.Fatalf("unexpected list: %+v", listed)
	}

	// DELETE watch folder
	delRec := doJSONReq(t, srv, http.MethodDelete, "/api/v1/watch/folders/"+created.ID, primaryTok, nil)
	if delRec.Code != http.StatusOK {
		t.Fatalf("DELETE -> %d: %s", delRec.Code, delRec.Body.String())
	}
	listRec = doJSONReq(t, srv, http.MethodGet, "/api/v1/watch/folders", primaryTok, nil)
	_ = json.Unmarshal(listRec.Body.Bytes(), &listed)
	if len(listed.Items) != 0 {
		t.Fatalf("expected 0 folders after delete, got %+v", listed)
	}
}
