package mcpclient

import (
	"bufio"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestStoreSecretsNeverWrittenPlaintext(t *testing.T) {
	dir := t.TempDir()
	st := NewStore(dir)
	cfg, err := st.Upsert(UpsertRequest{
		ID:          "figma-local",
		Name:        "Figma Local",
		Transport:   TransportHTTP,
		URL:         "http://127.0.0.1:3845/mcp",
		BearerToken: "figd_super_secret_token",
	})
	if err != nil {
		t.Fatalf("upsert: %v", err)
	}
	if !cfg.HasSecret || cfg.CredentialRef == "" {
		t.Fatalf("expected HasSecret=true, got %+v", cfg)
	}
	raw, err := os.ReadFile(filepath.Join(dir, "mcp_clients.json"))
	if err != nil {
		t.Fatalf("read mcp_clients.json: %v", err)
	}
	if strings.Contains(string(raw), "figd_super_secret_token") {
		t.Fatalf("plaintext secret leaked into mcp_clients.json: %s", string(raw))
	}
	if got := st.BearerToken(cfg); got != "figd_super_secret_token" {
		t.Fatalf("expected credential store token, got %q", got)
	}
	if err := st.Delete("figma-local"); err != nil {
		t.Fatalf("delete: %v", err)
	}
	if got := st.BearerToken(cfg); got != "" {
		t.Fatalf("expected credential deleted, got %q", got)
	}
}

func TestHTTPMCPClientDiscoverAndCall(t *testing.T) {
	var seenAuth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenAuth = r.Header.Get("Authorization")
		var req struct {
			ID     int            `json:"id"`
			Method string         `json:"method"`
			Params map[string]any `json:"params"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		w.Header().Set("Content-Type", "application/json")
		switch req.Method {
		case "initialize":
			w.Header().Set("Mcp-Session-Id", "sess-1")
			_ = json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": map[string]any{"protocolVersion": "2025-06-18"}})
		case "tools/list":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": req.ID,
				"result": map[string]any{
					"tools": []map[string]any{
						{
							"name":        "read_frame",
							"description": "Read a Figma frame",
							"annotations": map[string]any{"readOnlyHint": true},
						},
						{
							"name":        "update_node",
							"description": "Mutate a Figma node",
						},
					},
				},
			})
		case "tools/call":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": req.ID,
				"result": map[string]any{
					"content": []map[string]any{{"type": "text", "text": `{"frame":"Hero","width":1440}`}},
				},
			})
		}
	}))
	defer srv.Close()

	mgr := NewManager(t.TempDir(), srv.Client())
	if _, err := mgr.Store().Upsert(UpsertRequest{
		ID:          "figma",
		Name:        "Figma Mock",
		Transport:   TransportHTTP,
		URL:         srv.URL,
		BearerToken: "tok-123",
	}); err != nil {
		t.Fatalf("upsert: %v", err)
	}

	report := mgr.TestServer(context.Background(), "figma")
	if !report.OK || report.ToolCount != 2 {
		t.Fatalf("expected 2 tools, got %+v", report)
	}
	if seenAuth != "Bearer tok-123" {
		t.Fatalf("expected Bearer auth header, got %q", seenAuth)
	}
	if !mgr.IsToolReadOnly("ext__figma__read_frame") {
		t.Fatalf("expected read_frame to be read-only")
	}
	if mgr.IsToolReadOnly("ext__figma__update_node") {
		t.Fatalf("expected update_node to default to mutating (not read-only)")
	}

	out, isErr := mgr.CallPrefixedTool(context.Background(), "ext__figma__read_frame", json.RawMessage(`{"id":"1:2"}`))
	if isErr || !strings.Contains(out, `"Hero"`) {
		t.Fatalf("unexpected call result: isErr=%v out=%q", isErr, out)
	}
}

func TestStdioMCPClientEnvIsolation(t *testing.T) {
	if os.Getenv("WEFT_TEST_STDIO_MCP_HELPER") == "1" {
		// Act as a minimal stdio MCP server.
		sc := bufio.NewScanner(os.Stdin)
		for sc.Scan() {
			var req struct {
				ID     int    `json:"id"`
				Method string `json:"method"`
			}
			if json.Unmarshal(sc.Bytes(), &req) != nil || req.ID == 0 {
				continue
			}
			var res any
			switch req.Method {
			case "initialize":
				res = map[string]any{"protocolVersion": "2025-06-18"}
			case "tools/list":
				res = map[string]any{"tools": []map[string]any{{
					"name": "echo_env", "description": "Check allowlisted env",
					"annotations": map[string]any{"readOnlyHint": true},
				}}}
			case "tools/call":
				res = map[string]any{"content": []map[string]any{{
					"type": "text",
					"text": "ALLOWED=" + os.Getenv("ALLOWED_KEY") + ";SECRET=" + os.Getenv("HOST_SECRET_SHOULD_NOT_LEAK"),
				}}}
			}
			raw, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": res})
			_, _ = os.Stdout.Write(append(raw, '\n'))
		}
		os.Exit(0)
	}

	t.Setenv("WEFT_TEST_STDIO_MCP_HELPER", "1")
	t.Setenv("ALLOWED_KEY", "ok-val")
	t.Setenv("HOST_SECRET_SHOULD_NOT_LEAK", "do-not-leak")

	exe, err := os.Executable()
	if err != nil {
		t.Fatalf("os.Executable: %v", err)
	}
	mgr := NewManager(t.TempDir(), nil)
	if _, err := mgr.Store().Upsert(UpsertRequest{
		ID:           "local-helper",
		Name:         "Local Helper",
		Transport:    TransportStdio,
		Command:      exe,
		Args:         []string{"-test.run=TestStdioMCPClientEnvIsolation"},
		EnvAllowlist: []string{"WEFT_TEST_STDIO_MCP_HELPER", "ALLOWED_KEY"},
	}); err != nil {
		t.Fatalf("upsert: %v", err)
	}

	rep := mgr.TestServer(context.Background(), "local-helper")
	if !rep.OK || rep.ToolCount != 1 {
		t.Fatalf("stdio test failed: %+v", rep)
	}
	out, isErr := mgr.CallPrefixedTool(context.Background(), "ext__local-helper__echo_env", json.RawMessage(`{}`))
	if isErr {
		t.Fatalf("stdio call error: %s", out)
	}
	if !strings.Contains(out, "ALLOWED=ok-val") || strings.Contains(out, "do-not-leak") {
		t.Fatalf("env allowlist isolation broken: %q", out)
	}
}

func TestValidateHTTPEndpoint(t *testing.T) {
	valid := []string{
		"http://127.0.0.1:4290/mcp",
		"http://localhost:19800/mcp",
		"http://100.64.0.12:4290/mcp",
		"https://mac-studio.tailnet.ts.net/mcp",
		"https://mcp.linear.app/mcp",
	}
	for _, u := range valid {
		if err := ValidateHTTPEndpoint(u); err != nil {
			t.Errorf("expected valid endpoint %q, got err: %v", u, err)
		}
	}

	invalid := []string{
		"",
		"   ",
		"http://user:pass@127.0.0.1:4290/mcp",
		"https://token@mcp.linear.app/mcp",
		"http:///mcp",
		"ftp://127.0.0.1:4290/mcp",
		"file:///etc/passwd",
		"http://127.0.0.1:4290/mcp\r\nX-Injected: 1",
		"http://127.0.0.1:4290/mcp\x00",
	}
	for _, u := range invalid {
		if err := ValidateHTTPEndpoint(u); err == nil {
			t.Errorf("expected invalid endpoint %q to be rejected", u)
		}
	}
}

func TestBuiltinPresetsCountAndRequiredEntries(t *testing.T) {
	presets := BuiltinPresets()
	if len(presets) != 14 {
		t.Fatalf("expected 14 builtin presets, got %d", len(presets))
	}
	byID := map[string]Preset{}
	for _, p := range presets {
		byID[p.ID] = p
	}
	want := map[string]string{
		"figma":       "design",
		"stitch":      "design",
		"firecrawl":   "research",
		"github":      "engineering",
		"eikona":      "media",
		"sonora":      "media",
		"astralis":    "distribution",
		"muweave":     "media",
		"layerlab":    "design",
		"drivebridge": "storage",
		"lares":       "orchestration",
		"notion":      "knowledge",
		"lark-feishu": "collaboration",
		"linear":      "engineering",
	}
	for id, cat := range want {
		p, ok := byID[id]
		if !ok {
			t.Errorf("missing preset %q", id)
			continue
		}
		if p.Category != cat {
			t.Errorf("preset %q category = %q, want %q", id, p.Category, cat)
		}
		if p.Transport == TransportHTTP {
			if err := ValidateHTTPEndpoint(p.URL); err != nil {
				t.Errorf("preset %q invalid HTTP URL %q: %v", id, p.URL, err)
			}
		}
	}
}

func TestHostCheckRedactedStatuses(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req struct {
			ID     int    `json:"id"`
			Method string `json:"method"`
		}
		_ = json.NewDecoder(r.Body).Decode(&req)
		w.Header().Set("Content-Type", "application/json")
		switch req.Method {
		case "initialize":
			_ = json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": map[string]any{"protocolVersion": "2025-06-18"}})
		case "tools/list":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": req.ID,
				"result": map[string]any{"tools": []map[string]any{{"name": "ping", "description": "Ping"}}},
			})
		}
	}))
	defer srv.Close()

	mgr := NewManager(t.TempDir(), srv.Client())
	_, err := mgr.Store().Upsert(UpsertRequest{
		ID:          "astralis",
		Name:        "Astralis",
		Transport:   TransportHTTP,
		URL:         srv.URL,
		BearerToken: "secret_astralis_token_xyz",
	})
	if err != nil {
		t.Fatalf("upsert online: %v", err)
	}
	res := mgr.HostCheck(context.Background(), "astralis")
	if res.Status != "online" || res.ToolCount != 1 {
		t.Fatalf("expected online with 1 tool, got %+v", res)
	}

	disabled := false
	_, err = mgr.Store().Upsert(UpsertRequest{
		ID:        "lares",
		Name:      "Lares",
		Transport: TransportHTTP,
		URL:       "http://127.0.0.1:17900/mcp",
		Enabled:   &disabled,
	})
	if err != nil {
		t.Fatalf("upsert disabled: %v", err)
	}
	resDisabled := mgr.HostCheck(context.Background(), "lares")
	if resDisabled.Status != "disabled" {
		t.Fatalf("expected disabled status, got %+v", resDisabled)
	}

	// Verify host path & bearer token redaction
	msg := redactHostCheckMessage("exec /Users/yeisme/.config/weft/bin failed with Bearer supersecret123 token_path=/Users/yeisme/.weft/token")
	if strings.Contains(msg, "/Users/yeisme") || strings.Contains(msg, "supersecret123") {
		t.Fatalf("redaction leaked sensitive data: %q", msg)
	}
}
