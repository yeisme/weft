package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/vault/ingest"
)

func newTestV3Server(t *testing.T, requireToken bool) (*Server, string, string) {
	t.Helper()
	ctx := context.Background()
	dir := t.TempDir()
	hub := events.NewHub(events.DefaultBufferSize)
	vaultSvc, err := ingest.NewService(ctx, ingest.Config{
		VaultDir: filepath.Join(dir, "vault"),
		EventHub: hub,
	})
	if err != nil {
		t.Fatalf("ingest.NewService: %v", err)
	}
	t.Cleanup(func() { _ = vaultSvc.Close() })
	core := kernel.NewCoreService(kernel.CoreServiceConfig{
		Version: "3.0.0-test",
		Vault:   vaultSvc,
		Events:  hub,
	})
	tok := "weft_test_token_0123456789abcdef0123456789abcdef"
	opts := Options{
		DataDir:      dir,
		EventHub:     hub,
		VaultService: vaultSvc,
	}
	if requireToken {
		opts.RequireToken = true
		opts.APIToken = tok
	}
	srv := NewServer(core, opts, RuntimeOptions{
		Mode:      "embedded",
		Version:   "3.0.0-test",
		PublicURL: "http://127.0.0.1:17788",
	})
	return srv, tok, dir
}

func doV3Req(t *testing.T, srv *Server, method, path, tok string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode body: %v", err)
		}
	}
	req := httptest.NewRequest(method, "http://127.0.0.1:17788"+path, &buf)
	req.Host = "127.0.0.1:17788"
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if tok != "" {
		req.Header.Set("Authorization", "Bearer "+tok)
	}
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	return rec
}

func TestV3DiscoveryAndEventsCursor(t *testing.T) {
	srv, tok, _ := newTestV3Server(t, true)

	// 1. GET /api/v1/discovery
	rec := doV3Req(t, srv, http.MethodGet, "/api/v1/discovery", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/discovery status=%d body=%s", rec.Code, rec.Body.String())
	}
	raw := rec.Body.String()
	for _, want := range []string{domain.SchemaLoopbackDiscoveryV1, `"weft-inspiration-vault"`, domain.SchemaHandoffV1, `"mcp_apps_supported":true`} {
		if !strings.Contains(raw, want) {
			t.Fatalf("discovery missing %s:\n%s", want, raw)
		}
	}
	for _, forbidden := range []string{"token_path", tok} {
		if strings.Contains(raw, forbidden) {
			t.Fatalf("discovery leaked %q:\n%s", forbidden, raw)
		}
	}
	if mcpserver.ContainsHostAbsolutePath(raw) {
		t.Fatalf("discovery leaked host path:\n%s", raw)
	}

	// 2. GET /api/v1/events/cursor
	evRec := doV3Req(t, srv, http.MethodGet, "/api/v1/events/cursor?since=0&limit=50", "", nil)
	if evRec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/events/cursor status=%d body=%s", evRec.Code, evRec.Body.String())
	}
	var evResp struct {
		Cursor uint64 `json:"cursor"`
		Events []any  `json:"events"`
	}
	if err := json.Unmarshal(evRec.Body.Bytes(), &evResp); err != nil {
		t.Fatalf("unmarshal events/cursor: %v", err)
	}
}

