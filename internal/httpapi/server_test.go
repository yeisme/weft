package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/capture"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/skills"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

func newTestServer(t *testing.T) (*httpapi.Server, *ingest.Service) {
	t.Helper()
	return newTestServerWithClient(t, nil)
}
func newTestServerWithClient(t *testing.T, client *http.Client) (*httpapi.Server, *ingest.Service) {
	t.Helper()
	ctx := context.Background()
	dir := t.TempDir()
	hub := events.NewHub(64)
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{VaultDir: filepath.Join(dir, "vault"), EventHub: hub, Workers: 1})
	if err != nil {
		t.Fatalf("ingest.NewService: %v", err)
	}
	t.Cleanup(func() { _ = vaultSvc.Close() })
	core := kernel.NewCoreService(kernel.CoreServiceConfig{Version: "0.8.0", Vault: vaultSvc, Events: hub})
	mediaSrv, err := httpapi.NewMediaServer(vaultSvc, httpapi.MediaServerOptions{AllowedOrigin: "http://127.0.0.1:5178"})
	if err != nil {
		t.Fatalf("NewMediaServer: %v", err)
	}
	srv := httpapi.NewServer(core, httpapi.Options{
		DataDir: dir, AgentHTTPClient: client,
		APIToken:     "test-token",
		VaultService: vaultSvc,
		MediaServer:  mediaSrv,
	})
	return srv, vaultSvc
}

func doJSONReq(t *testing.T, srv http.Handler, method, path, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var r io.Reader
	if body != nil {
		raw, _ := json.Marshal(body)
		r = bytes.NewReader(raw)
	}
	req := httptest.NewRequest(method, "http://127.0.0.1"+path, r)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set(httpapi.TokenHeaderName, token)
	}
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	return rec
}

func TestSecurityGuardsAuthAndSandboxCSP(t *testing.T) {
	srv, _ := newTestServer(t)

	// 1. DNS rebinding Host block
	req := httptest.NewRequest(http.MethodGet, "http://evil.com/api/v1/health", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for evil Host, got %d", rec.Code)
	}

	// 2. Unauthenticated write blocked (403)
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/capture/thought", "", map[string]any{"content": "hello"})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 without token, got %d", rec.Code)
	}

	// 3. Read-only POST /api/v1/changes:preview is auth-exempt!
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/changes:preview", "", map[string]any{"query": "stage:spark"})
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for auth-exempt changes:preview, got %d: %s", rec.Code, rec.Body.String())
	}

	// 4. HTML interactive asset serves the exact sandbox CSP and HTTP 206 ranges.
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/capture/snippet", "test-token", map[string]any{
		"title": "Demo Card", "content": "<!doctype html><html><body>Hello Weft Sandbox</body></html>", "mime": "text/html",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("capture html snippet -> %d: %s", rec.Code, rec.Body.String())
	}
	var capResp apitypes.CaptureSnippetResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &capResp)

	cReq := httptest.NewRequest(http.MethodGet, "http://127.0.0.1/api/v1/vault/assets/"+capResp.Asset.ID+"/content", nil)
	cReq.Header.Set("Range", "bytes=0-15")
	cRec := httptest.NewRecorder()
	srv.ServeHTTP(cRec, cReq)
	if cRec.Code != http.StatusPartialContent {
		t.Fatalf("expected 206 Partial Content, got %d", cRec.Code)
	}
	csp := cRec.Header().Get("Content-Security-Policy")
	if csp != "sandbox allow-scripts; default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'" {
		t.Fatalf("invalid sandbox CSP: %q", csp)
	}
	if cRec.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("missing nosniff header")
	}
}

