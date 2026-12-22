package mcpserver

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
)

func TestInitializeDeclaresMCPAppUIExtension(t *testing.T) {
	srv, err := NewServer(Config{Version: "3.0.0-test"})
	if err != nil {
		t.Fatal(err)
	}
	raw, ok := srv.HandleJSONRPC(context.Background(), []byte(`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2026-07-28"}}`))
	if !ok {
		t.Fatal("expected initialize response")
	}
	var resp struct {
		Result struct {
			ProtocolVersion string `json:"protocolVersion"`
			Capabilities    struct {
				Resources  map[string]any `json:"resources"`
				Extensions map[string]struct {
					Version string `json:"version"`
				} `json:"extensions"`
			} `json:"capabilities"`
		} `json:"result"`
	}
	if err := json.Unmarshal(raw, &resp); err != nil {
		t.Fatalf("unmarshal initialize: %v\nraw: %s", err, string(raw))
	}
	if resp.Result.Capabilities.Resources == nil {
		t.Fatal("expected capabilities.resources to be declared")
	}
	ext, exists := resp.Result.Capabilities.Extensions[MCPAppExtensionKey]
	if !exists || ext.Version != MCPAppExtensionVersion {
		t.Fatalf("expected capabilities.extensions[%q].version=%q, got %+v", MCPAppExtensionKey, MCPAppExtensionVersion, resp.Result.Capabilities.Extensions)
	}

	// Backward compatibility with legacy 2024-11-05 client
	legacyRaw, ok := srv.HandleJSONRPC(context.Background(), []byte(`{"jsonrpc":"2.0","id":2,"method":"initialize","params":{"protocolVersion":"2024-11-05"}}`))
	if !ok || !strings.Contains(string(legacyRaw), `"2024-11-05"`) || !strings.Contains(string(legacyRaw), MCPAppExtensionKey) {
		t.Fatalf("legacy client initialize failed: %s", string(legacyRaw))
	}
}