func TestV3DesignTokensDTCGBrandExtractAndProtoLint(t *testing.T) {
	srv, tok, _ := newTestV3Server(t, true)

	// Unauthenticated POST must be blocked by existing write-protection middleware
	unauth := doV3Req(t, srv, http.MethodPost, "/api/v1/design-systems:import-dtcg", "", map[string]any{"name": "Blocked"})
	if unauth.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for unauth POST, got %d", unauth.Code)
	}

	// 3 & 4 & 5: POST /api/v1/design-systems:import-dtcg -> GET design-md & tokens
	dtcgPayload := map[string]any{
		"color": map[string]any{
			"primary": map[string]any{"$value": "#2563eb", "$type": "color"},
			"bg":      map[string]any{"$value": "#f8fafc", "$type": "color"},
			"ink":     map[string]any{"$value": "#0f172a", "$type": "color"},
		},
	}
	impRec := doV3Req(t, srv, http.MethodPost, "/api/v1/design-systems:import-dtcg", tok, map[string]any{
		"name":        "Ocean DTCG",
		"tokens_json": dtcgPayload,
	})
	if impRec.Code != http.StatusCreated {
		t.Fatalf("import-dtcg status=%d body=%s", impRec.Code, impRec.Body.String())
	}
	var impResp struct {
		DesignSystem struct {
			ID   string `json:"id"`
			Slug string `json:"slug"`
		} `json:"design_system"`
		Snapshot domain.DesignTokenSnapshot `json:"snapshot"`
	}
	if err := json.Unmarshal(impRec.Body.Bytes(), &impResp); err != nil {
		t.Fatalf("unmarshal import-dtcg: %v", err)
	}
	if impResp.DesignSystem.ID == "" || impResp.Snapshot.Schema != domain.SchemaDesignTokenV1 || impResp.Snapshot.SHA256 == "" {
		t.Fatalf("unexpected import-dtcg response: %+v", impResp)
	}

	mdRec := doV3Req(t, srv, http.MethodGet, "/api/v1/design-systems/"+impResp.DesignSystem.ID+"/design-md", "", nil)
	if mdRec.Code != http.StatusOK || !strings.Contains(mdRec.Body.String(), `"design_md"`) || !strings.Contains(mdRec.Body.String(), `"sha256"`) {
		t.Fatalf("GET design-md failed: status=%d body=%s", mdRec.Code, mdRec.Body.String())
	}

	tokRec := doV3Req(t, srv, http.MethodGet, "/api/v1/design-systems/"+impResp.DesignSystem.ID+"/tokens", "", nil)
	if tokRec.Code != http.StatusOK || !strings.Contains(tokRec.Body.String(), domain.SchemaDesignTokenV1) {
		t.Fatalf("GET tokens failed: status=%d body=%s", tokRec.Code, tokRec.Body.String())
	}

	// 6. POST /api/v1/design-systems:extract-brand (HTML + SSRF guard on URL)
	brandRec := doV3Req(t, srv, http.MethodPost, "/api/v1/design-systems:extract-brand", tok, map[string]any{
		"name": "Atelier Brand",
		"html": `<html><head><style>:root{--primary:#1d4ed8;--bg:#ffffff;--text:#0f172a;}body{font-family:Inter,sans-serif;}</style></head><body><h1>Atelier</h1></body></html>`,
	})
	if brandRec.Code != http.StatusCreated || !strings.Contains(brandRec.Body.String(), domain.SchemaDesignTokenV1) {
		t.Fatalf("extract-brand HTML failed: status=%d body=%s", brandRec.Code, brandRec.Body.String())
	}
	ssrfRec := doV3Req(t, srv, http.MethodPost, "/api/v1/design-systems:extract-brand", tok, map[string]any{
		"name": "SSRF Test",
		"url":  "http://127.0.0.1:8080/internal",
	})
	if ssrfRec.Code < 400 {
		t.Fatalf("expected SSRF URL rejection, got status=%d body=%s", ssrfRec.Code, ssrfRec.Body.String())
	}

	// 7. POST /api/v1/prototypes/{id}/screens/{sid}:lint
	ctx := context.Background()
	st := srv.vaultSvc.Store()
	p, err := st.CreatePrototype(ctx, domain.Prototype{
		Title:          "Checkout Stage",
		ArtifactKind:   domain.ArtifactPrototype,
		DeviceType:     domain.DeviceDesktop,
		DesignSystemID: impResp.DesignSystem.ID,
	})
	if err != nil {
		t.Fatalf("CreatePrototype: %v", err)
	}
	sc, err := st.CreatePrototypeScreen(ctx, domain.PrototypeScreen{
		PrototypeID: p.ID,
		Title:       "Main",
		DeviceType:  domain.DeviceDesktop,
		HTML:        `<!doctype html><html><body><main><h1>Checkout</h1><button>Pay</button></main></body></html>`,
	})
	if err != nil {
		t.Fatalf("CreatePrototypeScreen: %v", err)
	}
	lintUnauth := doV3Req(t, srv, http.MethodPost, "/api/v1/prototypes/"+p.ID+"/screens/"+sc.ID+":lint", "", nil)
	if lintUnauth.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for unauth :lint, got %d", lintUnauth.Code)
	}
	lintRec := doV3Req(t, srv, http.MethodPost, "/api/v1/prototypes/"+p.ID+"/screens/"+sc.ID+":lint", tok, nil)
	if lintRec.Code != http.StatusOK {
		t.Fatalf("POST :lint failed: status=%d body=%s", lintRec.Code, lintRec.Body.String())
	}
	var report domain.DesignLintReport
	if err := json.Unmarshal(lintRec.Body.Bytes(), &report); err != nil {
		t.Fatalf("unmarshal lint report: %v", err)
	}
	if report.Schema != domain.SchemaDesignLintV1 || !report.Deterministic {
		t.Fatalf("unexpected lint report: %+v", report)
	}
}