func TestStudioV2AcceptNegotiatesSuccessAndErrorEnvelopes(t *testing.T) {
	srv, _ := newTestServer(t)

	request := httptest.NewRequest(http.MethodGet, "http://127.0.0.1/api/v1/health", nil)
	request.Header.Set("Accept", apitypes.StudioV2Accept)
	request.Header.Set("X-Request-ID", "<spoofed>")
	success := httptest.NewRecorder()
	srv.ServeHTTP(success, request)
	if success.Code != http.StatusOK {
		t.Fatalf("health -> %d: %s", success.Code, success.Body.String())
	}
	var successEnvelope struct {
		Data apitypes.HealthResponse     `json:"data"`
		Meta apitypes.StudioResponseMeta `json:"meta"`
	}
	if err := json.Unmarshal(success.Body.Bytes(), &successEnvelope); err != nil {
		t.Fatalf("decode success envelope: %v", err)
	}
	if !successEnvelope.Data.OK || successEnvelope.Meta.API != apitypes.APIVersion || successEnvelope.Meta.RequestID == "" || successEnvelope.Meta.RequestID == "<spoofed>" {
		t.Fatalf("unexpected success envelope: %+v", successEnvelope)
	}
	if !strings.Contains(success.Header().Get("Vary"), "Accept") {
		t.Fatalf("expected Vary: Accept, got %q", success.Header().Get("Vary"))
	}
	if got := success.Header().Get("Content-Type"); got != apitypes.StudioV2Accept {
		t.Fatalf("expected Studio v2 content type, got %q", got)
	}

	errorRequest := httptest.NewRequest(http.MethodGet, "http://127.0.0.1/api/v1/vault/assets/missing", nil)
	errorRequest.Header.Set("Accept", apitypes.StudioV2Accept)
	errorResponse := httptest.NewRecorder()
	srv.ServeHTTP(errorResponse, errorRequest)
	if errorResponse.Code != http.StatusNotFound {
		t.Fatalf("missing asset -> %d: %s", errorResponse.Code, errorResponse.Body.String())
	}
	var errorEnvelope apitypes.StudioErrorEnvelope
	if err := json.Unmarshal(errorResponse.Body.Bytes(), &errorEnvelope); err != nil {
		t.Fatalf("decode error envelope: %v", err)
	}
	if errorEnvelope.Error.Code != string(domain.ErrNotFound) || errorEnvelope.Meta.RequestID == "" {
		t.Fatalf("unexpected error envelope: %+v", errorEnvelope)
	}
	if got := errorResponse.Header().Get("Content-Type"); got != apitypes.StudioV2Accept {
		t.Fatalf("expected Studio v2 error content type, got %q", got)
	}

	// Hot-query responses are serialized before they reach the shared JSON
	// writer, so they must preserve the negotiated envelope at the cache edge.
	insightsRequest := httptest.NewRequest(http.MethodGet, "http://127.0.0.1/api/v1/insights", nil)
	insightsRequest.Header.Set("Accept", apitypes.StudioV2Accept)
	insightsResponse := httptest.NewRecorder()
	srv.ServeHTTP(insightsResponse, insightsRequest)
	if insightsResponse.Code != http.StatusOK || insightsResponse.Header().Get("Content-Type") != apitypes.StudioV2Accept {
		t.Fatalf("insights v2 response -> %d content-type=%q", insightsResponse.Code, insightsResponse.Header().Get("Content-Type"))
	}
	var insightsEnvelope struct {
		Data json.RawMessage             `json:"data"`
		Meta apitypes.StudioResponseMeta `json:"meta"`
	}
	if err := json.Unmarshal(insightsResponse.Body.Bytes(), &insightsEnvelope); err != nil || len(insightsEnvelope.Data) == 0 || insightsEnvelope.Meta.API != apitypes.APIVersion {
		t.Fatalf("unexpected cached insights envelope: %s", insightsResponse.Body.String())
	}
	insightsNotModifiedRequest := httptest.NewRequest(http.MethodGet, "http://127.0.0.1/api/v1/insights", nil)
	insightsNotModifiedRequest.Header.Set("Accept", apitypes.StudioV2Accept)
	insightsNotModifiedRequest.Header.Set("If-None-Match", insightsResponse.Header().Get("ETag"))
	insightsNotModifiedResponse := httptest.NewRecorder()
	srv.ServeHTTP(insightsNotModifiedResponse, insightsNotModifiedRequest)
	if insightsNotModifiedResponse.Code != http.StatusNotModified {
		t.Fatalf("cached v2 response should honor its representation ETag, got %d", insightsNotModifiedResponse.Code)
	}

	legacyRequest := httptest.NewRequest(http.MethodGet, "http://127.0.0.1/api/v1/health", nil)
	legacyRequest.Header.Set("Accept", apitypes.StudioV2Accept+";q=0")
	legacyResponse := httptest.NewRecorder()
	srv.ServeHTTP(legacyResponse, legacyRequest)
	if legacyResponse.Header().Get("Content-Type") != "application/json; charset=utf-8" {
		t.Fatalf("q=0 v2 media type must not negotiate, got %q", legacyResponse.Header().Get("Content-Type"))
	}
}