func TestMCPAppsListTemplatesAndSecurityInvariants(t *testing.T) {
	srv, err := NewServer(Config{})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()

	// 1. Check ListMCPApps()
	apps := ListMCPApps()
	if len(apps) != 4 {
		t.Fatalf("ListMCPApps len = %d, want 4", len(apps))
	}

	// 2. Check resources/templates/list exposes all 4 ui:// templates with strict MIME and _meta.ui
	tplRaw, ok := srv.HandleJSONRPC(ctx, []byte(`{"jsonrpc":"2.0","id":10,"method":"resources/templates/list"}`))
	if !ok {
		t.Fatal("expected resources/templates/list response")
	}
	tplText := string(tplRaw)
	for _, want := range []string{
		"ui://weft/prototype-stage/{id}",
		"ui://weft/library-picker",
		"ui://weft/asset-compare/{id}",
		"ui://weft/playbook-spec/{id}",
		MCPAppMIMEType,
	} {
		if !strings.Contains(tplText, want) {
			t.Fatalf("resources/templates/list missing %q:\n%s", want, tplText)
		}
	}
	if strings.Contains(strings.ToLower(tplText), "allow-same-origin") {
		t.Fatalf("resources/templates/list must never contain allow-same-origin:\n%s", tplText)
	}

	// 3. Check resources/list exposes all 4 readable ui:// resources with _meta.ui
	listRaw, ok := srv.HandleJSONRPC(ctx, []byte(`{"jsonrpc":"2.0","id":11,"method":"resources/list"}`))
	if !ok {
		t.Fatal("expected resources/list response")
	}
	listText := string(listRaw)
	for _, app := range apps {
		if !strings.Contains(listText, app.URI) {
			t.Fatalf("resources/list missing %q", app.URI)
		}
	}
	if strings.Contains(strings.ToLower(listText), "allow-same-origin") {
		t.Fatalf("resources/list must never contain allow-same-origin")
	}

	// 4. Read each of the 4 MCP Apps via resources/read and RenderMCPAppHTML
	externalURLRe := regexp.MustCompile(`(?i)https?://`)
	uris := []string{
		"ui://weft/prototype-stage/prt_demo",
		"ui://weft/library-picker",
		"ui://weft/asset-compare/ast_1,ast_2",
		"ui://weft/playbook-spec/ds_demo",
	}
	for _, uri := range uris {
		req, _ := json.Marshal(map[string]any{
			"jsonrpc": "2.0",
			"id":      uri,
			"method":  "resources/read",
			"params":  map[string]any{"uri": uri},
		})
		respRaw, ok := srv.HandleJSONRPC(ctx, req)
		if !ok {
			t.Fatalf("resources/read %s returned no response", uri)
		}
		var parsed struct {
			Error  any `json:"error"`
			Result struct {
				Contents []struct {
					URI      string `json:"uri"`
					MimeType string `json:"mimeType"`
					Text     string `json:"text"`
					Meta     struct {
						UI MCPAppUIMeta `json:"ui"`
					} `json:"_meta"`
				} `json:"contents"`
			} `json:"result"`
		}
		if err := json.Unmarshal(respRaw, &parsed); err != nil {
			t.Fatalf("unmarshal resources/read %s: %v", uri, err)
		}
		if parsed.Error != nil || len(parsed.Result.Contents) != 1 {
			t.Fatalf("resources/read %s failed: %s", uri, string(respRaw))
		}
		c := parsed.Result.Contents[0]
		if c.MimeType != MCPAppMIMEType {
			t.Fatalf("%s mimeType = %q, want %q", uri, c.MimeType, MCPAppMIMEType)
		}
		if c.Meta.UI.Sandbox != MCPAppSandbox || strings.Contains(strings.ToLower(c.Meta.UI.Sandbox), "allow-same-origin") {
			t.Fatalf("%s invalid sandbox: %q", uri, c.Meta.UI.Sandbox)
		}
		if len(c.Meta.UI.AllowedMethods) != 4 {
			t.Fatalf("%s allowedMethods len = %d, want 4", uri, len(c.Meta.UI.AllowedMethods))
		}
		htmlDoc := c.Text
		if !strings.Contains(htmlDoc, "window.parent.postMessage") {
			t.Fatalf("%s missing postMessage bridge", uri)
		}
		if !strings.Contains(htmlDoc, "CAP_NONCE") || !strings.Contains(htmlDoc, "capability_nonce") {
			t.Fatalf("%s missing capability nonce", uri)
		}
		if !strings.Contains(htmlDoc, `"ui/report-ready"`) || !strings.Contains(htmlDoc, `"ui/update-model-context"`) || !strings.Contains(htmlDoc, `"ui/message"`) || !strings.Contains(htmlDoc, `"ui/request-action"`) {
			t.Fatalf("%s missing JSON-RPC bridge method allowlist", uri)
		}
		if strings.Contains(strings.ToLower(htmlDoc), "allow-same-origin") {
			t.Fatalf("%s HTML must not contain allow-same-origin", uri)
		}
		if externalURLRe.MatchString(htmlDoc) {
			t.Fatalf("%s HTML must have zero external CDN/URLs", uri)
		}
		if ContainsHostAbsolutePath(htmlDoc) {
			t.Fatalf("%s HTML leaked host absolute path", uri)
		}
		if strings.Contains(strings.ToLower(htmlDoc), "bearer ") {
			t.Fatalf("%s HTML must not contain Bearer token", uri)
		}

		// Standalone RenderMCPAppHTML helper also works
		standaloneHTML, err := RenderMCPAppHTML(ctx, uri)
		if err != nil || !strings.Contains(standaloneHTML, "<!doctype html>") {
			t.Fatalf("RenderMCPAppHTML(%s) failed: %v", uri, err)
		}
	}

	// Verify prototype-stage specific interactive elements
	protoHTML, err := RenderMCPAppHTML(ctx, "ui://weft/prototype-stage/prt_1")
	if err != nil {
		t.Fatal(err)
	}
	for _, token := range []string{`data-state="default"`, `data-state="loading"`, `data-state="empty"`, `data-state="error"`, `yeisme.approval.v1`, `ui/request-action`, `ui/update-model-context`} {
		if !strings.Contains(protoHTML, token) {
			t.Fatalf("prototype-stage HTML missing %q", token)
		}
	}

	// Verify method allowlist helper
	for _, m := range MCPAppAllowedMethods() {
		if !IsAllowedMCPAppMethod(m) {
			t.Fatalf("expected %q to be allowed", m)
		}
	}
	for _, bad := range []string{"tools/call", "ui/eval", "system/exec", ""} {
		if IsAllowedMCPAppMethod(bad) {
			t.Fatalf("expected %q to be disallowed", bad)
		}
	}
}

