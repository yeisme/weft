package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

type vaultMockService struct {
	*mockService
	vault kernel.VaultStore
}

func (v *vaultMockService) Vault() kernel.VaultStore {
	return v.vault
}

func makeVaultTestPNG(t *testing.T, w, h int, withAlpha bool) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			if withAlpha && (x < w/4 || x >= (3*w)/4 || y < h/4 || y >= (3*h)/4) {
				img.SetNRGBA(x, y, color.NRGBA{R: 0, G: 0, B: 0, A: 0})
			} else {
				img.SetNRGBA(x, y, color.NRGBA{R: uint8((x * 3) % 255), G: uint8((y * 5) % 255), B: 180, A: 255})
			}
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	return buf.Bytes()
}

func assertNoHostPathLeak(t *testing.T, label, payload string) {
	t.Helper()
	if httpapi.ContainsHostAbsolutePath(payload) {
		t.Fatalf("%s leaked host absolute path: %s", label, payload)
	}
}

func TestVaultHTTPEndpointsAndMediaCapabilityServer(t *testing.T) {
	ctx := context.Background()
	vaultDir := filepath.Join(t.TempDir(), "vault")

	baseMock := newMockService()
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{
		VaultDir: vaultDir,
		EventHub: baseMock.hub,
	})
	if err != nil {
		t.Fatalf("ingest.NewService: %v", err)
	}
	defer vaultSvc.Close()

	// Reject wildcard AllowedOrigin on MediaServer construction.
	if _, err := httpapi.NewMediaServer(vaultSvc, httpapi.MediaServerOptions{AllowedOrigin: "*"}); err == nil {
		t.Fatal("expected NewMediaServer to reject wildcard AllowedOrigin '*'")
	}

	var nowUnix atomic.Int64
	nowUnix.Store(time.Now().UTC().Unix())
	mediaSrv, err := httpapi.NewMediaServer(vaultSvc, httpapi.MediaServerOptions{
		AllowedOrigin: "mygo://localhost",
		TTL:           10 * time.Minute,
		Clock:         func() time.Time { return time.Unix(nowUnix.Load(), 0).UTC() },
	})
	if err != nil {
		t.Fatalf("NewMediaServer: %v", err)
	}
	if err := mediaSrv.Start(); err != nil {
		t.Fatalf("mediaSrv.Start: %v", err)
	}
	defer mediaSrv.Close()

	if !strings.HasPrefix(mediaSrv.Addr(), "127.0.0.1:") {
		t.Fatalf("MediaServer bound to %q, want loopback 127.0.0.1:<port>", mediaSrv.Addr())
	}

	svc := &vaultMockService{mockService: baseMock, vault: vaultSvc}
	srv := httpapi.NewServer(svc, httpapi.Options{
		AllowedOrigins: []string{"mygo://localhost"},
		MediaServer:    mediaSrv,
	})

	// 1. Multipart ingest with host path in filename & source_label (must be scrubbed).
	pngBytes := makeVaultTestPNG(t, 200, 160, true)
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("kind", "slot")
	_ = mw.WriteField("slot", "head_core")
	_ = mw.WriteField("view_id", "detail_front")
	_ = mw.WriteField("source_label", "/Users/alice/Desktop/secret.png")
	_ = mw.WriteField("tags", "style:cyberpunk,subject:hero_01")
	fw, err := mw.CreateFormFile("file", "/Users/alice/Desktop/赛博真肤质头模.png")
	if err != nil {
		t.Fatalf("CreateFormFile: %v", err)
	}
	_, _ = fw.Write(pngBytes)
	// Trailing field after file part must also be applied cleanly!
	_ = mw.WriteField("note", "trailing multipart note")
	_ = mw.Close()

	req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/vault/assets:ingest", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("ingest status = %d, want 201; body=%s", rec.Code, rec.Body.String())
	}
	assertNoHostPathLeak(t, "ingest response", rec.Body.String())

	var ingestResp apitypes.IngestAssetResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &ingestResp); err != nil {
		t.Fatalf("decode ingest response: %v", err)
	}
	if ingestResp.DedupeHit {
		t.Fatal("first ingest DedupeHit = true, want false")
	}
	assetID := ingestResp.Asset.ID
	if !strings.HasPrefix(assetID, "ast_") {
		t.Fatalf("asset ID = %q, want ast_ prefix", assetID)
	}
	if ingestResp.Asset.Note != "trailing multipart note" {
		t.Fatalf("trailing multipart note = %q, want %q", ingestResp.Asset.Note, "trailing multipart note")
	}
	if strings.Contains(ingestResp.Asset.SourceLabel, "/Users/") {
		t.Fatalf("source_label leaked host path: %q", ingestResp.Asset.SourceLabel)
	}

	// Wait for async analysis worker to finish so thumbnails & alpha metrics exist.
	waitCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	if err := vaultSvc.WaitIdle(waitCtx); err != nil {
		t.Fatalf("vaultSvc.WaitIdle: %v", err)
	}

	// 2. Duplicate raw upload must dedup idempotently (200 OK, dedupe_hit=true).
	reqDup := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/vault/assets:ingest?source_label=clipboard", bytes.NewReader(pngBytes))
	reqDup.Header.Set("Content-Type", "image/png")
	recDup := httptest.NewRecorder()
	srv.ServeHTTP(recDup, reqDup)
	if recDup.Code != http.StatusOK {
		t.Fatalf("duplicate ingest status = %d, want 200; body=%s", recDup.Code, recDup.Body.String())
	}
	var dupResp apitypes.IngestAssetResponse
	_ = json.Unmarshal(recDup.Body.Bytes(), &dupResp)
	if !dupResp.DedupeHit || dupResp.Asset.ID != assetID {
		t.Fatalf("expected dedupe hit onto %s, got %+v", assetID, dupResp)
	}

	// 3. GET /api/v1/vault/assets search by CJK trigram, slot, and tag.
	reqList := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/assets?q=真肤质&slot=head_core&tag=style:cyberpunk", nil)
	recList := httptest.NewRecorder()
	srv.ServeHTTP(recList, reqList)
	if recList.Code != http.StatusOK {
		t.Fatalf("list assets status = %d, body=%s", recList.Code, recList.Body.String())
	}
	assertNoHostPathLeak(t, "list assets", recList.Body.String())
	var listResp apitypes.ListAssetsResponse
	_ = json.Unmarshal(recList.Body.Bytes(), &listResp)
	if listResp.Total != 1 || len(listResp.Items) != 1 || listResp.Items[0].ID != assetID {
		t.Fatalf("list assets = %+v, want 1 item %s", listResp, assetID)
	}
	if listResp.Items[0].Blob == nil || listResp.Items[0].Blob.HasAlpha == nil || !*listResp.Items[0].Blob.HasAlpha {
		t.Fatalf("expected analyzed alpha metadata on listed asset, got %+v", listResp.Items[0].Blob)
	}

	// 4. GET /api/v1/vault/assets/{id} -> ETag W/"<rev>".
	reqGet := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/assets/"+assetID, nil)
	recGet := httptest.NewRecorder()
	srv.ServeHTTP(recGet, reqGet)
	if recGet.Code != http.StatusOK {
		t.Fatalf("get asset status = %d", recGet.Code)
	}
	currentETag := recGet.Header().Get("ETag")
	if !strings.HasPrefix(currentETag, `W/"`) {
		t.Fatalf("GET asset ETag = %q, want weak ETag W/\"<rev>\"", currentETag)
	}

	// 5. PATCH /api/v1/vault/assets/{id}: If-Match 428, 412, and 200.
	reqNoMatch := httptest.NewRequest(http.MethodPatch, "http://127.0.0.1:18990/api/v1/vault/assets/"+assetID, strings.NewReader(`{"qa_status":"approved"}`))
	reqNoMatch.Header.Set("Content-Type", "application/json")
	recNoMatch := httptest.NewRecorder()
	srv.ServeHTTP(recNoMatch, reqNoMatch)
	if recNoMatch.Code != http.StatusPreconditionRequired {
		t.Fatalf("PATCH without If-Match status = %d, want 428", recNoMatch.Code)
	}

	reqStale := httptest.NewRequest(http.MethodPatch, "http://127.0.0.1:18990/api/v1/vault/assets/"+assetID, strings.NewReader(`{"qa_status":"approved"}`))
	reqStale.Header.Set("Content-Type", "application/json")
	reqStale.Header.Set("If-Match", `W/"999"`)
	recStale := httptest.NewRecorder()
	srv.ServeHTTP(recStale, reqStale)
	if recStale.Code != http.StatusPreconditionFailed {
		t.Fatalf("PATCH stale If-Match status = %d, want 412", recStale.Code)
	}

	reqPatch := httptest.NewRequest(http.MethodPatch, "http://127.0.0.1:18990/api/v1/vault/assets/"+assetID, strings.NewReader(`{"qa_status":"approved","title":"赛博头模定稿"}`))
	reqPatch.Header.Set("Content-Type", "application/json")
	reqPatch.Header.Set("If-Match", currentETag)
	recPatch := httptest.NewRecorder()
	srv.ServeHTTP(recPatch, reqPatch)
	if recPatch.Code != http.StatusOK {
		t.Fatalf("PATCH valid If-Match status = %d, body=%s", recPatch.Code, recPatch.Body.String())
	}
	nextETag := recPatch.Header().Get("ETag")
	if nextETag == currentETag {
		t.Fatalf("expected updated ETag after PATCH, still %q", nextETag)
	}

	// 6. Content streaming: derived thumb256 (immutable) + original 206 Range!
	reqThumb := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/assets/"+assetID+"/content?variant=thumb256", nil)
	recThumb := httptest.NewRecorder()
	srv.ServeHTTP(recThumb, reqThumb)
	if recThumb.Code != http.StatusOK {
		t.Fatalf("GET thumb256 status = %d, body=%s", recThumb.Code, recThumb.Body.String())
	}
	if !strings.Contains(recThumb.Header().Get("Cache-Control"), "immutable") {
		t.Fatalf("thumb256 Cache-Control = %q, want immutable", recThumb.Header().Get("Cache-Control"))
	}
	if recThumb.Header().Get("ETag") == "" || recThumb.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("thumb256 headers: ETag=%q CT=%q", recThumb.Header().Get("ETag"), recThumb.Header().Get("Content-Type"))
	}

	reqRange := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/assets/"+assetID+"/content?variant=original", nil)
	reqRange.Header.Set("Range", "bytes=0-63")
	recRange := httptest.NewRecorder()
	srv.ServeHTTP(recRange, reqRange)
	if recRange.Code != http.StatusPartialContent {
		t.Fatalf("GET original Range status = %d, want 206", recRange.Code)
	}
	if recRange.Body.Len() != 64 || !bytes.Equal(recRange.Body.Bytes(), pngBytes[:64]) {
		t.Fatalf("Range body mismatch: len=%d", recRange.Body.Len())
	}

	// 7. Collections + Items endpoints.
	reqCol := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/vault/collections", strings.NewReader(`{"kind":"subject_kit","name":"Cyber Hero Kit"}`))
	reqCol.Header.Set("Content-Type", "application/json")
	recCol := httptest.NewRecorder()
	srv.ServeHTTP(recCol, reqCol)
	if recCol.Code != http.StatusCreated {
		t.Fatalf("POST collections status = %d, body=%s", recCol.Code, recCol.Body.String())
	}
	var colDTO apitypes.CollectionDTO
	_ = json.Unmarshal(recCol.Body.Bytes(), &colDTO)

	itemBody := fmt.Sprintf(`{"asset_id":%q,"position":1.0,"binding_role":"identity_source"}`, assetID)
	reqItem := httptest.NewRequest(http.MethodPut, "http://127.0.0.1:18990/api/v1/vault/collections/"+colDTO.ID+"/items", strings.NewReader(itemBody))
	reqItem.Header.Set("Content-Type", "application/json")
	recItem := httptest.NewRecorder()
	srv.ServeHTTP(recItem, reqItem)
	if recItem.Code != http.StatusOK {
		t.Fatalf("PUT collection item status = %d, body=%s", recItem.Code, recItem.Body.String())
	}
	var updatedCol apitypes.CollectionDTO
	_ = json.Unmarshal(recItem.Body.Bytes(), &updatedCol)
	if len(updatedCol.Items) != 1 || len(updatedCol.Items[0].ForbidJSON) == 0 {
		t.Fatalf("expected 1 kit item with default forbid_json, got %+v", updatedCol.Items)
	}

	// 8. Template asset links endpoints + drift detection.
	linkBody := fmt.Sprintf(`{"asset_id":%q,"repo_id":"official","solution_ref":"promptrepo://official/image/hero@1.0.0-beta.1","role":"main","locale":"en","purpose":"cover","pinned_template_digest":"sha256:olddigest"}`, assetID)
	reqLink := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/vault/links", strings.NewReader(linkBody))
	reqLink.Header.Set("Content-Type", "application/json")
	recLink := httptest.NewRecorder()
	srv.ServeHTTP(recLink, reqLink)
	if recLink.Code != http.StatusCreated {
		t.Fatalf("POST links status = %d, body=%s", recLink.Code, recLink.Body.String())
	}
	var linkDTO apitypes.TemplateAssetLinkDTO
	_ = json.Unmarshal(recLink.Body.Bytes(), &linkDTO)

	reqListLinks := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/links?solution_ref=promptrepo://official/image/hero@1.0.0-beta.1&role=main&locale=en&current_digest=sha256:newdigest", nil)
	recListLinks := httptest.NewRecorder()
	srv.ServeHTTP(recListLinks, reqListLinks)
	if recListLinks.Code != http.StatusOK {
		t.Fatalf("GET links status = %d", recListLinks.Code)
	}
	var linksResp apitypes.ListTemplateAssetLinksResponse
	_ = json.Unmarshal(recListLinks.Body.Bytes(), &linksResp)
	if len(linksResp.Items) != 1 || !linksResp.Items[0].TemplateDrifted {
		t.Fatalf("expected 1 drifted link, got %+v", linksResp.Items)
	}

	// 9. POST /api/v1/vault/media-cap -> live loopback MediaServer verification!
	capReqBody := fmt.Sprintf(`{"asset_id":%q,"variant":"original"}`, assetID)
	reqCap := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/vault/media-cap", strings.NewReader(capReqBody))
	reqCap.Header.Set("Content-Type", "application/json")
	recCap := httptest.NewRecorder()
	srv.ServeHTTP(recCap, reqCap)
	if recCap.Code != http.StatusOK {
		t.Fatalf("POST media-cap status = %d, body=%s", recCap.Code, recCap.Body.String())
	}
	assertNoHostPathLeak(t, "media-cap response", recCap.Body.String())

	var capResp httpapi.MediaCapResponse
	if err := json.Unmarshal(recCap.Body.Bytes(), &capResp); err != nil {
		t.Fatalf("decode media-cap response: %v", err)
	}
	if !strings.HasPrefix(capResp.URL, "http://127.0.0.1:") || !strings.Contains(capResp.URL, "/m/") {
		t.Fatalf("unexpected media-cap URL: %q", capResp.URL)
	}

	// 9a. Live HTTP GET on loopback MediaServer with exact Origin mygo://localhost & 206 Range.
	httpClient := &http.Client{Timeout: 5 * time.Second}
	liveReq, err := http.NewRequest(http.MethodGet, capResp.URL, nil)
	if err != nil {
		t.Fatalf("NewRequest media-cap URL: %v", err)
	}
	liveReq.Header.Set("Origin", "mygo://localhost")
	liveReq.Header.Set("Range", "bytes=0-31")
	liveResp, err := httpClient.Do(liveReq)
	if err != nil {
		t.Fatalf("GET live MediaServer: %v", err)
	}
	liveBytes, _ := io.ReadAll(liveResp.Body)
	_ = liveResp.Body.Close()

	if liveResp.StatusCode != http.StatusPartialContent {
		t.Fatalf("MediaServer Range status = %d, want 206", liveResp.StatusCode)
	}
	if gotACAO := liveResp.Header.Get("Access-Control-Allow-Origin"); gotACAO != "mygo://localhost" {
		t.Fatalf("MediaServer ACAO = %q, want mygo://localhost (NEVER *)", gotACAO)
	}
	if liveResp.Header.Get("Cache-Control") != "no-store" {
		t.Fatalf("MediaServer Cache-Control = %q, want no-store", liveResp.Header.Get("Cache-Control"))
	}
	if liveResp.Header.Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("MediaServer X-Content-Type-Options = %q, want nosniff", liveResp.Header.Get("X-Content-Type-Options"))
	}
	if len(liveBytes) != 32 || !bytes.Equal(liveBytes, pngBytes[:32]) {
		t.Fatalf("MediaServer 206 payload mismatch: len=%d", len(liveBytes))
	}

	// 9b. Tampered HMAC signature -> 403 FORBIDDEN_ORIGIN.
	tamperedReq, _ := http.NewRequest(http.MethodGet, capResp.URL+"tampered", nil)
	tamperedReq.Header.Set("Origin", "mygo://localhost")
	tamperedResp, err := httpClient.Do(tamperedReq)
	if err != nil {
		t.Fatalf("GET tampered cap: %v", err)
	}
	_, _ = io.Copy(io.Discard, tamperedResp.Body)
	_ = tamperedResp.Body.Close()
	if tamperedResp.StatusCode != http.StatusForbidden {
		t.Fatalf("tampered cap status = %d, want 403", tamperedResp.StatusCode)
	}

	// 9c. Cross-origin request from untrusted site -> 403 FORBIDDEN_ORIGIN (no ACAO).
	evilOriginReq, _ := http.NewRequest(http.MethodGet, capResp.URL, nil)
	evilOriginReq.Header.Set("Origin", "https://evil.example")
	evilOriginResp, err := httpClient.Do(evilOriginReq)
	if err != nil {
		t.Fatalf("GET evil origin: %v", err)
	}
	_, _ = io.Copy(io.Discard, evilOriginResp.Body)
	_ = evilOriginResp.Body.Close()
	if evilOriginResp.StatusCode != http.StatusForbidden {
		t.Fatalf("evil origin status = %d, want 403", evilOriginResp.StatusCode)
	}
	if evilOriginResp.Header.Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("evil origin must not receive ACAO, got %q", evilOriginResp.Header.Get("Access-Control-Allow-Origin"))
	}

	// 9d. Disallowed Host header (DNS rebinding) -> 403 FORBIDDEN_ORIGIN.
	badHostReq := httptest.NewRequest(http.MethodGet, "http://evil.example:9999/m/"+capResp.Cap, nil)
	badHostRec := httptest.NewRecorder()
	mediaSrv.ServeHTTP(badHostRec, badHostReq)
	if badHostRec.Code != http.StatusForbidden {
		t.Fatalf("disallowed Host status = %d, want 403", badHostRec.Code)
	}

	// 9e. Expired capability (+11 minutes) -> 403 FORBIDDEN_ORIGIN.
	nowUnix.Add(int64((11 * time.Minute).Seconds()))
	expReq, _ := http.NewRequest(http.MethodGet, capResp.URL, nil)
	expReq.Header.Set("Origin", "mygo://localhost")
	expResp, err := httpClient.Do(expReq)
	if err != nil {
		t.Fatalf("GET expired cap: %v", err)
	}
	_, _ = io.Copy(io.Discard, expResp.Body)
	_ = expResp.Body.Close()
	if expResp.StatusCode != http.StatusForbidden {
		t.Fatalf("expired cap status = %d, want 403", expResp.StatusCode)
	}

	// 10. DELETE /api/v1/vault/assets/{id} enforces If-Match 428 / 412 / 200.
	reqDelNoMatch := httptest.NewRequest(http.MethodDelete, "http://127.0.0.1:18990/api/v1/vault/assets/"+assetID, nil)
	recDelNoMatch := httptest.NewRecorder()
	srv.ServeHTTP(recDelNoMatch, reqDelNoMatch)
	if recDelNoMatch.Code != http.StatusPreconditionRequired {
		t.Fatalf("DELETE without If-Match status = %d, want 428", recDelNoMatch.Code)
	}

	reqDel := httptest.NewRequest(http.MethodDelete, "http://127.0.0.1:18990/api/v1/vault/assets/"+assetID, nil)
	reqDel.Header.Set("If-Match", nextETag)
	recDel := httptest.NewRecorder()
	srv.ServeHTTP(recDel, reqDel)
	if recDel.Code != http.StatusOK {
		t.Fatalf("DELETE valid If-Match status = %d, body=%s", recDel.Code, recDel.Body.String())
	}

	// Soft-deleted asset is no longer visible on GET.
	reqGone := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/assets/"+assetID, nil)
	recGone := httptest.NewRecorder()
	srv.ServeHTTP(recGone, reqGone)
	if recGone.Code != http.StatusNotFound {
		t.Fatalf("GET after DELETE status = %d, want 404", recGone.Code)
	}

	// 11. Unsupported MIME on ingest returns 415 UNSUPPORTED_MEDIA, and deleting link/collection item works cleanly.
	reqBadMIME := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/vault/assets:ingest", strings.NewReader("not an image"))
	reqBadMIME.Header.Set("Content-Type", "text/plain")
	recBadMIME := httptest.NewRecorder()
	srv.ServeHTTP(recBadMIME, reqBadMIME)
	if recBadMIME.Code != http.StatusUnsupportedMediaType {
		t.Fatalf("unsupported MIME ingest status = %d, want 415; body=%s", recBadMIME.Code, recBadMIME.Body.String())
	}

	reqDelLink := httptest.NewRequest(http.MethodDelete, "http://127.0.0.1:18990/api/v1/vault/links/"+linkDTO.ID, nil)
	recDelLink := httptest.NewRecorder()
	srv.ServeHTTP(recDelLink, reqDelLink)
	if recDelLink.Code != http.StatusOK {
		t.Fatalf("DELETE link status = %d, body=%s", recDelLink.Code, recDelLink.Body.String())
	}

	reqDelItem := httptest.NewRequest(http.MethodDelete, "http://127.0.0.1:18990/api/v1/vault/collections/"+colDTO.ID+"/items/"+assetID, nil)
	recDelItem := httptest.NewRecorder()
	srv.ServeHTTP(recDelItem, reqDelItem)
	if recDelItem.Code != http.StatusOK {
		t.Fatalf("DELETE collection item status = %d, body=%s", recDelItem.Code, recDelItem.Body.String())
	}

	// Verify If-None-Match 304 on derived thumbnail + link asset_id/purpose filters on a fresh asset.
	pngBytes2 := makeVaultTestPNG(t, 128, 128, false)
	req2 := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/vault/assets:ingest?kind=slot&slot=environment_shell", bytes.NewReader(pngBytes2))
	req2.Header.Set("Content-Type", "image/png")
	rec2 := httptest.NewRecorder()
	srv.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusCreated {
		t.Fatalf("second asset ingest status = %d", rec2.Code)
	}
	var resp2 apitypes.IngestAssetResponse
	_ = json.Unmarshal(rec2.Body.Bytes(), &resp2)
	_ = vaultSvc.WaitIdle(ctx)

	reqThumb2 := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/assets/"+resp2.Asset.ID+"/content?variant=thumb256", nil)
	recThumb2 := httptest.NewRecorder()
	srv.ServeHTTP(recThumb2, reqThumb2)
	if recThumb2.Code != http.StatusOK || recThumb2.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("opaque thumb256 = (%d, %q), want (200, image/jpeg)", recThumb2.Code, recThumb2.Header().Get("Content-Type"))
	}
	reqNotMod := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/assets/"+resp2.Asset.ID+"/content?variant=thumb256", nil)
	reqNotMod.Header.Set("If-None-Match", recThumb2.Header().Get("ETag"))
	recNotMod := httptest.NewRecorder()
	srv.ServeHTTP(recNotMod, reqNotMod)
	if recNotMod.Code != http.StatusNotModified {
		t.Fatalf("If-None-Match status = %d, want 304", recNotMod.Code)
	}

	_ = domain.ErrNotFound
}