func TestEndToEndCreatorWorkbenchAndMCPHTTP(t *testing.T) {
	srv, _ := newTestServer(t)

	// 1. Capture Thought (with secret/path redaction) + Snippet + SSRF blocked URL
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/capture/url", "test-token", map[string]any{"url": "http://127.0.0.1:9999/admin"})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected SSRF 403, got %d", rec.Code)
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/capture/thought", "test-token", map[string]any{
		"title": "Design Token Spark", "content": "Use crisp 1px hairlines #minimal #灵感 sk-1234567890abcdef /Users/bob/secret.txt",
		"source_type": "ai_chat", "auto_tag": true, "auto_summarize": true,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("capture thought -> %d: %s", rec.Code, rec.Body.String())
	}
	var thResp apitypes.CaptureThoughtResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &thResp)
	if strings.Contains(rec.Body.String(), "sk-1234567890") || strings.Contains(rec.Body.String(), "/Users/bob") {
		t.Fatalf("secret or path leaked in capture response: %s", rec.Body.String())
	}
	assetID := thResp.Asset.ID

	// 2. SOOTY query search + auto-tag action (:action dispatch)
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/assets?q=%23%E7%81%B5%E6%84%9F", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("search -> %d: %s", rec.Code, rec.Body.String())
	}
	var listResp apitypes.ListAssetsResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &listResp)
	if listResp.Total != 1 || len(listResp.ParsedTokens) == 0 {
		t.Fatalf("unexpected search result: %+v", listResp)
	}

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/assets/"+assetID+":auto-tag", "test-token", map[string]any{"apply": true})
	if rec.Code != http.StatusOK {
		t.Fatalf("auto-tag -> %d: %s", rec.Code, rec.Body.String())
	}

	// 3. Batch mutate -> Undo via Change Log
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/changes:apply", "test-token", map[string]any{
		"asset_ids": []string{assetID}, "add_tags": []string{"featured"}, "stage": "curated",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("changes:apply -> %d: %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/changes:undo", "test-token", map[string]any{})
	if rec.Code != http.StatusOK {
		t.Fatalf("changes:undo -> %d: %s", rec.Code, rec.Body.String())
	}

	// 4. Create Build Project -> Promote -> Export .weftpack -> Import dry-run
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/projects", "test-token", map[string]any{
		"title": "Paper Tokens Pack", "stage": "building", "asset_ids": []string{assetID},
		"markdown_doc": "# Tokens\nweft://asset/" + assetID, "license_tier": "paid", "price_cents": 2900,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create project -> %d: %s", rec.Code, rec.Body.String())
	}
	var proj apitypes.CreatorProjectDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &proj)

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/projects/"+proj.ID+":promote", "test-token", map[string]any{"stage": "monetized", "cascade_assets": true})
	if rec.Code != http.StatusOK {
		t.Fatalf("promote project -> %d: %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/projects/"+proj.ID+":export-pack", "test-token", map[string]any{"include_private": true})
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Type") != "application/zip" {
		t.Fatalf("export-pack -> %d ct=%s", rec.Code, rec.Header().Get("Content-Type"))
	}
	// Import the exported pack in dry_run mode via multipart
	var mpBuf bytes.Buffer
	mw := multipart.NewWriter(&mpBuf)
	part, _ := mw.CreateFormFile("file", "pack.weftpack")
	_, _ = part.Write(rec.Body.Bytes())
	_ = mw.Close()
	impReq := httptest.NewRequest(http.MethodPost, "http://127.0.0.1/api/v1/packs:import?dry_run=true", &mpBuf)
	impReq.Header.Set("Content-Type", mw.FormDataContentType())
	impReq.Header.Set(httpapi.TokenHeaderName, "test-token")
	impRec := httptest.NewRecorder()
	srv.ServeHTTP(impRec, impReq)
	if impRec.Code != http.StatusOK {
		t.Fatalf("packs:import -> %d: %s", impRec.Code, impRec.Body.String())
	}

	// 5. Creator Skills (:run & :apply-proposal) + O(1) Insights & Facets
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/skills/distill-sparks:run", "test-token", map[string]any{"asset_ids": []string{assetID}})
	if rec.Code != http.StatusOK {
		t.Fatalf("skill run -> %d: %s", rec.Code, rec.Body.String())
	}
	var runResp apitypes.SkillRunDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &runResp)
	if len(runResp.Proposals) > 0 {
		rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/agent/runs/"+runResp.ID+":apply-proposal", "test-token", map[string]any{"proposal_id": runResp.Proposals[0].ID})
		if rec.Code != http.StatusOK {
			t.Fatalf("apply-proposal -> %d: %s", rec.Code, rec.Body.String())
		}
	}

	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/insights", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("insights -> %d", rec.Code)
	}
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/facets", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("facets -> %d", rec.Code)
	}

	// 6. Streamable HTTP MCP: read-only exempt, mutating requires token (403), status reports 10 tools
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/mcp/status", "", nil)
	var mcpStatus apitypes.MCPStatusResponse
	_ = json.Unmarshal(rec.Body.Bytes(), &mcpStatus)
	if rec.Code != http.StatusOK || mcpStatus.ToolCount != 22 || mcpStatus.PromptsCount != 5 {
		t.Fatalf("mcp/status mismatch: %d %+v", rec.Code, mcpStatus)
	}
	roMCP := doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp", "", map[string]any{"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": map[string]any{"name": "weft_insights", "arguments": map[string]any{}}})
	if roMCP.Code != http.StatusOK {
		t.Fatalf("read-only MCP should be auth-exempt, got %d: %s", roMCP.Code, roMCP.Body.String())
	}
	wrMCP := doJSONReq(t, srv, http.MethodPost, "/api/v1/mcp", "", map[string]any{"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": map[string]any{"name": "weft_capture", "arguments": map[string]any{"mode": "thought", "content": "x"}}})
	if wrMCP.Code != http.StatusForbidden {
		t.Fatalf("mutating MCP without auth must return 403, got %d", wrMCP.Code)
	}
}

