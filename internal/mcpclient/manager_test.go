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
