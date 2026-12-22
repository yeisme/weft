package mcpserver

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
)

func TestMCP25AnnotationsToolsetProfilesAndTemplates(t *testing.T) {
	full := ListToolSchemasForProfile(false, "full")
	if len(full) != 22 {
		t.Fatalf("full profile len = %d, want 22", len(full))
	}
	for _, sc := range full {
		if sc.Annotations == nil {
			t.Fatalf("tool %s missing MCP ToolAnnotations", sc.Name)
		}
		if sc.Annotations.ReadOnlyHint != sc.ReadOnly {
			t.Fatalf("tool %s ReadOnlyHint mismatch", sc.Name)
		}
	}

	creator := ListToolSchemasForProfile(false, "creator")
	if len(creator) != 14 {
		t.Fatalf("creator profile len = %d, want 14", len(creator))
	}
	foundCompare := false
	for _, sc := range creator {
		if sc.Name == ToolAssetCompare {
			foundCompare = sc.ReadOnly && sc.Annotations.ReadOnlyHint && sc.Annotations.IdempotentHint && !sc.Annotations.DestructiveHint
		}
	}
	if !foundCompare {
		t.Fatal("creator profile must expose read-only asset comparison")
	}

	core := ListToolSchemasForProfile(false, "core")
	if len(core) != 8 {
		t.Fatalf("core profile len = %d, want 8", len(core))
	}
	rawCore, _ := json.Marshal(core)
	// Rough estimate: 1 token ~ 4 chars; core schemas must stay compact (< 10k chars / ~2.5k tokens)
	if len(rawCore) > 10000 {
		t.Fatalf("core profile schema too large: %d bytes", len(rawCore))
	}

	srv, err := NewServer(Config{Toolset: "core"})
	if err != nil {
		t.Fatal(err)
	}
	// Protocol 2026-07-28 negotiation
	initResp, ok := srv.HandleJSONRPC(context.Background(), []byte(`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2026-07-28"}}`))
	if !ok || !strings.Contains(string(initResp), `"2026-07-28"`) {
		t.Fatalf("expected 2026-07-28 protocol negotiation, got %s", string(initResp))
	}
	// Resource templates
	tplResp, ok := srv.HandleJSONRPC(context.Background(), []byte(`{"jsonrpc":"2.0","id":2,"method":"resources/templates/list"}`))
	if !ok || !strings.Contains(string(tplResp), `weft://design-system/{id}`) {
		t.Fatalf("expected resourceTemplates list, got %s", string(tplResp))
	}
}

func TestMCP25AssetGetImageContent(t *testing.T) {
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
		Title: "Vision Card", Stage: domain.StageCurated, Rights: domain.RightsInternal, Sensitivity: domain.SensitivityNormal,
	}, domain.BlobMeta{SHA256: sha, Size: int64(len(pngBytes)), MIME: "image/png", MediaKind: "image", CreatedAt: time.Now().UTC()})
	if err != nil {
		t.Fatal(err)
	}
	idx := index.New()
	_ = idx.Hydrate(ctx, st)

	srv, err := NewServer(Config{Store: st, Index: idx, DataDir: dir})
	if err != nil {
		t.Fatal(err)
	}
	args, _ := json.Marshal(map[string]any{"asset_id": a.ID, "include_image": true})
	res := srv.CallTool(ctx, ToolAssetGet, args)
	if res.IsError || len(res.Content) != 2 || res.Content[1].Type != "image" || res.Content[1].MimeType != "image/png" || res.Content[1].Data == "" {
		t.Fatalf("expected text + image content, got %+v", res)
	}
}

func TestInstallClientConfigJSONAndTOML(t *testing.T) {
	dir := t.TempDir()

	// 1. JSON merge preserves existing servers and creates backup
	jsonPath := filepath.Join(dir, "mcp.json")
	if err := os.WriteFile(jsonPath, []byte(`{"mcpServers":{"other":{"command":"npx","args":["other"]}}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	bak, err := InstallClientConfig("cursor", jsonPath, "http://127.0.0.1:17788/api/v1/mcp", false, true, "core")
	if err != nil {
		t.Fatalf("InstallClientConfig json: %v", err)
	}
	if bak == "" {
		t.Fatal("expected backup file path for existing config")
	}
	updated, _ := os.ReadFile(jsonPath)
	if !strings.Contains(string(updated), `"other"`) || !strings.Contains(string(updated), `"--toolset"`) {
		t.Fatalf("unexpected merged JSON config:\n%s", string(updated))
	}

	// 2. TOML idempotent upsert for Codex
	tomlPath := filepath.Join(dir, "config.toml")
	if err := os.WriteFile(tomlPath, []byte("[mcp_servers.other]\ncommand = \"other\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := InstallClientConfig("codex", tomlPath, "http://127.0.0.1:17788/api/v1/mcp", false, true, "core"); err != nil {
		t.Fatalf("InstallClientConfig toml: %v", err)
	}
	// Run twice to ensure idempotent replacement (no duplicate header)
	if _, err := InstallClientConfig("codex", tomlPath, "http://127.0.0.1:17788/api/v1/mcp", false, false, "full"); err != nil {
		t.Fatalf("InstallClientConfig toml second run: %v", err)
	}
	tomlOut, _ := os.ReadFile(tomlPath)
	if strings.Count(string(tomlOut), "[mcp_servers.weft]") != 1 || !strings.Contains(string(tomlOut), "[mcp_servers.other]") {
		t.Fatalf("unexpected merged TOML config:\n%s", string(tomlOut))
	}
}