func TestStarterSeedAndShowcaseHTML(t *testing.T) {
	srv, svc := newTestServer(t)

	// 1. starter:seed requires authentication
	if rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed", "", nil); rec.Code != http.StatusForbidden {
		t.Fatalf("unauthenticated starter:seed -> %d, want 403", rec.Code)
	}

	// 2. First call seeds curated workspace; second call is strictly idempotent
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("starter:seed -> %d: %s", rec.Code, rec.Body.String())
	}
	var seed1 struct {
		Seeded       bool `json:"seeded"`
		AssetCount   int  `json:"asset_count"`
		ProjectCount int  `json:"project_count"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &seed1)
	if !seed1.Seeded || seed1.AssetCount < 9 || seed1.ProjectCount < 2 {
		t.Fatalf("unexpected first seed response: %+v", seed1)
	}
	rec2 := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/starter:seed", "test-token", nil)
	var seed2 struct {
		Seeded       bool `json:"seeded"`
		AssetCount   int  `json:"asset_count"`
		ProjectCount int  `json:"project_count"`
	}
	_ = json.Unmarshal(rec2.Body.Bytes(), &seed2)
	if rec2.Code != http.StatusOK || seed2.Seeded || seed2.AssetCount != seed1.AssetCount || seed2.ProjectCount != seed1.ProjectCount {
		t.Fatalf("starter:seed must be idempotent: first=%+v second=%+v", seed1, seed2)
	}
	sfRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/collections?kind=smart", "", nil)
	var sfList apitypes.ListCollectionsResponse
	_ = json.Unmarshal(sfRec.Body.Bytes(), &sfList)
	if len(sfList.Items) != 6 {
		t.Fatalf("expected 6 distinct smart folders (4 migration + 2 complementary), got %d", len(sfList.Items))
	}

	// 3. Verify showcase.html renders storefront with the exact sandbox CSP and HTML escaping
	projRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/projects?stage=monetized", "", nil)
	var projList apitypes.ListProjectsResponse
	_ = json.Unmarshal(projRec.Body.Bytes(), &projList)
	if len(projList.Items) == 0 {
		t.Fatalf("expected seeded monetized pack")
	}
	packID := projList.Items[0].ID
	path := "/api/v1/projects/" + packID
	checkout := "https://gumroad.com/l/weft-kit"
	for _, bad := range []string{"javascript:alert(1)", "http://example.com", "data:text/html,bad", "https://:443"} {
		rec := doJSONReq(t, srv, http.MethodPatch, path, "test-token", map[string]string{"showcase_url": bad})
		if rec.Code != 400 || !strings.Contains(rec.Body.String(), "INVALID_ARGUMENT") {
			t.Fatalf("accepted %s: %d %s", bad, rec.Code, rec.Body)
		}
	}
	for _, cur := range []string{"CNY", "eur", "usd", "unknown"} {
		rec := doJSONReq(t, srv, http.MethodPatch, path, "test-token", map[string]string{"showcase_url": " " + checkout + " ", "currency": cur})
		var p apitypes.CreatorProjectDTO
		want := strings.ToUpper(cur)
		if cur == "unknown" {
			want = "USD"
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &p); err != nil || rec.Code != 200 || p.Currency != want || p.ShowcaseURL != checkout {
			t.Fatalf("patch %s: %d %s", cur, rec.Code, rec.Body)
		}
	}
	private, _, err := svc.IngestAsset(t.Context(), kernel.IngestAssetInput{Reader: strings.NewReader("hidden"), FilenameHint: "private.md", Title: "Secret editorial draft", Rights: domain.RightsUserPrivate})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.Store().LinkProjectAsset(t.Context(), packID, private.ID, domain.RoleInspiration, 20); err != nil {
		t.Fatal(err)
	}
	p, err := svc.Store().GetProject(t.Context(), packID)
	if err != nil {
		t.Fatal(err)
	}
	rec = doJSONReq(t, srv, http.MethodPatch, path, "test-token", map[string]string{"markdown_doc": p.MarkdownDoc + "\n- weft://asset/" + private.ID + "\n\n<script>sample</script>"})
	if rec.Code != 200 {
		t.Fatal(rec.Body.String())
	}
	audit := func(path string) apitypes.PackAuditResponse {
		t.Helper()
		rec := doJSONReq(t, srv, http.MethodGet, path+"/pack-audit", "", nil)
		var a apitypes.PackAuditResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &a); err != nil || rec.Code != 200 || a.Warnings == nil || a.Items == nil {
			t.Fatalf("audit: %d %s", rec.Code, rec.Body)
		}
		return a
	}
	a := audit(path)
	var size int64
	for _, link := range p.Assets {
		if link.AssetID != private.ID {
			size += link.Asset.Blob.Size
		}
	}
	if a.ProjectID != packID || a.EligibleCount != 6 || a.SkippedPrivateCount != 1 || a.TotalBytes != size || !a.HasCover || !a.HasSummary || !a.HasCheckoutURL || !a.ReadyToShip || len(a.Items) != 7 || len(a.Warnings) != 1 || !a.Items[6].Excluded || a.Items[6].Reason != "user-private" {
		t.Fatalf("audit: %+v", a)
	}
	for _, dl := range []string{"1", "true"} {
		sc := doJSONReq(t, srv, http.MethodGet, path+"/showcase.html?download="+dl, "", nil)
		const csp = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:"
		if sc.Code != 200 || sc.Header().Get("Content-Security-Policy") != csp || sc.Header().Get("Content-Disposition") != `attachment; filename="editorial-design-kit-pack-storefront.html"` || sc.Header().Get("X-Content-Type-Options") != "nosniff" || sc.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("storefront: %d %v", sc.Code, sc.Header())
		}
		body := sc.Body.String()
		for _, want := range []string{"<h1>Editorial Design Kit Pack</h1>", `class="banner" src="data:image/`, `class="thumb" src="data:image/`, `class="swatch"`, `href="` + checkout + `" target="_blank" rel="noopener noreferrer"`, "<li>Poster grid: Swiss Editorial Paper Grid</li>", "&lt;script&gt;sample", "<dt>Personal</dt>", "<dt>Commercial</dt><dd>$49</dd>", "<dt>Team</dt>", ".weftpack"} {
			if !strings.Contains(body, want) {
				t.Errorf("missing %q", want)
			}
		}
		for _, bad := range []string{private.ID, private.Title, "weft://asset/", "<script>", "/Users/", "ZgotmplZ"} {
			if strings.Contains(body, bad) {
				t.Errorf("storefront contains %q", bad)
			}
		}
	}
	rec = doJSONReq(t, srv, http.MethodPatch, path, "test-token", map[string]string{"showcase_url": ""})
	if rec.Code != 200 || audit(path).HasCheckoutURL {
		t.Fatal("failed to clear checkout")
	}

	// 4. Verify XSS payload in project title is HTML-escaped in showcase.html
	xssProj := doJSONReq(t, srv, http.MethodPost, "/api/v1/projects", "test-token", map[string]any{
		"title": "<script>alert(1)</script>Pack", "summary": "safe", "stage": "monetized", "price_cents": 1900,
	})
	var xp apitypes.CreatorProjectDTO
	_ = json.Unmarshal(xssProj.Body.Bytes(), &xp)
	xRec := doJSONReq(t, srv, http.MethodGet, "/api/v1/projects/"+xp.ID+"/showcase.html", "", nil)
	empty := audit("/api/v1/projects/" + xp.ID)
	if empty.ReadyToShip || len(empty.Items) != 0 || len(empty.Warnings) != 0 {
		t.Fatalf("empty project: %+v", empty)
	}
	if xRec.Code != http.StatusOK || !strings.Contains(xRec.Body.String(), "&lt;script&gt;") || strings.Contains(xRec.Body.String(), "<script>alert(1)</script>") || strings.Contains(xRec.Body.String(), `class="buy"`) {
		t.Fatalf("showcase.html failed to escape script tag: code=%d", xRec.Code)
	}
}

func TestStorefrontImageLimitsAndRestrictedCover(t *testing.T) {
	for _, tc := range []struct {
		name             string
		size, thumbnails int
	}{{"thumbnail count", 80, 8}, {"total bytes", 150 << 10, 3}, {"image size", 161 << 10, 0}} {
		t.Run(tc.name, func(t *testing.T) {
			srv, svc := newTestServer(t)
			var ids []string
			for i := range 10 {
				svg := fmt.Sprintf(`<svg xmlns="http://www.w3.org/2000/svg"><title>%d</title><!--%s--></svg>`, i, strings.Repeat(" ", tc.size))
				a, _, err := svc.IngestAsset(t.Context(), kernel.IngestAssetInput{Reader: strings.NewReader(svg), FilenameHint: "art.svg", Title: "Illustration", Rights: domain.RightsLicensed})
				if err != nil {
					t.Fatal(err)
				}
				ids = append(ids, a.ID)
			}
			cover, _, err := svc.IngestAsset(t.Context(), kernel.IngestAssetInput{Reader: strings.NewReader(`<svg xmlns="http://www.w3.org/2000/svg"/>`), FilenameHint: "cover.svg", Title: "Restricted cover", Rights: domain.RightsLicensed, Sensitivity: domain.SensitivityRestricted})
			if err != nil {
				t.Fatal(err)
			}
			p, err := svc.Store().CreateProject(t.Context(), domain.CreatorProject{Title: "Artwork", CoverAssetID: cover.ID, ShowcaseURL: "http://example.com"}, ids)
			if err != nil {
				t.Fatal(err)
			}
			path := "/api/v1/projects/" + p.ID
			rec := doJSONReq(t, srv, http.MethodGet, path+"/showcase.html", "", nil)
			body := rec.Body.String()
			if rec.Code != 200 || strings.Contains(body, `class="banner"`) || strings.Contains(body, cover.Title) || strings.Contains(body, `class="buy"`) || rec.Header().Get("Content-Disposition") != "" {
				t.Fatal("restricted cover, legacy checkout, or download header present")
			}
			matches := regexp.MustCompile(`src="(data:image/[^"]+)"`).FindAllStringSubmatch(body, -1)
			total := 0
			for _, m := range matches {
				total += len(m[1])
			}
			if len(matches) != tc.thumbnails || total > 768<<10 {
				t.Fatalf("thumbnails=%d, embedded bytes=%d", len(matches), total)
			}
			rec = doJSONReq(t, srv, http.MethodGet, path+"/pack-audit", "", nil)
			var a apitypes.PackAuditResponse
			if err := json.Unmarshal(rec.Body.Bytes(), &a); err != nil || rec.Code != 200 || a.ReadyToShip || a.HasCover || a.HasCheckoutURL || a.EligibleCount != 10 || a.SkippedPrivateCount != 1 || len(a.Items) != 11 || a.Items[10].Reason != "restricted" {
				t.Fatalf("audit: %s", rec.Body)
			}
		})
	}
}