func TestV3PluginsPacksMCPClientsConnectAndMCPApps(t *testing.T) {
	srv, tok, _ := newTestV3Server(t, true)

	// 8 & 9 & 11: Plugins & Packs
	plugRec := doV3Req(t, srv, http.MethodGet, "/api/v1/plugins", "", nil)
	if plugRec.Code != http.StatusOK || mcpserver.ContainsHostAbsolutePath(plugRec.Body.String()) {
		t.Fatalf("GET /api/v1/plugins failed or leaked path: status=%d body=%s", plugRec.Code, plugRec.Body.String())
	}
	reloadRec := doV3Req(t, srv, http.MethodPost, "/api/v1/plugins:reload", tok, nil)
	if reloadRec.Code != http.StatusOK || !strings.Contains(reloadRec.Body.String(), `"reloaded":true`) {
		t.Fatalf("POST /api/v1/plugins:reload failed: status=%d body=%s", reloadRec.Code, reloadRec.Body.String())
	}
	packsRec := doV3Req(t, srv, http.MethodGet, "/api/v1/packs?q=editorial", "", nil)
	if packsRec.Code != http.StatusOK || mcpserver.ContainsHostAbsolutePath(packsRec.Body.String()) {
		t.Fatalf("GET /api/v1/packs failed or leaked path: status=%d body=%s", packsRec.Code, packsRec.Body.String())
	}

	// 12. MCP clients host-check (offline returns HTTP 200 connected:false)
	hcAll := doV3Req(t, srv, http.MethodGet, "/api/v1/mcp-clients:host-check", "", nil)
	if hcAll.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/mcp-clients:host-check status=%d body=%s", hcAll.Code, hcAll.Body.String())
	}
	hcOne := doV3Req(t, srv, http.MethodPost, "/api/v1/mcp-clients/nonexistent:host-check", tok, nil)
	if hcOne.Code != http.StatusOK || !strings.Contains(hcOne.Body.String(), `"connected":false`) {
		t.Fatalf("POST /api/v1/mcp-clients/{id}:host-check expected 200 connected:false, got status=%d body=%s", hcOne.Code, hcOne.Body.String())
	}

	// 13, 14, 15: Connect 14 hosts, preview, check
	hostsRec := doV3Req(t, srv, http.MethodGet, "/api/v1/connect/hosts", "", nil)
	if hostsRec.Code != http.StatusOK || !strings.Contains(hostsRec.Body.String(), `"total":14`) {
		t.Fatalf("GET /api/v1/connect/hosts failed: status=%d body=%s", hostsRec.Code, hostsRec.Body.String())
	}
	prevRec := doV3Req(t, srv, http.MethodPost, "/api/v1/connect/doubao:preview", tok, map[string]any{"http_mode": true, "toolset": "core"})
	if prevRec.Code != http.StatusOK || !strings.Contains(prevRec.Body.String(), `"print_form_fields"`) || mcpserver.ContainsHostAbsolutePath(prevRec.Body.String()) {
		t.Fatalf("POST /api/v1/connect/doubao:preview failed: status=%d body=%s", prevRec.Code, prevRec.Body.String())
	}
	chkRec := doV3Req(t, srv, http.MethodPost, "/api/v1/connect/cursor:check", tok, map[string]any{})
	if chkRec.Code != http.StatusOK || !strings.Contains(chkRec.Body.String(), mcpserver.MCPAppProtocol) || mcpserver.ContainsHostAbsolutePath(chkRec.Body.String()) {
		t.Fatalf("POST /api/v1/connect/cursor:check failed: status=%d body=%s", chkRec.Code, chkRec.Body.String())
	}

	// 16 & 17: MCP Apps list & preview with strict CSP
	appsRec := doV3Req(t, srv, http.MethodGet, "/api/v1/mcp-apps", "", nil)
	if appsRec.Code != http.StatusOK || !strings.Contains(appsRec.Body.String(), `"total":4`) {
		t.Fatalf("GET /api/v1/mcp-apps failed: status=%d body=%s", appsRec.Code, appsRec.Body.String())
	}
	previewRec := doV3Req(t, srv, http.MethodGet, "/api/v1/mcp-apps/preview?uri=ui://weft/prototype-stage/default", "", nil)
	if previewRec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/mcp-apps/preview status=%d body=%s", previewRec.Code, previewRec.Body.String())
	}
	if ct := previewRec.Header().Get("Content-Type"); !strings.Contains(ct, "text/html") {
		t.Fatalf("unexpected Content-Type: %q", ct)
	}
	csp := previewRec.Header().Get("Content-Security-Policy")
	if !strings.Contains(csp, "sandbox allow-scripts") || strings.Contains(strings.ToLower(csp), "allow-same-origin") {
		t.Fatalf("invalid MCP App preview CSP: %q", csp)
	}
	if strings.Contains(strings.ToLower(previewRec.Body.String()), "allow-same-origin") {
		t.Fatal("MCP App preview HTML must not contain allow-same-origin")
	}
}