func TestVaultListAssetsAndLinksQueryFilters(t *testing.T) {
	ctx := context.Background()
	vaultDir := filepath.Join(t.TempDir(), "vault")

	baseMock := newMockService()
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{
		VaultDir: vaultDir,
		EventHub: baseMock.hub,
	})
	if err != nil {
		t.Fatalf("ingest.NewService: %v", err)
	}
	defer vaultSvc.Close()

	svc := &vaultMockService{mockService: baseMock, vault: vaultSvc}
	srv := httpapi.NewServer(svc, httpapi.Options{})

	ingestAsset := func(w, h int, withAlpha bool, query string) apitypes.AssetDTO {
		t.Helper()
		raw := makeVaultTestPNG(t, w, h, withAlpha)
		req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/vault/assets:ingest?"+query, bytes.NewReader(raw))
		req.Header.Set("Content-Type", "image/png")
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("ingest(%s) status = %d, body=%s", query, rec.Code, rec.Body.String())
		}
		var out apitypes.IngestAssetResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatalf("decode ingest: %v", err)
		}
		return out.Asset
	}

	a1 := ingestAsset(40, 40, true, "kind=slot&slot=head_core&view_id=detail_front&rights=internal&sensitivity=normal&title=A1")
	a2 := ingestAsset(44, 44, true, "kind=slot&slot=head_core&view_id=left_profile&rights=public-eval&sensitivity=personal&title=A2")
	a3 := ingestAsset(48, 48, true, "kind=slot&slot=head_core&view_id=detail_front&rights=internal&sensitivity=restricted&title=A3")
	_ = vaultSvc.WaitIdle(ctx)

	// 1. Filter by view_id=detail_front + pagination (limit=1 -> total=2, next_cursor="1").
	reqV1 := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/assets?view_id=detail_front&limit=1", nil)
	recV1 := httptest.NewRecorder()
	srv.ServeHTTP(recV1, reqV1)
	if recV1.Code != http.StatusOK {
		t.Fatalf("list view_id page1 status = %d, body=%s", recV1.Code, recV1.Body.String())
	}
	var page1 apitypes.ListAssetsResponse
	_ = json.Unmarshal(recV1.Body.Bytes(), &page1)
	if page1.Total != 2 || len(page1.Items) != 1 || page1.NextCursor != "1" {
		t.Fatalf("view_id page1 = total:%d len:%d next:%q, want total:2 len:1 next:\"1\"", page1.Total, len(page1.Items), page1.NextCursor)
	}

	reqV2 := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/assets?view_id=detail_front&limit=1&cursor=1", nil)
	recV2 := httptest.NewRecorder()
	srv.ServeHTTP(recV2, reqV2)
	var page2 apitypes.ListAssetsResponse
	_ = json.Unmarshal(recV2.Body.Bytes(), &page2)
	if page2.Total != 2 || len(page2.Items) != 1 || page2.NextCursor != "" || page2.Items[0].ID == page1.Items[0].ID {
		t.Fatalf("view_id page2 unexpected: %+v (page1=%+v)", page2, page1)
	}

	// 2. Filter by rights=public-eval -> only a2.
	reqR := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/assets?rights=public-eval", nil)
	recR := httptest.NewRecorder()
	srv.ServeHTTP(recR, reqR)
	var respR apitypes.ListAssetsResponse
	_ = json.Unmarshal(recR.Body.Bytes(), &respR)
	if respR.Total != 1 || len(respR.Items) != 1 || respR.Items[0].ID != a2.ID {
		t.Fatalf("rights=public-eval got %+v, want [%s]", respR, a2.ID)
	}

	// 3. Filter by sensitivity=restricted + view_id=detail_front -> only a3.
	reqS := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/assets?view_id=detail_front&rights=internal&sensitivity=restricted", nil)
	recS := httptest.NewRecorder()
	srv.ServeHTTP(recS, reqS)
	var respS apitypes.ListAssetsResponse
	_ = json.Unmarshal(recS.Body.Bytes(), &respS)
	if respS.Total != 1 || len(respS.Items) != 1 || respS.Items[0].ID != a3.ID {
		t.Fatalf("sensitivity=restricted got %+v, want [%s]", respS, a3.ID)
	}

	// 4. Invalid view_id / rights / sensitivity enum values return 400 INVALID_ARGUMENT.
	for _, badQuery := range []string{"view_id=bogus", "rights=bogus", "sensitivity=bogus"} {
		reqBad := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/assets?"+badQuery, nil)
		recBad := httptest.NewRecorder()
		srv.ServeHTTP(recBad, reqBad)
		if recBad.Code != http.StatusBadRequest {
			t.Fatalf("GET assets?%s status = %d, want 400", badQuery, recBad.Code)
		}
	}

	// 5. GET /api/v1/vault/links filters by repo_id, asset_id, and purpose.
	createLink := func(assetID, repoID, solRef, purpose string) {
		t.Helper()
		payload := fmt.Sprintf(`{"asset_id":%q,"repo_id":%q,"solution_ref":%q,"role":"main","locale":"en","purpose":%q}`, assetID, repoID, solRef, purpose)
		req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/vault/links", strings.NewReader(payload))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		srv.ServeHTTP(rec, req)
		if rec.Code != http.StatusCreated {
			t.Fatalf("create link (%s,%s) status = %d, body=%s", repoID, purpose, rec.Code, rec.Body.String())
		}
	}
	createLink(a1.ID, "official", "promptrepo://official/image/hero@1.0.0", "cover")
	createLink(a2.ID, "sandbox", "promptrepo://sandbox/image/hero@1.0.0", "cover")
	createLink(a1.ID, "official", "promptrepo://official/image/hero@1.0.0", "example")

	reqRepo := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/links?repo_id=official&purpose=cover", nil)
	recRepo := httptest.NewRecorder()
	srv.ServeHTTP(recRepo, reqRepo)
	if recRepo.Code != http.StatusOK {
		t.Fatalf("GET links?repo_id=official status = %d", recRepo.Code)
	}
	var linksOfficial apitypes.ListTemplateAssetLinksResponse
	_ = json.Unmarshal(recRepo.Body.Bytes(), &linksOfficial)
	if len(linksOfficial.Items) != 1 || linksOfficial.Items[0].RepoID != "official" || linksOfficial.Items[0].AssetID != a1.ID || linksOfficial.Items[0].Purpose != "cover" {
		t.Fatalf("links?repo_id=official&purpose=cover = %+v, want 1 official cover for %s", linksOfficial.Items, a1.ID)
	}

	reqSandbox := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/links?repo_id=sandbox", nil)
	recSandbox := httptest.NewRecorder()
	srv.ServeHTTP(recSandbox, reqSandbox)
	var linksSandbox apitypes.ListTemplateAssetLinksResponse
	_ = json.Unmarshal(recSandbox.Body.Bytes(), &linksSandbox)
	if len(linksSandbox.Items) != 1 || linksSandbox.Items[0].RepoID != "sandbox" || linksSandbox.Items[0].AssetID != a2.ID {
		t.Fatalf("links?repo_id=sandbox = %+v, want 1 sandbox link for %s", linksSandbox.Items, a2.ID)
	}
}
