package client_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestClientM2VaultAndUDSTransport(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("unix socket test runs on unix platforms")
	}

	// Use short /tmp dir to stay well under macOS 104-byte sockaddr_un limit.
	tmpDir, err := os.MkdirTemp("/tmp", "weft-cli-*")
	if err != nil {
		t.Fatalf("MkdirTemp: %v", err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(tmpDir) })

	sockPath := filepath.Join(tmpDir, "weftd.sock")
	ln, err := net.Listen("unix", sockPath)
	if err != nil {
		t.Fatalf("net.Listen unix: %v", err)
	}
	defer ln.Close()

	var capturedUploadFilename string
	var capturedUploadBody []byte
	var capturedSourceLabel string
	var capturedAdminRepoPath string

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/health", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(apitypes.HealthResponse{
			Version: "0.2.0",
			API:     apitypes.APIVersion,
			Role:    "leader",
			Mode:    "rw",
		})
	})
	mux.HandleFunc("POST /api/v1/admin/drain", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(apitypes.DrainResponse{Draining: true, ActiveJobs: 0})
	})
	mux.HandleFunc("POST /api/v1/admin/repos", func(w http.ResponseWriter, r *http.Request) {
		var req client.RegisterRepoByPathRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		capturedAdminRepoPath = req.Path
		w.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(w).Encode(apitypes.RepoDTO{ID: req.ID, DisplayLabel: req.DisplayLabel})
	})
	mux.HandleFunc("POST /api/v1/vault/assets:ingest", func(w http.ResponseWriter, r *http.Request) {
		mr, err := r.MultipartReader()
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		for {
			part, err := mr.NextPart()
			if err == io.EOF {
				break
			}
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			switch part.FormName() {
			case "source_label":
				b, _ := io.ReadAll(part)
				capturedSourceLabel = string(b)
			case "file":
				capturedUploadFilename = part.FileName()
				capturedUploadBody, _ = io.ReadAll(part)
			}
			_ = part.Close()
		}
		w.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(w).Encode(apitypes.IngestAssetResponse{
			Asset: apitypes.AssetDTO{
				ID:          "ast_01TEST",
				BlobSHA256:  strings.Repeat("a", 64),
				Kind:        "slot",
				Slot:        "head_core",
				Title:       "hero head",
				Rights:      "user-private",
				Sensitivity: "normal",
				QAStatus:    "pending",
				Revision:    1,
				ETag:        `W/"1"`,
			},
			DedupeHit: false,
		})
	})
	mux.HandleFunc("GET /api/v1/vault/assets", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("slot") != "head_core" || r.URL.Query().Get("q") != "hero" {
			http.Error(w, "unexpected query", http.StatusBadRequest)
			return
		}
		_ = json.NewEncoder(w).Encode(apitypes.ListAssetsResponse{
			Items: []apitypes.AssetDTO{{ID: "ast_01TEST", Title: "hero head", Revision: 1, ETag: `W/"1"`}},
			Total: 1,
		})
	})
	mux.HandleFunc("GET /api/v1/vault/assets/{id}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("ETag", `W/"1"`)
		_ = json.NewEncoder(w).Encode(apitypes.AssetDTO{
			ID:         r.PathValue("id"),
			BlobSHA256: strings.Repeat("a", 64),
			Title:      "hero head",
			Revision:   1,
			ETag:       `W/"1"`,
		})
	})
	mux.HandleFunc("PATCH /api/v1/vault/assets/{id}", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("If-Match") != `W/"1"` {
			w.WriteHeader(http.StatusPreconditionFailed)
			_ = json.NewEncoder(w).Encode(apitypes.ErrorEnvelope{
				Error: apitypes.ErrorDetail{Code: "REVISION_CONFLICT", Message: "stale revision"},
			})
			return
		}
		w.Header().Set("ETag", `W/"2"`)
		_ = json.NewEncoder(w).Encode(apitypes.AssetDTO{
			ID:       r.PathValue("id"),
			QAStatus: "approved",
			Revision: 2,
			ETag:     `W/"2"`,
		})
	})
	mux.HandleFunc("DELETE /api/v1/vault/assets/{id}", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("If-Match") == "" {
			w.WriteHeader(http.StatusPreconditionRequired)
			_ = json.NewEncoder(w).Encode(apitypes.ErrorEnvelope{
				Error: apitypes.ErrorDetail{Code: "PRECONDITION_REQUIRED", Message: "missing If-Match"},
			})
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET /api/v1/vault/assets/{id}/content", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("variant") != "thumb256" {
			http.Error(w, "wrong variant", http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "image/png")
		w.Header().Set("ETag", `"sha256:thumb"`)
		w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
		_, _ = w.Write([]byte("PNG-STREAM-BYTES"))
	})
	mux.HandleFunc("POST /api/v1/vault/media-cap", func(w http.ResponseWriter, r *http.Request) {
		var body map[string]string
		_ = json.NewDecoder(r.Body).Decode(&body)
		_ = json.NewEncoder(w).Encode(client.MediaCapability{
			URL:       "http://127.0.0.1:54321/m/signed-cap",
			Cap:       "signed-cap",
			ExpiresAt: time.Now().UTC().Add(10 * time.Minute),
			AssetID:   body["asset_id"],
			Variant:   body["variant"],
		})
	})
	mux.HandleFunc("GET /api/v1/vault/links", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(apitypes.ListTemplateAssetLinksResponse{
			Items: []apitypes.TemplateAssetLinkDTO{{ID: "lnk_1", AssetID: "ast_01TEST", Purpose: "cover"}},
		})
	})
	mux.HandleFunc("POST /api/v1/vault/links", func(w http.ResponseWriter, r *http.Request) {
		var req apitypes.CreateTemplateAssetLinkRequest
		_ = json.NewDecoder(r.Body).Decode(&req)
		w.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(w).Encode(apitypes.TemplateAssetLinkDTO{
			ID:          "lnk_1",
			AssetID:     req.AssetID,
			RepoID:      req.RepoID,
			SolutionRef: req.SolutionRef,
			Purpose:     req.Purpose,
		})
	})
	mux.HandleFunc("DELETE /api/v1/vault/links/{id}", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET /api/v1/vault/collections", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(apitypes.ListCollectionsResponse{
			Items: []apitypes.CollectionDTO{{ID: "col_1", Kind: r.URL.Query().Get("kind"), Name: "Main Kit"}},
		})
	})
	mux.HandleFunc("POST /api/v1/vault/collections", func(w http.ResponseWriter, r *http.Request) {
		var req apitypes.CreateCollectionRequest
		_ = json.NewDecoder(r.Body).Decode(&req)
		w.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(w).Encode(apitypes.CollectionDTO{ID: "col_1", Kind: req.Kind, Name: req.Name})
	})
	mux.HandleFunc("PUT /api/v1/vault/collections/{id}/items", func(w http.ResponseWriter, r *http.Request) {
		var req apitypes.UpsertCollectionItemRequest
		_ = json.NewDecoder(r.Body).Decode(&req)
		colID := r.PathValue("id")
		_ = json.NewEncoder(w).Encode(apitypes.CollectionDTO{
			ID:       colID,
			Kind:     "subject_kit",
			Name:     "Main Kit",
			Revision: 2,
			ETag:     `W/"2"`,
			Items: []apitypes.CollectionItemDTO{{
				CollectionID: colID,
				AssetID:      req.AssetID,
				Position:     req.Position,
				BindingRole:  req.BindingRole,
			}},
		})
	})

	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() { _ = srv.Serve(ln) }()
	defer srv.Close()

	c, err := client.New(client.Options{Endpoint: "unix://" + sockPath})
	if err != nil {
		t.Fatalf("client.New unix: %v", err)
	}
	defer c.CloseIdleConnections()

	ctx := context.Background()

	// Health & AdminDrain over UDS.
	h, err := c.Health(ctx)
	if err != nil || h.Version != "0.2.0" {
		t.Fatalf("Health over UDS = (%+v, %v)", h, err)
	}
	drain, err := c.AdminDrain(ctx)
	if err != nil || !drain.Draining {
		t.Fatalf("AdminDrain = (%+v, %v)", drain, err)
	}

	// Trusted RegisterRepoByPath.
	repoDTO, err := c.RegisterRepoByPath(ctx, client.RegisterRepoByPathRequest{
		Path:         "/trusted/local/repo",
		ID:           "official",
		DisplayLabel: "Official Templates",
	})
	if err != nil || repoDTO.ID != "official" || capturedAdminRepoPath != "/trusted/local/repo" {
		t.Fatalf("RegisterRepoByPath = (%+v, %v), captured=%q", repoDTO, err, capturedAdminRepoPath)
	}

	// Streaming IngestAsset strips host directory path from filename!
	payload := []byte("raw-png-payload-12345")
	ingestResp, err := c.IngestAsset(ctx, bytes.NewReader(payload), "/Users/secret/Pictures/portrait.png", client.IngestAssetOptions{
		Kind:        "slot",
		Slot:        "head_core",
		SourceLabel: "Finder",
	})
	if err != nil || ingestResp.Asset.ID != "ast_01TEST" {
		t.Fatalf("IngestAsset = (%+v, %v)", ingestResp, err)
	}
	if capturedUploadFilename != "portrait.png" {
		t.Fatalf("IngestAsset leaked host path in filename: got %q, want portrait.png", capturedUploadFilename)
	}
	if !bytes.Equal(capturedUploadBody, payload) || capturedSourceLabel != "Finder" {
		t.Fatalf("IngestAsset body/source_label mismatch: len=%d source=%q", len(capturedUploadBody), capturedSourceLabel)
	}

	// ListAssets, GetAsset, PatchAsset (happy & conflict), DeleteAsset.
	listResp, err := c.ListAssets(ctx, client.ListAssetsOptions{Query: "hero", Slot: "head_core"})
	if err != nil || listResp.Total != 1 {
		t.Fatalf("ListAssets = (%+v, %v)", listResp, err)
	}
	gotAsset, etag, err := c.GetAsset(ctx, "ast_01TEST")
	if err != nil || gotAsset.ID != "ast_01TEST" || etag != `W/"1"` {
		t.Fatalf("GetAsset = (%+v, %q, %v)", gotAsset, etag, err)
	}
	approved := "approved"
	patched, newETag, err := c.PatchAsset(ctx, "ast_01TEST", etag, apitypes.UpdateAssetRequest{QAStatus: &approved})
	if err != nil || patched.QAStatus != "approved" || newETag != `W/"2"` {
		t.Fatalf("PatchAsset = (%+v, %q, %v)", patched, newETag, err)
	}
	if _, _, err := c.PatchAsset(ctx, "ast_01TEST", `W/"stale"`, apitypes.UpdateAssetRequest{QAStatus: &approved}); !client.IsCode(err, "REVISION_CONFLICT") {
		t.Fatalf("expected REVISION_CONFLICT, got %v", err)
	}
	if err := c.DeleteAsset(ctx, "ast_01TEST", newETag); err != nil {
		t.Fatalf("DeleteAsset: %v", err)
	}

	// OpenAssetContent streaming + ETag.
	stream, err := c.OpenAssetContent(ctx, "ast_01TEST", "thumb256")
	if err != nil {
		t.Fatalf("OpenAssetContent: %v", err)
	}
	contentBytes, err := io.ReadAll(stream.Body)
	_ = stream.Close()
	if err != nil || string(contentBytes) != "PNG-STREAM-BYTES" || stream.ETag != `"sha256:thumb"` || stream.ContentType != "image/png" {
		t.Fatalf("OpenAssetContent mismatch: body=%q etag=%q ct=%q err=%v", string(contentBytes), stream.ETag, stream.ContentType, err)
	}

	// RequestMediaCap.
	capResp, err := c.RequestMediaCap(ctx, "ast_01TEST", "original")
	if err != nil || !strings.HasPrefix(capResp.URL, "http://127.0.0.1:") || capResp.Cap != "signed-cap" {
		t.Fatalf("RequestMediaCap = (%+v, %v)", capResp, err)
	}

	// Links CRUD.
	link, err := c.CreateLink(ctx, apitypes.CreateTemplateAssetLinkRequest{
		AssetID:     "ast_01TEST",
		RepoID:      "official",
		SolutionRef: "promptrepo://official/image/hero@1.0.0-beta.1",
		Purpose:     "cover",
	})
	if err != nil || link.ID != "lnk_1" {
		t.Fatalf("CreateLink = (%+v, %v)", link, err)
	}
	links, err := c.ListLinks(ctx, client.ListLinksOptions{RepoID: "official"})
	if err != nil || len(links.Items) != 1 {
		t.Fatalf("ListLinks = (%+v, %v)", links, err)
	}
	if err := c.DeleteLink(ctx, "lnk_1"); err != nil {
		t.Fatalf("DeleteLink: %v", err)
	}

	// Collections CRUD.
	col, err := c.CreateCollection(ctx, apitypes.CreateCollectionRequest{Kind: "subject_kit", Name: "Main Kit"})
	if err != nil || col.ID != "col_1" {
		t.Fatalf("CreateCollection = (%+v, %v)", col, err)
	}
	cols, err := c.ListCollections(ctx, "subject_kit")
	if err != nil || len(cols.Items) != 1 {
		t.Fatalf("ListCollections = (%+v, %v)", cols, err)
	}
	updatedCol, err := c.UpsertCollectionItem(ctx, "col_1", apitypes.UpsertCollectionItemRequest{
		AssetID:     "ast_01TEST",
		Position:    1.5,
		BindingRole: "identity_source",
	})
	if err != nil || updatedCol.ID != "col_1" || len(updatedCol.Items) != 1 || updatedCol.Items[0].BindingRole != "identity_source" {
		t.Fatalf("UpsertCollectionItem = (%+v, %v)", updatedCol, err)
	}
}
