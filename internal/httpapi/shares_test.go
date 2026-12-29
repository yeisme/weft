package httpapi_test

import (
	"archive/zip"
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	sharecrypto "github.com/yeisme/weft/internal/share"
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

	// Where links lead is said before there is one, so that nobody makes one only this computer can open.
	var none apitypes.ListProjectSharesResponse
	if err := json.Unmarshal(doJSONReq(t, srv, http.MethodGet, "/api/v1/projects/"+project.ID+"/shares", "test-token", nil).Body.Bytes(), &none); err != nil || len(none.Items) != 0 || !strings.HasPrefix(none.BaseURL, "http://") {
		t.Fatalf("the list of links before the first: %v %+v", err, none)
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
	for _, asset := range view.Assets {
		if asset.MediaKind != "image" {
			if asset.ContentURL != "" {
				t.Fatal("non-picture exposed")
			}
			if got := doJSONReq(t, srv, http.MethodGet, "/api/v1/public/shares/"+created.Token+"/assets/"+asset.AssetID+"/content", "", nil); got.Code != 404 {
				t.Fatal(got.Code)
			}
			continue
		}
		if asset.ContentURL != "" {
			if got := doJSONReq(t, srv, http.MethodGet, asset.ContentURL, "", nil); got.Code != 200 || got.Header().Get("Cache-Control") != "no-store" {
				t.Errorf("revocable shared picture: %d, cache control %q", got.Code, got.Header().Get("Cache-Control"))
			}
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

func TestShareLedgerRejectsForeignOrigin(t *testing.T) {
	srv, _ := newTestServer(t)
	req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1/api/v1/shares", nil)
	req.Host = "127.0.0.1"
	req.Header.Set("Origin", "https://attacker.example")
	req.Header.Set("X-Weft-Token", "test-token")
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("foreign share origin -> %d, body=%s", rec.Code, rec.Body.String())
	}
}

func TestShareSeriesLedgerEndpoints(t *testing.T) {
	srv, _ := newTestServer(t)
	seed := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed?locale=en", "test-token", nil)
	if seed.Code != http.StatusOK {
		t.Fatalf("seed -> %d: %s", seed.Code, seed.Body.String())
	}
	projects := doJSONReq(t, srv, http.MethodGet, "/api/v1/projects", "test-token", nil)
	var projectList apitypes.ListProjectsResponse
	if err := json.Unmarshal(projects.Body.Bytes(), &projectList); err != nil || len(projectList.Items) == 0 {
		t.Fatalf("projects = %v", err)
	}
	create := doJSONReq(t, srv, http.MethodPost, "/api/v1/shares", "test-token", map[string]any{
		"source_kind": "project", "source_id": projectList.Items[0].ID, "title": "Launch kit", "visibility": "sealed", "locale": "bilingual",
	})
	if create.Code != http.StatusCreated {
		t.Fatalf("create share series -> %d: %s", create.Code, create.Body.String())
	}
	var series apitypes.ShareSeriesDTO
	if err := json.Unmarshal(create.Body.Bytes(), &series); err != nil || series.ID == "" || series.Visibility != apitypes.ShareSealed {
		t.Fatalf("invalid share series: %v %+v", err, series)
	}
	list := doJSONReq(t, srv, http.MethodGet, "/api/v1/shares", "test-token", nil)
	if list.Code != http.StatusOK {
		t.Fatalf("list share series -> %d: %s", list.Code, list.Body.String())
	}
	var listed struct {
		Items []apitypes.ShareSeriesDTO `json:"items"`
	}
	if err := json.Unmarshal(list.Body.Bytes(), &listed); err != nil || len(listed.Items) != 1 || listed.Items[0].ID != series.ID {
		t.Fatalf("listed share series = %+v, err=%v", listed, err)
	}
	get := doJSONReq(t, srv, http.MethodGet, "/api/v1/shares/"+series.ID, "test-token", nil)
	if get.Code != http.StatusOK {
		t.Fatalf("get share series -> %d: %s", get.Code, get.Body.String())
	}
	codeCreate := doJSONReq(t, srv, http.MethodPost, "/api/v1/shares/"+series.ID+"/codes", "test-token", map[string]any{"label": "Reviewer"})
	if codeCreate.Code != http.StatusCreated {
		t.Fatalf("create share code -> %d: %s", codeCreate.Code, codeCreate.Body.String())
	}
	var code apitypes.ShareCodeDTO
	if err := json.Unmarshal(codeCreate.Body.Bytes(), &code); err != nil || len(code.Code) != 32 || code.Label != "Reviewer" {
		t.Fatalf("invalid share code: %v %+v", err, code)
	}
	listCodes := doJSONReq(t, srv, http.MethodGet, "/api/v1/shares/"+series.ID+"/codes", "test-token", nil)
	if listCodes.Code != http.StatusOK || strings.Contains(listCodes.Body.String(), code.Code) {
		t.Fatalf("code leaked from list: %d %s", listCodes.Code, listCodes.Body.String())
	}
	revoke := doJSONReq(t, srv, http.MethodPost, "/api/v1/shares/"+series.ID+"/codes/"+code.ID+"/revoke", "test-token", nil)
	if revoke.Code != http.StatusNoContent {
		t.Fatalf("revoke share code -> %d: %s", revoke.Code, revoke.Body.String())
	}
}

func TestShareAuditEndpointReportsReadiness(t *testing.T) {
	srv, _ := newTestServer(t)
	seed := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed?locale=en", "test-token", nil)
	if seed.Code != http.StatusOK {
		t.Fatalf("seed -> %d: %s", seed.Code, seed.Body.String())
	}
	projects := doJSONReq(t, srv, http.MethodGet, "/api/v1/projects", "test-token", nil)
	var list apitypes.ListProjectsResponse
	if err := json.Unmarshal(projects.Body.Bytes(), &list); err != nil || len(list.Items) == 0 {
		t.Fatalf("projects = %v", err)
	}
	audit := doJSONReq(t, srv, http.MethodPost, "/api/v1/shares:audit", "test-token", map[string]any{"source_kind": "project", "source_id": list.Items[0].ID, "visibility": "unlisted"})
	if audit.Code != http.StatusOK {
		t.Fatalf("audit -> %d: %s", audit.Code, audit.Body.String())
	}
	var result apitypes.ShareAuditResponse
	if err := json.Unmarshal(audit.Body.Bytes(), &result); err != nil || result.SourceID != list.Items[0].ID || result.EligibleCount == 0 {
		t.Fatalf("audit = %+v, err=%v", result, err)
	}
	invalidAudit := doJSONReq(t, srv, http.MethodPost, "/api/v1/shares:audit", "test-token", map[string]any{"source_kind": "project", "source_id": list.Items[0].ID, "visibility": "private"})
	if invalidAudit.Code != http.StatusBadRequest {
		t.Fatalf("invalid audit visibility -> %d: %s", invalidAudit.Code, invalidAudit.Body.String())
	}
	export := doJSONReq(t, srv, http.MethodPost, "/api/v1/shares:export", "test-token", map[string]any{"source_kind": "project", "source_id": list.Items[0].ID, "visibility": "unlisted", "locale": "en"})
	if export.Code != http.StatusOK || export.Header().Get("Content-Type") != "application/zip" || len(export.Body.Bytes()) < 4 || string(export.Body.Bytes()[:2]) != "PK" {
		t.Fatalf("share export -> %d %q bytes=%d", export.Code, export.Header().Get("Content-Type"), len(export.Body.Bytes()))
	}
	if export.Header().Get("X-Weft-Share-Series") == "" || export.Header().Get("X-Weft-Share-Version") != "1" {
		t.Fatalf("share export headers = %v", export.Header())
	}
	zr, err := zip.NewReader(bytes.NewReader(export.Body.Bytes()), int64(export.Body.Len()))
	if err != nil {
		t.Fatal(err)
	}
	publicFiles := map[string]bool{}
	for _, file := range zr.File {
		publicFiles[file.Name] = true
	}
	for _, name := range []string{"index.html", "robots.txt", "_headers", "UPLOAD.md", "weft/site.json", "weft/content.weftpack"} {
		if !publicFiles[name] {
			t.Fatalf("unlisted archive missing %s", name)
		}
	}
	for _, file := range zr.File {
		if file.Name == "UPLOAD.md" {
			r, _ := file.Open()
			guide, _ := io.ReadAll(r)
			_ = r.Close()
			if !bytes.Contains(guide, []byte("发布 Weft 分享")) {
				t.Fatal("unlisted archive upload guide is not bilingual")
			}
		}
		if file.Name == "index.html" {
			r, _ := file.Open()
			index, _ := io.ReadAll(r)
			_ = r.Close()
			if !bytes.Contains(index, []byte("Content-Security-Policy")) || bytes.Contains(index, []byte("unsafe-eval")) {
				t.Fatal("unlisted archive has unsafe or missing CSP")
			}
		}
	}
	versions := doJSONReq(t, srv, http.MethodGet, "/api/v1/shares/"+export.Header().Get("X-Weft-Share-Series")+"/versions", "test-token", nil)
	var versionList apitypes.ListShareVersionsResponse
	if versions.Code != http.StatusOK || json.Unmarshal(versions.Body.Bytes(), &versionList) != nil || len(versionList.Items) != 1 || versionList.Items[0].ContentSHA256 != export.Header().Get("X-Weft-Share-SHA256") {
		t.Fatalf("share versions -> %d %s %+v", versions.Code, versions.Body.String(), versionList)
	}
}

func TestShareExportSerializesVersionAllocation(t *testing.T) {
	srv, _ := newTestServer(t)
	seed := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed?locale=en", "test-token", nil)
	if seed.Code != http.StatusOK {
		t.Fatalf("seed -> %d: %s", seed.Code, seed.Body.String())
	}
	projects := doJSONReq(t, srv, http.MethodGet, "/api/v1/projects", "test-token", nil)
	var list apitypes.ListProjectsResponse
	if err := json.Unmarshal(projects.Body.Bytes(), &list); err != nil || len(list.Items) == 0 {
		t.Fatalf("projects = %v", err)
	}
	seriesRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/shares", "test-token", map[string]any{
		"source_kind": "project", "source_id": list.Items[0].ID, "visibility": "unlisted", "title": "Concurrent exports",
	})
	var series apitypes.ShareSeriesDTO
	if seriesRec.Code != http.StatusCreated || json.Unmarshal(seriesRec.Body.Bytes(), &series) != nil {
		t.Fatalf("series -> %d: %s", seriesRec.Code, seriesRec.Body.String())
	}

	var wg sync.WaitGroup
	results := make(chan int, 2)
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/shares:export", "test-token", map[string]any{
				"source_kind": "project", "source_id": list.Items[0].ID, "series_id": series.ID, "visibility": "unlisted",
			})
			if rec.Code != http.StatusOK {
				t.Errorf("concurrent export -> %d: %s", rec.Code, rec.Body.String())
				return
			}
			results <- atoiHeader(t, rec.Header().Get("X-Weft-Share-Version"))
		}()
	}
	wg.Wait()
	close(results)
	versions := map[int]bool{}
	for version := range results {
		versions[version] = true
	}
	if len(versions) != 2 || !versions[1] || !versions[2] {
		t.Fatalf("concurrent export versions = %v, want 1 and 2", versions)
	}
}

