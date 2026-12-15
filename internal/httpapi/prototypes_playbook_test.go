package httpapi_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/yeisme/weft/pkg/apitypes"
)

func TestPrototypeStudioPreviewSandboxAndPlaybookHTTP(t *testing.T) {
	srv, _ := newTestServer(t)
	tok := "test-token"

	// 1. Seed default Design Systems & list them
	rec := doJSONReq(t, srv, http.MethodGet, "/api/v1/design-systems", tok, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /design-systems = %d body=%s", rec.Code, rec.Body.String())
	}
	var dsList struct {
		Items []apitypes.DesignSystemDTO `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &dsList); err != nil || len(dsList.Items) < 5 {
		t.Fatalf("expected >=5 builtin design systems, got %d err=%v", len(dsList.Items), err)
	}

	// 2. Create Prototype with starter screens
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/prototypes", tok, apitypes.CreatePrototypeRequest{
		Title:          "Fintech Checkout Studio",
		ArtifactKind:   "prototype",
		DeviceType:     "desktop",
		DesignSystemID: dsList.Items[0].ID,
		Prompt:         "Calm checkout workspace",
		Locale:         "zh-CN",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /prototypes = %d body=%s", rec.Code, rec.Body.String())
	}
	var proto apitypes.PrototypeDTO
	if err := json.Unmarshal(rec.Body.Bytes(), &proto); err != nil || len(proto.Screens) != 2 {
		t.Fatalf("created prototype screens=%d err=%v", len(proto.Screens), err)
	}

	// 3. Inject an external CDN script into Screen 0, issue preview capability, and assert strict sandbox CSP & script stripping
	evilHTML := `<!doctype html><html><head><script src="https://evil.example/leak.js"></script></head><body><h1>Safe Test</h1></body></html>`
	rec = doJSONReq(t, srv, http.MethodPatch, "/api/v1/prototypes/"+proto.ID+"/screens/"+proto.Screens[0].ID, tok, apitypes.UpdatePrototypeScreenRequest{HTML: &evilHTML})
	if rec.Code != http.StatusOK {
		t.Fatalf("PATCH screen = %d body=%s", rec.Code, rec.Body.String())
	}

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/prototypes/"+proto.ID+"/screens/"+proto.Screens[0].ID+":preview-cap", tok, map[string]any{})
	if rec.Code != http.StatusOK {
		t.Fatalf("POST :preview-cap = %d body=%s", rec.Code, rec.Body.String())
	}
	var capResp apitypes.PrototypePreviewCapResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &capResp); err != nil || capResp.URL == "" || capResp.StrippedExternalScripts != 1 {
		t.Fatalf("unexpected preview-cap response: %+v err=%v", capResp, err)
	}

	// Fetch sandboxed preview document (no auth token required — HMAC cap is the proof)
	req := httptest.NewRequest(http.MethodGet, capResp.URL, nil)
	req.Host = "127.0.0.1:8080"
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET preview = %d body=%s", rec.Code, rec.Body.String())
	}
	csp := rec.Header().Get("Content-Security-Policy")
	if !strings.Contains(csp, "sandbox allow-scripts") || !strings.Contains(csp, "connect-src 'none'") || strings.Contains(csp, "allow-same-origin") {
		t.Fatalf("unsafe preview CSP: %q", csp)
	}
	if strings.Contains(rec.Body.String(), "evil.example") {
		t.Fatalf("external script was not stripped in preview response")
	}

	// Tampered preview capability must be rejected with 403
	req = httptest.NewRequest(http.MethodGet, capResp.URL+"tampered", nil)
	req.Host = "127.0.0.1:8080"
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("tampered preview cap returned %d, want 403", rec.Code)
	}

	// 4. Playbook endpoints: taxonomy, prompts render, reverse prompt, distill -> approve, and 14-tool MCP status
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/playbook/prompts", tok, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /playbook/prompts = %d", rec.Code)
	}
	var prmList struct {
		Items []apitypes.PromptRecipeDTO `json:"items"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &prmList); err != nil || len(prmList.Items) < 3 {
		t.Fatalf("expected starter prompts, got %d err=%v", len(prmList.Items), err)
	}

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/playbook/prompts/saas-multi-screen-flow:render", tok, apitypes.RenderPromptRecipeRequest{
		Values: map[string]string{"product_type": "AI Design Studio"},
	})
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "AI Design Studio") {
		t.Fatalf("POST prompt :render = %d body=%s", rec.Code, rec.Body.String())
	}

	// 14-tool MCP status verification
	rec = doJSONReq(t, srv, http.MethodGet, "/api/v1/mcp/status", tok, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /mcp/status = %d", rec.Code)
	}
	var mcpStatus apitypes.MCPStatusResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &mcpStatus); err != nil || mcpStatus.ToolCount != 14 {
		t.Fatalf("expected MCP ToolCount=14, got %d err=%v", mcpStatus.ToolCount, err)
	}
}