func TestMCPAppFallbackAndSanitization(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	st, err := store.Open(ctx, filepath.Join(dir, "weft.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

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
	sum := sha256.Sum256(pngBytes)
	sha := hex.EncodeToString(sum[:])
	objPath := filepath.Join(dir, "objects", "sha256", sha[:2], sha[2:4], sha)
	if err := os.MkdirAll(filepath.Dir(objPath), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(objPath, pngBytes, 0o600); err != nil {
		t.Fatal(err)
	}

	a, err := st.CreateAsset(ctx, domain.Asset{
		Title:       "Editorial Hero /Users/alice/private/shot.png",
		Stage:       domain.StageCurated,
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
		Tags:        []domain.AssetTag{{NS: "layout", Value: "editorial"}},
	}, domain.BlobMeta{
		SHA256: sha, Size: int64(len(pngBytes)), MIME: "image/png", MediaKind: "image",
		Width: 1, Height: 1, Palette: []string{"#2563eb"}, CreatedAt: time.Now().UTC(),
	})
	if err != nil {
		t.Fatal(err)
	}
	idx := index.New()
	if err := idx.Hydrate(ctx, st); err != nil {
		t.Fatal(err)
	}

	srv, err := NewServer(Config{Store: st, Index: idx, DataDir: dir})
	if err != nil {
		t.Fatal(err)
	}

	// Library picker fallback includes bounded thumbnail and strips host path
	fb, err := srv.BuildMCPAppFallback(ctx, MCPAppURILibraryPicker)
	if err != nil {
		t.Fatalf("BuildMCPAppFallback: %v", err)
	}
	if fb.Schema != MCPAppProtocol || fb.AppID != "library-picker" {
		t.Fatalf("unexpected fallback header: %+v", fb)
	}
	if len(fb.Thumbnails) != 1 || fb.Thumbnails[0].AssetID != a.ID || fb.Thumbnails[0].DataBase64 == "" {
		t.Fatalf("expected 1 bounded thumbnail with base64 data, got %+v", fb.Thumbnails)
	}
	rawFB, _ := json.Marshal(fb)
	if ContainsHostAbsolutePath(string(rawFB)) {
		t.Fatalf("fallback leaked host path: %s", string(rawFB))
	}

	// Standalone fallback works for all 4 apps and rejects invalid URI
	for _, uri := range []string{
		"ui://weft/prototype-stage/default",
		"ui://weft/library-picker",
		"ui://weft/asset-compare/default",
		"ui://weft/playbook-spec/default",
	} {
		if _, err := BuildMCPAppFallback(ctx, uri); err != nil {
			t.Fatalf("BuildMCPAppFallback(%s): %v", uri, err)
		}
	}
	if _, err := BuildMCPAppFallback(ctx, "ui://weft/prototype-stage/../../etc/passwd"); err == nil {
		t.Fatal("expected invalid traversal MCP App URI to fail")
	}
}