func atoiHeader(t *testing.T, value string) int {
	t.Helper()
	var parsed int
	if _, err := fmt.Sscanf(value, "%d", &parsed); err != nil {
		t.Fatalf("invalid share version header %q: %v", value, err)
	}
	return parsed
}

func TestSealedShareExportEncryptsPackPayload(t *testing.T) {
	srv, _ := newTestServer(t)
	seed := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed?locale=en", "test-token", nil)
	if seed.Code != http.StatusOK {
		t.Fatalf("seed -> %d", seed.Code)
	}
	projects := doJSONReq(t, srv, http.MethodGet, "/api/v1/projects", "test-token", nil)
	var list apitypes.ListProjectsResponse
	if json.Unmarshal(projects.Body.Bytes(), &list) != nil || len(list.Items) == 0 {
		t.Fatal("expected project")
	}
	series := doJSONReq(t, srv, http.MethodPost, "/api/v1/shares", "test-token", map[string]any{"source_kind": "project", "source_id": list.Items[0].ID, "visibility": "sealed", "title": "Encrypted"})
	var created apitypes.ShareSeriesDTO
	if series.Code != http.StatusCreated || json.Unmarshal(series.Body.Bytes(), &created) != nil {
		t.Fatalf("series -> %d", series.Code)
	}
	code := doJSONReq(t, srv, http.MethodPost, "/api/v1/shares/"+created.ID+"/codes", "test-token", map[string]any{"label": "A"})
	if code.Code != http.StatusCreated {
		t.Fatalf("code -> %d", code.Code)
	}
	var codeDTO apitypes.ShareCodeDTO
	if json.Unmarshal(code.Body.Bytes(), &codeDTO) != nil || codeDTO.Code == "" {
		t.Fatal("expected plaintext creation code")
	}
	export := doJSONReq(t, srv, http.MethodPost, "/api/v1/shares:export", "test-token", map[string]any{"source_kind": "project", "source_id": list.Items[0].ID, "series_id": created.ID, "visibility": "sealed"})
	if export.Code != http.StatusOK || export.Header().Get("Content-Type") != "application/zip" {
		t.Fatalf("sealed export -> %d %q", export.Code, export.Header().Get("Content-Type"))
	}
	zr, err := zip.NewReader(bytes.NewReader(export.Body.Bytes()), int64(export.Body.Len()))
	if err != nil {
		t.Fatal(err)
	}
	for i := 1; i < len(zr.File); i++ {
		if zr.File[i-1].Name >= zr.File[i].Name {
			t.Fatalf("sealed archive paths repeated or not sorted: %q, %q", zr.File[i-1].Name, zr.File[i].Name)
		}
	}
	seen := map[string]bool{}
	for _, f := range zr.File {
		seen[f.Name] = true
	}
	for _, name := range []string{"index.html", "robots.txt", "_headers", "UPLOAD.md", "weft/site.json", "weft/sealed/content.enc", "weft/sealed/keys.json"} {
		if !seen[name] {
			t.Fatalf("sealed archive missing %s", name)
		}
	}
	viewerFound := false
	for name := range seen {
		if strings.HasPrefix(name, "weft/viewer/") && strings.HasSuffix(name, ".js") {
			viewerFound = true
			break
		}
	}
	if !viewerFound {
		t.Fatal("sealed archive missing static viewer bundle")
	}
	for _, file := range zr.File {
		if file.Name == "UPLOAD.md" {
			r, _ := file.Open()
			guide, _ := io.ReadAll(r)
			_ = r.Close()
			if !bytes.Contains(guide, []byte("发布加密 Weft 分享")) {
				t.Fatal("sealed archive upload guide is not bilingual")
			}
		}
		if file.Name == "index.html" {
			r, _ := file.Open()
			index, _ := io.ReadAll(r)
			_ = r.Close()
			if !bytes.Contains(index, []byte("Content-Security-Policy")) || bytes.Contains(index, []byte("https:")) {
				t.Fatal("sealed archive CSP permits third-party HTTPS content")
			}
		}
	}
	if bytes.Contains(export.Body.Bytes(), []byte(list.Items[0].Title)) {
		t.Fatalf("sealed archive leaked project title %q outside encrypted content", list.Items[0].Title)
	}
	var site struct {
		PackID  string `json:"pack_id"`
		Version uint32 `json:"version"`
	}
	var keys struct {
		Entries []struct {
			CodeID  string `json:"code_id"`
			Wrapped string `json:"wrapped"`
		} `json:"entries"`
	}
	readZip := func(name string) []byte {
		for _, f := range zr.File {
			if f.Name == name {
				r, _ := f.Open()
				defer r.Close()
				b, _ := io.ReadAll(r)
				return b
			}
		}
		return nil
	}
	if json.Unmarshal(readZip("weft/site.json"), &site) != nil || json.Unmarshal(readZip("weft/sealed/keys.json"), &keys) != nil {
		t.Fatal("invalid sealed metadata")
	}
	rawCode, err := sharecrypto.ParseCode(codeDTO.Code)
	if err != nil {
		t.Fatal(err)
	}
	var wrapped []byte
	for _, entry := range keys.Entries {
		if entry.CodeID == sharecrypto.CodeID(rawCode) {
			wrapped, err = base64.RawURLEncoding.DecodeString(entry.Wrapped)
			break
		}
	}
	if err != nil || len(wrapped) == 0 {
		t.Fatal("wrapped code key missing")
	}
	cek, err := sharecrypto.UnwrapContentKey(rawCode, site.PackID, site.Version, wrapped)
	if err != nil {
		t.Fatal(err)
	}
	plain, err := sharecrypto.DecryptContent(cek, site.PackID, site.Version, readZip("weft/sealed/content.enc"))
	if err != nil || len(plain) < 2 || string(plain[:2]) != "PK" {
		t.Fatalf("decrypt sealed payload: %v", err)
	}
	revoke := doJSONReq(t, srv, http.MethodPost, "/api/v1/shares/"+created.ID+"/codes/"+codeDTO.ID+"/revoke", "test-token", nil)
	if revoke.Code != http.StatusNoContent {
		t.Fatalf("revoke code -> %d: %s", revoke.Code, revoke.Body.String())
	}
	blocked := doJSONReq(t, srv, http.MethodPost, "/api/v1/shares:export", "test-token", map[string]any{"source_kind": "project", "source_id": list.Items[0].ID, "series_id": created.ID, "visibility": "sealed"})
	if blocked.Code != http.StatusBadRequest {
		t.Fatalf("revoked code export -> %d: %s", blocked.Code, blocked.Body.String())
	}
}