func TestMCPCaptureLocalPathAndAutoTag(t *testing.T) {
	srv, svc := newTestServer(t)
	allowedDir := t.TempDir()
	// Minimal valid 1x1 PNG bytes.
	tinyPNG := []byte{
		0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
		0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
		0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00,
		0x0c, 0x49, 0x44, 0x41, 0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
		0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb0, 0x00, 0x00, 0x00,
		0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
	}
	sampleFile := filepath.Join(allowedDir, "swiss-grid.png")
	if err := os.WriteFile(sampleFile, tinyPNG, 0o600); err != nil {
		t.Fatal(err)
	}
	outsideFile := filepath.Join(t.TempDir(), "secret.png")
	if err := os.WriteFile(outsideFile, tinyPNG, 0o600); err != nil {
		t.Fatal(err)
	}

	capSvc := capture.NewService(svc)
	skillEng := skills.NewEngine(svc.Store(), srv.Index(), nil, nil)
	mcpSrv, err := httpapi.NewMCPServerForServices(svc, srv.Index(), capSvc, skillEng, true, []string{allowedDir}, nil)
	if err != nil {
		t.Fatal(err)
	}

	// 1. Thought capture honors auto_tag:true JSON field
	thoughtReq := `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"weft_capture","arguments":{"mode":"thought","title":"Swiss UI Notes","content":"Design system typography and color contrast checklist #editorial","auto_tag":true}}}`
	respRaw, ok := mcpSrv.HandleJSONRPC(t.Context(), []byte(thoughtReq))
	if !ok {
		t.Fatal("expected JSON-RPC response for thought capture")
	}
	var rpc struct {
		Result struct {
			IsError bool `json:"isError"`
			Content []struct {
				Text string `json:"text"`
			} `json:"content"`
		} `json:"result"`
	}
	if err := json.Unmarshal(respRaw, &rpc); err != nil || rpc.Result.IsError || len(rpc.Result.Content) == 0 {
		t.Fatalf("thought capture failed: %s", respRaw)
	}
	var thoughtOut struct {
		AutoTags []string `json:"auto_tags"`
	}
	if err := json.Unmarshal([]byte(rpc.Result.Content[0].Text), &thoughtOut); err != nil || len(thoughtOut.AutoTags) == 0 {
		t.Fatalf("expected auto_tags with auto_tag:true, got %s", rpc.Result.Content[0].Text)
	}

	// 2. File capture honors local_path inside allowlisted directory
	fileArgs, _ := json.Marshal(map[string]any{"mode": "file", "local_path": sampleFile, "title": "Allowed Local Note"})
	fileReq := fmt.Sprintf(`{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"weft_capture","arguments":%s}}`, fileArgs)
	respRaw, ok = mcpSrv.HandleJSONRPC(t.Context(), []byte(fileReq))
	if !ok {
		t.Fatal("expected JSON-RPC response for file capture")
	}
	rpc = struct {
		Result struct {
			IsError bool `json:"isError"`
			Content []struct {
				Text string `json:"text"`
			} `json:"content"`
		} `json:"result"`
	}{}
	if err := json.Unmarshal(respRaw, &rpc); err != nil || rpc.Result.IsError || !strings.Contains(rpc.Result.Content[0].Text, "Allowed Local Note") {
		t.Fatalf("allowlisted local_path capture failed: %s", respRaw)
	}

	// 3. File capture outside allowlisted directory is denied
	denyArgs, _ := json.Marshal(map[string]any{"mode": "file", "local_path": outsideFile})
	denyReq := fmt.Sprintf(`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"weft_capture","arguments":%s}}`, denyArgs)
	respRaw, _ = mcpSrv.HandleJSONRPC(t.Context(), []byte(denyReq))
	if !strings.Contains(string(respRaw), `"isError":true`) {
		t.Fatalf("expected error for non-allowlisted local_path, got %s", respRaw)
	}
}
