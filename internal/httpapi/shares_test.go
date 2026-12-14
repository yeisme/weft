package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/yeisme/weft/pkg/apitypes"
)

func TestProjectShareLinksLifecycleSecurityAndPublicView(t *testing.T) {
	srv, _ := newTestServer(t)

	// Seed starter workspace so we have a real project + linked assets.
	seedRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed?locale=zh-CN", "test-token", nil)
	if seedRec.Code != http.StatusOK {
		t.Fatalf("starter:seed -> %d: %s", seedRec.Code, seedRec.Body.String())
	}

	projsRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/projects", "test-token", nil)
	if projsRec.Code != http.StatusOK {
		t.Fatalf("GET /projects -> %d", projsRec.Code)
	}
	var projs apitypes.ListProjectsResponse
	if err := json.Unmarshal(projsRec.Body.Bytes(), &projs); err != nil || len(projs.Items) == 0 {
		t.Fatalf("expected seeded project, err=%v count=%d", err, len(projs.Items))
	}
	project := projs.Items[0]

	// Capture a note asset, mark it private, and link it to the project; public share MUST exclude it.
	privRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/capture/thought", "test-token", map[string]any{
		"title":   "Private Secret Note",
		"content": "secret-material",
	})
	if privRec.Code != http.StatusCreated && privRec.Code != http.StatusOK {
		t.Fatalf("capture private asset -> %d: %s", privRec.Code, privRec.Body.String())
	}
	var privResp struct {
		Asset apitypes.AssetDTO `json:"asset"`
	}
	_ = json.Unmarshal(privRec.Body.Bytes(), &privResp)
	privAsset := privResp.Asset
	if privAsset.ID == "" {
		_ = json.Unmarshal(privRec.Body.Bytes(), &privAsset)
	}
	patchPriv := doJSONReq(t, srv, http.MethodPatch, "/api/v1/vault/assets/"+privAsset.ID, "test-token", map[string]any{
		"sensitivity": "restricted",
	})
	if patchPriv.Code != http.StatusOK {
		t.Fatalf("patch private sensitivity -> %d: %s", patchPriv.Code, patchPriv.Body.String())
	}
	linkRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/projects/"+project.ID+"/assets", "test-token", map[string]any{
		"asset_id": privAsset.ID,
		"role":     "deliverable",
	})
	if linkRec.Code != http.StatusOK && linkRec.Code != http.StatusCreated {
		t.Fatalf("link private asset -> %d: %s", linkRec.Code, linkRec.Body.String())
	}

	// Create open share link.
	createRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/projects/"+project.ID+"/shares", "test-token", map[string]any{
		"locale":         "zh-CN",
		"show_toc":       true,
		"allow_download": true,
	})
	if createRec.Code != http.StatusCreated {
		t.Fatalf("POST share -> %d: %s", createRec.Code, createRec.Body.String())
	}
	var created apitypes.ProjectShareDTO
	if err := json.Unmarshal(createRec.Body.Bytes(), &created); err != nil || created.Token == "" {
		t.Fatalf("invalid created share DTO: %v %+v", err, created)
	}

	// Unauthenticated GET on public share works, increments view count, and excludes private assets.
	pubRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/public/shares/"+created.Token, "", nil)
	if pubRec.Code != http.StatusOK {
		t.Fatalf("GET public share -> %d: %s", pubRec.Code, pubRec.Body.String())
	}
	var view apitypes.PublicShareViewResponse
	if err := json.Unmarshal(pubRec.Body.Bytes(), &view); err != nil {
		t.Fatalf("unmarshal public share view: %v", err)
	}
	if view.Share.ViewCount != 1 || view.MarkdownDoc == "" {
		t.Fatalf("unexpected share view: %+v", view.Share)
	}
	for _, a := range view.Assets {
		if a.AssetID == privAsset.ID {
			t.Fatalf("private asset %s leaked into public share view", privAsset.ID)
		}
	}

	// Scoped private asset content request MUST fail even when linked to the project.
	privContent := doJSONReq(t, srv, http.MethodGet, "/api/v1/public/shares/"+created.Token+"/assets/"+privAsset.ID+"/content", "", nil)
	if privContent.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for private asset content on public share, got %d", privContent.Code)
	}
	// Non-private linked asset content (if present) MUST succeed.
	if len(view.Assets) > 0 {
		okContent := doJSONReq(t, srv, http.MethodGet, view.Assets[0].ContentURL, "", nil)
		if okContent.Code != http.StatusOK {
			t.Fatalf("expected 200 for public linked asset %s, got %d: %s", view.Assets[0].ContentURL, okContent.Code, okContent.Body.String())
		}
	}

	// Markdown download enabled by default.
	dlRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/public/shares/"+created.Token+"/download.md", "", nil)
	if dlRec.Code != http.StatusOK || !strings.Contains(dlRec.Header().Get("Content-Type"), "text/markdown") {
		t.Fatalf("expected markdown download, got %d %q", dlRec.Code, dlRec.Header().Get("Content-Type"))
	}

	// Patch: add passcode + disable download.
	patchRec := doJSONReq(t, srv, http.MethodPatch, "/api/v1/projects/"+project.ID+"/shares/"+created.ID, "test-token", map[string]any{
		"passcode":       "2468",
		"allow_download": false,
	})
	if patchRec.Code != http.StatusOK {
		t.Fatalf("PATCH share -> %d: %s", patchRec.Code, patchRec.Body.String())
	}

	// Without passcode -> 401 + passcode_required=true and empty markdown_doc.
	lockedRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/public/shares/"+created.Token, "", nil)
	if lockedRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when passcode required, got %d", lockedRec.Code)
	}
	var lockedView apitypes.PublicShareViewResponse
	_ = json.Unmarshal(lockedRec.Body.Bytes(), &lockedView)
	if !lockedView.PasscodeRequired || lockedView.MarkdownDoc != "" {
		t.Fatalf("expected locked payload without markdown_doc, got %+v", lockedView)
	}

	// With valid X-Weft-Share-Passcode header -> 200 and download still blocked (403).
	unlockReq := httptest.NewRequest(http.MethodGet, "/api/v1/public/shares/"+created.Token, nil)
	unlockReq.Host = "127.0.0.1:18997"
	unlockReq.Header.Set("X-Weft-Share-Passcode", "2468")
	unlockRec := httptest.NewRecorder()
	srv.ServeHTTP(unlockRec, unlockReq)
	if unlockRec.Code != http.StatusOK {
		t.Fatalf("expected 200 with passcode header, got %d: %s", unlockRec.Code, unlockRec.Body.String())
	}

	dlBlockedReq := httptest.NewRequest(http.MethodGet, "/api/v1/public/shares/"+created.Token+"/download.md", nil)
	dlBlockedReq.Host = "127.0.0.1:18997"
	dlBlockedReq.Header.Set("X-Weft-Share-Passcode", "2468")
	dlBlockedRec := httptest.NewRecorder()
	srv.ServeHTTP(dlBlockedRec, dlBlockedReq)
	if dlBlockedRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when allow_download=false, got %d", dlBlockedRec.Code)
	}

	// Revoke -> 410 Gone.
	revokeRec := doJSONReq(t, srv, http.MethodPatch, "/api/v1/projects/"+project.ID+"/shares/"+created.ID, "test-token", map[string]any{
		"revoked": true,
	})
	if revokeRec.Code != http.StatusOK {
		t.Fatalf("revoke share -> %d", revokeRec.Code)
	}
	goneRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/public/shares/"+created.Token, "", nil)
	if goneRec.Code != http.StatusGone {
		t.Fatalf("expected 410 Gone after revocation, got %d: %s", goneRec.Code, goneRec.Body.String())
	}

	// Delete share record.
	delRec := doJSONReq(t, srv, http.MethodDelete, "/api/v1/projects/"+project.ID+"/shares/"+created.ID, "test-token", nil)
	if delRec.Code != http.StatusNoContent {
		t.Fatalf("DELETE share -> %d", delRec.Code)
	}
}
