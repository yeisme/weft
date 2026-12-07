package mcpserver

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/evidence"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
)

// All 54 verified template-registry operations (template_registry_<op>) from
// yeisme-agent-templates promptprotocol/promptmcp (Board #5).
var templateRegistry54Tools = []string{
	"template_registry_analysis_configure",
	"template_registry_author_capabilities",
	"template_registry_author_export",
	"template_registry_author_read",
	"template_registry_author_validate",
	"template_registry_author_write",
	"template_registry_bundle_import",
	"template_registry_bundle_verify",
	"template_registry_capabilities",
	"template_registry_categories",
	"template_registry_compile",
	"template_registry_consumers",
	"template_registry_doctor",
	"template_registry_export",
	"template_registry_guide",
	"template_registry_inspect",
	"template_registry_list",
	"template_registry_parser_install",
	"template_registry_recipe_bind",
	"template_registry_recipe_conformance",
	"template_registry_recipe_init",
	"template_registry_recipe_preset",
	"template_registry_recipe_show",
	"template_registry_recipe_validate",
	"template_registry_recipe_step",
	"template_registry_report",
	"template_registry_repository_add",
	"template_registry_repository_disable",
	"template_registry_repository_doctor",
	"template_registry_repository_enable",
	"template_registry_repository_list",
	"template_registry_repository_remove",
	"template_registry_repository_set",
	"template_registry_repository_show",
	"template_registry_repository_sync",
	"template_registry_search",
	"template_registry_session_confirm",
	"template_registry_session_create",
	"template_registry_session_history",
	"template_registry_session_list",
	"template_registry_session_next",
	"template_registry_session_read",
	"template_registry_session_resume",
	"template_registry_session_show",
	"template_registry_session_update",
	"template_registry_skill_adopt",
	"template_registry_skill_install",
	"template_registry_skill_recover",
	"template_registry_skill_status",
	"template_registry_skill_update",
	"template_registry_source_analyze",
	"template_registry_source_import",
	"template_registry_source_remove",
	"template_registry_stats",
}

func makeTestPNG(t *testing.T, w, h int, c color.NRGBA) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.SetNRGBA(x, y, c)
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	return buf.Bytes()
}

func newTestVaultAndEvidence(t *testing.T, resolver evidence.DigestResolver) (*ingest.Service, *evidence.Store) {
	t.Helper()
	ctx := context.Background()
	svc, err := ingest.NewService(ctx, ingest.Config{
		VaultDir: filepath.Join(t.TempDir(), "vault"),
		Workers:  1,
	})
	if err != nil {
		t.Fatalf("NewService: %v", err)
	}
	t.Cleanup(func() { _ = svc.Close() })

	evStore, err := evidence.NewStore(svc.Store(), evidence.Options{DigestResolver: resolver})
	if err != nil {
		t.Fatalf("evidence.NewStore: %v", err)
	}
	return svc, evStore
}

func digestHex(seed string) string {
	sum := sha256.Sum256([]byte(seed))
	return "sha256:" + hex.EncodeToString(sum[:])
}

func TestToolListExactlyWhitelist(t *testing.T) {
	goldenBytes, err := os.ReadFile(filepath.Join("testdata", "tools.golden"))
	if err != nil {
		t.Fatalf("read tools.golden: %v", err)
	}
	var golden []string
	for _, line := range strings.Split(strings.TrimSpace(string(goldenBytes)), "\n") {
		line = strings.TrimSpace(line)
		if line != "" {
			golden = append(golden, line)
		}
	}
	if len(golden) != 14 {
		t.Fatalf("expected 14 entries in tools.golden, got %d: %v", len(golden), golden)
	}

	// Verify ListToolSchemas(false) and ListToolSchemas(true) both match tools.golden exactly.
	for _, allowWrite := range []bool{false, true} {
		schemas := ListToolSchemas(allowWrite)
		names := make([]string, len(schemas))
		for i, sc := range schemas {
			names[i] = sc.Name
		}
		if !reflect.DeepEqual(names, golden) {
			t.Fatalf("ListToolSchemas(%v) = %v, want exact golden %v", allowWrite, names, golden)
		}
	}

	// Verify live stdio JSON-RPC initialize + notifications/initialized + tools/list + ping!
	srv, err := NewServer(Config{Version: "0.3.0-test", AllowWrite: false})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}
	input := strings.Join([]string{
		`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test","version":"0.1"}}}`,
		`{"jsonrpc":"2.0","method":"notifications/initialized"}`,
		`{"jsonrpc":"2.0","id":2,"method":"ping","params":{}}`,
		`{"jsonrpc":"2.0","id":3,"method":"tools/list","params":{}}`,
	}, "\n") + "\n"

	var out bytes.Buffer
	if err := srv.ServeStdio(context.Background(), strings.NewReader(input), &out); err != nil {
		t.Fatalf("ServeStdio: %v", err)
	}

	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if len(lines) != 3 {
		t.Fatalf("expected 3 JSON-RPC responses (no response for notification), got %d:\n%s", len(lines), out.String())
	}

	var listResp struct {
		ID     int `json:"id"`
		Result struct {
			Tools []ToolDescriptor `json:"tools"`
		} `json:"result"`
	}
	if err := json.Unmarshal([]byte(lines[2]), &listResp); err != nil {
		t.Fatalf("unmarshal tools/list response: %v", err)
	}
	gotNames := make([]string, len(listResp.Result.Tools))
	for i, tool := range listResp.Result.Tools {
		gotNames[i] = tool.Name
	}
	if !reflect.DeepEqual(gotNames, golden) {
		t.Fatalf("stdio tools/list = %v, want exact golden %v", gotNames, golden)
	}

	// Calling an unknown or non-whitelisted tool (e.g. delete or template_registry_compile) MUST fail!
	respBytes, responded := srv.HandleJSONRPC(context.Background(), []byte(`{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"weft_asset_delete","arguments":{"asset_id":"ast_1"}}}`))
	if !responded || !strings.Contains(string(respBytes), `"error"`) {
		t.Fatalf("expected JSON-RPC error for disallowed tool weft_asset_delete, got: %s", string(respBytes))
	}
}

func TestNoOverlapWithRegistryTools(t *testing.T) {
	if len(templateRegistry54Tools) != 54 {
		t.Fatalf("expected 54 verified template-registry tools, got %d", len(templateRegistry54Tools))
	}
	regSet := make(map[string]struct{}, len(templateRegistry54Tools))
	for _, name := range templateRegistry54Tools {
		regSet[name] = struct{}{}
	}
	if len(regSet) != 54 {
		t.Fatalf("duplicate entry in templateRegistry54Tools (unique=%d)", len(regSet))
	}

	for _, allowWrite := range []bool{false, true} {
		for _, tool := range ListToolSchemas(allowWrite) {
			if _, overlap := regSet[tool.Name]; overlap {
				t.Errorf("weft MCP tool %q overlaps with template-registry MCP tool", tool.Name)
			}
			if strings.HasPrefix(tool.Name, "template_registry_") {
				t.Errorf("weft MCP tool %q must not use template_registry_ prefix", tool.Name)
			}
			for _, forbidden := range []string{"delete", "remove", "prompt", "provider", "exec", "sql"} {
				if strings.Contains(tool.Name, forbidden) {
					t.Errorf("weft MCP tool %q contains forbidden verb/domain %q", tool.Name, forbidden)
				}
			}
		}
	}
}

func TestWriteToolsRequireFlag(t *testing.T) {
	ctx := context.Background()
	vaultSvc, evStore := newTestVaultAndEvidence(t, nil)
	audit := &MemoryAuditLogger{}

	srv, err := NewServer(Config{
		Vault:      vaultSvc,
		Evidence:   evStore,
		AllowWrite: false,
		Audit:      audit,
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}

	// 1. weft_asset_ingest MUST fail with WRITE_DISABLED.
	b64 := base64.StdEncoding.EncodeToString(makeTestPNG(t, 16, 16, color.NRGBA{R: 120, G: 80, B: 200, A: 255}))
	ingRes := srv.CallTool(ctx, ToolAssetIngest, json.RawMessage(`{"data_base64":"`+b64+`","title":"blocked"}`))
	if !ingRes.IsError || !strings.Contains(ingRes.Content[0].Text, ErrCodeWriteDisabled) {
		t.Fatalf("expected WRITE_DISABLED on weft_asset_ingest without AllowWrite, got: %+v", ingRes)
	}

	// 2. weft_evidence_record MUST fail with WRITE_DISABLED.
	evArgs := `{"output_asset_id":"ast_123","solution_ref":"promptrepo://official/image/demo@1.0.0-beta.1","role":"main","locale":"en","template_digest":"` + digestHex("tpl") + `"}`
	evRes := srv.CallTool(ctx, ToolEvidenceRecord, json.RawMessage(evArgs))
	if !evRes.IsError || !strings.Contains(evRes.Content[0].Text, ErrCodeWriteDisabled) {
		t.Fatalf("expected WRITE_DISABLED on weft_evidence_record without AllowWrite, got: %+v", evRes)
	}

	// Verify ZERO assets written and 2 denied audit entries recorded.
	page, err := vaultSvc.ListAssets(ctx, kernel.ListAssetsQuery{IncludeRestricted: true, IncludeUserPrivate: true})
	if err != nil {
		t.Fatalf("ListAssets: %v", err)
	}
	if page.Total != 0 {
		t.Fatalf("expected 0 assets when AllowWrite=false, got %d", page.Total)
	}
	entries := audit.Entries()
	if len(entries) != 2 || entries[0].Action != "denied" || entries[1].Action != "denied" {
		t.Fatalf("expected 2 denied audit entries, got %+v", entries)
	}
}

func TestIngestPathAllowlist(t *testing.T) {
	ctx := context.Background()
	tmp := t.TempDir()
	allowedDir := filepath.Join(tmp, "allowed")
	outsideDir := filepath.Join(tmp, "outside")
	if err := os.MkdirAll(filepath.Join(allowedDir, ".ssh"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(outsideDir, 0o755); err != nil {
		t.Fatal(err)
	}

	pngBytes := makeTestPNG(t, 32, 32, color.NRGBA{R: 250, G: 120, B: 40, A: 255})
	validFile := filepath.Join(allowedDir, "valid_shot.png")
	outsideFile := filepath.Join(outsideDir, "outside.png")
	envFile := filepath.Join(allowedDir, ".env")
	pemFile := filepath.Join(allowedDir, "client.pem")
	sshKeyFile := filepath.Join(allowedDir, ".ssh", "id_rsa")
	sshFakePNG := filepath.Join(allowedDir, ".ssh", "id_rsa.png")
	escapeLink := filepath.Join(allowedDir, "escape.png")

	for _, f := range []struct {
		path string
		data []byte
	}{
		{validFile, pngBytes},
		{outsideFile, pngBytes},
		{envFile, []byte("SECRET=1")},
		{pemFile, []byte("-----BEGIN PRIVATE KEY-----")},
		{sshKeyFile, []byte("ssh-private-key")},
		{sshFakePNG, pngBytes},
	} {
		if err := os.WriteFile(f.path, f.data, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(outsideFile, escapeLink); err != nil {
		t.Fatal(err)
	}

	vaultSvc, evStore := newTestVaultAndEvidence(t, nil)
	audit := &MemoryAuditLogger{}
	srv, err := NewServer(Config{
		Vault:             vaultSvc,
		Evidence:          evStore,
		AllowWrite:        true,
		AllowedIngestDirs: []string{allowedDir},
		Audit:             audit,
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}

	// All disallowed paths MUST be blocked and MUST NOT leak host paths in errors!
	blockedPaths := []struct {
		label string
		path  string
	}{
		{"outside allowlist", outsideFile},
		{"symlink escape", escapeLink},
		{"dot env", envFile},
		{"ssh id_rsa", sshKeyFile},
		{"ssh dir png", sshFakePNG},
		{"pem file", pemFile},
	}
	for _, tc := range blockedPaths {
		rawArgs, _ := json.Marshal(map[string]any{"local_path": tc.path})
		res := srv.CallTool(ctx, ToolAssetIngest, rawArgs)
		if !res.IsError {
			t.Errorf("%s: expected ingest rejection, got success: %s", tc.label, res.Content[0].Text)
		}
		if ContainsHostAbsolutePath(res.Content[0].Text) {
			t.Errorf("%s: error response leaked host path: %s", tc.label, res.Content[0].Text)
		}
	}

	// >20 MiB base64 payload MUST be rejected with PAYLOAD_TOO_LARGE!
	oversized := make([]byte, MaxBase64IngestBytes+64)
	oversizedArgs, _ := json.Marshal(map[string]any{
		"data_base64": base64.StdEncoding.EncodeToString(oversized),
	})
	overRes := srv.CallTool(ctx, ToolAssetIngest, oversizedArgs)
	if !overRes.IsError || !strings.Contains(overRes.Content[0].Text, string(domain.ErrPayloadTooLarge)) {
		t.Fatalf("expected PAYLOAD_TOO_LARGE for >20MB base64, got: %s", overRes.Content[0].Text)
	}

	// Valid file inside allowlisted dir succeeds!
	okPathArgs, _ := json.Marshal(map[string]any{
		"local_path": validFile,
		"kind":       "slot",
		"slot":       "head_core",
		"rights":     "internal",
	})
	okPathRes := srv.CallTool(ctx, ToolAssetIngest, okPathArgs)
	if okPathRes.IsError {
		t.Fatalf("expected valid allowlisted file ingest to succeed, got: %s", okPathRes.Content[0].Text)
	}
	if ContainsHostAbsolutePath(okPathRes.Content[0].Text) {
		t.Fatalf("valid file ingest leaked host path: %s", okPathRes.Content[0].Text)
	}

	// Valid <=20 MiB base64 PNG succeeds!
	okB64Args, _ := json.Marshal(map[string]any{
		"data_base64": base64.StdEncoding.EncodeToString(makeTestPNG(t, 24, 24, color.NRGBA{R: 30, G: 180, B: 220, A: 255})),
		"title":       "Base64 Asset",
		"rights":      "internal",
	})
	okB64Res := srv.CallTool(ctx, ToolAssetIngest, okB64Args)
	if okB64Res.IsError {
		t.Fatalf("expected valid base64 ingest to succeed, got: %s", okB64Res.Content[0].Text)
	}

	// Audit log entries MUST contain ZERO host paths!
	for _, entry := range audit.Entries() {
		raw, _ := json.Marshal(entry)
		if ContainsHostAbsolutePath(string(raw)) {
			t.Errorf("audit log leaked host path: %s", string(raw))
		}
	}
}

func TestNoPathsInResults(t *testing.T) {
	ctx := context.Background()
	tmp := t.TempDir()
	allowedDir := filepath.Join(tmp, "ingest_root")
	if err := os.MkdirAll(allowedDir, 0o755); err != nil {
		t.Fatal(err)
	}

	// Create a large 512x512 RGBA PNG so we also verify <=256px thumbnail bounding in weft_asset_get!
	bigPNG := makeTestPNG(t, 512, 512, color.NRGBA{R: 180, G: 90, B: 140, A: 200})
	samplePath := filepath.Join(allowedDir, "hero.png")
	if err := os.WriteFile(samplePath, bigPNG, 0o600); err != nil {
		t.Fatal(err)
	}

	currentDigest := digestHex("template-v2-live")
	oldDigest := digestHex("template-v1-pinned")
	resolver := evidence.DigestResolverFunc(func(ctx context.Context, solutionRef, role, locale string) (string, error) {
		return currentDigest, nil
	})

	vaultSvc, evStore := newTestVaultAndEvidence(t, resolver)
	audit := &MemoryAuditLogger{}
	srv, err := NewServer(Config{
		Vault:             vaultSvc,
		Evidence:          evStore,
		DigestResolver:    resolver,
		AllowWrite:        true,
		AllowedIngestDirs: []string{allowedDir},
		Audit:             audit,
	})
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}

	// Seed assets with host-path bait in titles/notes + private/personal/restricted assets for search filtering.
	pubAsset, _, err := vaultSvc.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader:      bytes.NewReader(bigPNG),
		Kind:        domain.AssetKindSlot,
		Slot:        domain.SlotHeadCore,
		Title:       `Portrait /Users/alice/work/hero.png`,
		Note:        `Copied from /home/bob/renders and /private/var/tmp/x and C:\Users\eve\shot.png`,
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityNormal,
		SourceLabel: "/Users/alice/Downloads",
		Tags:        []domain.AssetTag{{NS: "style", Value: "studio"}},
	})
	if err != nil {
		t.Fatalf("ingest pubAsset: %v", err)
	}
	// Wait for async thumbnail generation.
	waitCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	_ = vaultSvc.WaitIdle(waitCtx)
	cancel()

	// Seed personal & user-private assets (MUST be excluded by weft_asset_search by default!).
	_, _, err = vaultSvc.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader:      bytes.NewReader(makeTestPNG(t, 16, 16, color.NRGBA{R: 10, G: 20, B: 30, A: 255})),
		Title:       "Personal Asset",
		Rights:      domain.RightsInternal,
		Sensitivity: domain.SensitivityPersonal,
	})
	if err != nil {
		t.Fatalf("ingest personal: %v", err)
	}
	_, _, err = vaultSvc.IngestAsset(ctx, kernel.IngestAssetInput{
		Reader:      bytes.NewReader(makeTestPNG(t, 16, 16, color.NRGBA{R: 40, G: 50, B: 60, A: 255})),
		Title:       "User Private Asset",
		Rights:      domain.RightsUserPrivate,
		Sensitivity: domain.SensitivityNormal,
	})
	if err != nil {
		t.Fatalf("ingest private: %v", err)
	}

	// Create subject_kit + item + drifted template link.
	kit, err := vaultSvc.CreateCollection(ctx, domain.Collection{
		Kind: domain.CollectionSubjectKit,
		Name: "Kit /Users/alice/kits/demo",
	})
	if err != nil {
		t.Fatalf("CreateCollection: %v", err)
	}
	if err := vaultSvc.UpsertCollectionItem(ctx, domain.CollectionItem{
		CollectionID: kit.ID,
		AssetID:      pubAsset.ID,
		Position:     1.0,
		BindingRole:  "identity_source",
	}); err != nil {
		t.Fatalf("UpsertCollectionItem: %v", err)
	}

	solRef := "promptrepo://official/image/eikona-human-realtexture@1.0.0-beta.1"
	if _, err := vaultSvc.CreateLink(ctx, domain.TemplateAssetLink{
		AssetID:              pubAsset.ID,
		RepoID:               "official",
		SolutionRef:          solRef,
		Role:                 "main",
		Locale:               "en",
		Purpose:              domain.LinkCover,
		PinnedTemplateDigest: oldDigest,
	}); err != nil {
		t.Fatalf("CreateLink: %v", err)
	}

	// Exercise ALL 6 tools and assert ZERO host path leaks across every single JSON output!
	allResults := make(map[string]ToolResult)

	// 1. weft_asset_search (also checks privacy defaults & limit clamping).
	searchArgs, _ := json.Marshal(map[string]any{"limit": 999})
	searchRes := srv.CallTool(ctx, ToolAssetSearch, searchArgs)
	if searchRes.IsError {
		t.Fatalf("weft_asset_search failed: %s", searchRes.Content[0].Text)
	}
	var searchBody struct {
		Items []assetView `json:"items"`
		Limit int         `json:"limit"`
	}
	if err := json.Unmarshal([]byte(searchRes.Content[0].Text), &searchBody); err != nil {
		t.Fatalf("decode search: %v", err)
	}
	if searchBody.Limit != MaxSearchLimit {
		t.Fatalf("expected search limit clamped to %d, got %d", MaxSearchLimit, searchBody.Limit)
	}
	if len(searchBody.Items) != 1 || searchBody.Items[0].ID != pubAsset.ID {
		t.Fatalf("expected only 1 normal non-private asset in default search, got %+v", searchBody.Items)
	}
	allResults[ToolAssetSearch] = searchRes

	// 2. weft_asset_get (with include_thumbnail=true: verifies <=256px MCP image block!).
	getArgs, _ := json.Marshal(map[string]any{"asset_id": pubAsset.ID, "include_thumbnail": true})
	getRes := srv.CallTool(ctx, ToolAssetGet, getArgs)
	if getRes.IsError {
		t.Fatalf("weft_asset_get failed: %s", getRes.Content[0].Text)
	}
	if len(getRes.Content) != 2 || getRes.Content[1].Type != "image" {
		t.Fatalf("expected text + image content blocks from weft_asset_get, got %+v", getRes.Content)
	}
	thumbRaw, err := base64.StdEncoding.DecodeString(getRes.Content[1].Data)
	if err != nil {
		t.Fatalf("decode thumbnail base64: %v", err)
	}
	thumbCfg, _, err := image.DecodeConfig(bytes.NewReader(thumbRaw))
	if err != nil {
		t.Fatalf("decode thumbnail config: %v", err)
	}
	if thumbCfg.Width > MaxThumbDim || thumbCfg.Height > MaxThumbDim {
		t.Fatalf("thumbnail exceeded 256px cap: %dx%d", thumbCfg.Width, thumbCfg.Height)
	}
	allResults[ToolAssetGet] = getRes

	// 3. weft_kit_resolve (verifies undeclared_policy=forbid & reference_bindings_json!).
	kitArgs, _ := json.Marshal(map[string]any{"kit": kit.ID})
	kitRes := srv.CallTool(ctx, ToolKitResolve, kitArgs)
	if kitRes.IsError {
		t.Fatalf("weft_kit_resolve failed: %s", kitRes.Content[0].Text)
	}
	if !strings.Contains(kitRes.Content[0].Text, `"undeclared_policy":"forbid"`) ||
		!strings.Contains(kitRes.Content[0].Text, `"reference_bindings_json"`) {
		t.Fatalf("weft_kit_resolve missing forbid policy or reference_bindings_json: %s", kitRes.Content[0].Text)
	}
	allResults[ToolKitResolve] = kitRes

	// 4. weft_template_assets (verifies drifted=true against DigestResolver!).
	tplArgs, _ := json.Marshal(map[string]any{"solution_ref": solRef})
	tplRes := srv.CallTool(ctx, ToolTemplateAssets, tplArgs)
	if tplRes.IsError {
		t.Fatalf("weft_template_assets failed: %s", tplRes.Content[0].Text)
	}
	if !strings.Contains(tplRes.Content[0].Text, `"drifted":true`) || !strings.Contains(tplRes.Content[0].Text, `"any_drifted":true`) {
		t.Fatalf("expected drifted=true in weft_template_assets output: %s", tplRes.Content[0].Text)
	}
	allResults[ToolTemplateAssets] = tplRes

	// 5. weft_asset_ingest (allowlisted local path).
	ingArgs, _ := json.Marshal(map[string]any{
		"local_path": samplePath,
		"title":      "Ingest /Users/alice/hero.png",
		"rights":     "internal",
	})
	ingRes := srv.CallTool(ctx, ToolAssetIngest, ingArgs)
	if ingRes.IsError {
		t.Fatalf("weft_asset_ingest failed: %s", ingRes.Content[0].Text)
	}
	allResults[ToolAssetIngest] = ingRes

	// 6. weft_evidence_record (rejects top-level provider_payload, enforces redaction & canonical=false on preview!).
	badEvArgs, _ := json.Marshal(map[string]any{
		"output_asset_id":  pubAsset.ID,
		"solution_ref":     solRef,
		"role":             "main",
		"locale":           "en",
		"template_digest":  currentDigest,
		"provider_payload": map[string]any{"raw": "forbidden"},
	})
	badEvRes := srv.CallTool(ctx, ToolEvidenceRecord, badEvArgs)
	if !badEvRes.IsError {
		t.Fatalf("expected weft_evidence_record to reject top-level provider_payload")
	}

	evArgs, _ := json.Marshal(map[string]any{
		"output_asset_id": pubAsset.ID,
		"solution_ref":    solRef,
		"role":            "preview",
		"locale":          "en",
		"template_digest": currentDigest,
		"canonical":       true,
		"variables": map[string]any{
			"subject": "hero at /Users/alice/path.png",
			"api_key": "sk-secret-value-9999",
		},
	})
	evRes := srv.CallTool(ctx, ToolEvidenceRecord, evArgs)
	if evRes.IsError {
		t.Fatalf("weft_evidence_record failed: %s", evRes.Content[0].Text)
	}
	if !strings.Contains(evRes.Content[0].Text, `"canonical":false`) {
		t.Fatalf("expected preview role to force canonical=false: %s", evRes.Content[0].Text)
	}
	if strings.Contains(evRes.Content[0].Text, "sk-secret-value-9999") {
		t.Fatalf("weft_evidence_record leaked api_key secret: %s", evRes.Content[0].Text)
	}
	allResults[ToolEvidenceRecord] = evRes

	// Scan JSON outputs of ALL 6 tools + audit entries asserting ZERO host path patterns!
	if len(allResults) != 6 {
		t.Fatalf("expected results from all 6 tools, got %d", len(allResults))
	}
	forbiddenPathNeedles := []string{"/Users/", "/home/", "/private/", `C:\`, `c:\`}
	toolNames := make([]string, 0, len(allResults))
	for k := range allResults {
		toolNames = append(toolNames, k)
	}
	sort.Strings(toolNames)

	for _, name := range toolNames {
		raw, err := json.Marshal(allResults[name])
		if err != nil {
			t.Fatalf("marshal result for %s: %v", name, err)
		}
		text := string(raw)
		for _, needle := range forbiddenPathNeedles {
			if strings.Contains(text, needle) {
				t.Errorf("tool %s output leaked host path %q:\n%s", name, needle, text)
			}
		}
		if ContainsHostAbsolutePath(text) {
			t.Errorf("tool %s output matched ContainsHostAbsolutePath:\n%s", name, text)
		}
	}

	for _, entry := range audit.Entries() {
		raw, _ := json.Marshal(entry)
		text := string(raw)
		for _, needle := range forbiddenPathNeedles {
			if strings.Contains(text, needle) {
				t.Errorf("audit log entry leaked host path %q: %s", needle, text)
			}
		}
	}
}

func TestM7RPCWriteClassificationAgreesWithDispatch(t *testing.T) {
	var called bool
	server, e := NewServer(Config{Studio: func(ctx context.Context, op string, args json.RawMessage) (any, error) {
		called = true
		return map[string]bool{"ok": true}, nil
	}})
	if e != nil {
		t.Fatal(e)
	}
	for _, tt := range []struct {
		flags string
		read  bool
	}{{"", true}, {`,"dry_run":true`, true}, {`,"apply":true`, false}, {`,"dry_run":false`, false}, {`,"apply":true,"dry_run":true`, false}} {
		args := `{"repo_id":"official","package":"video","solution_id":"demo","target_locale":"ja"` + tt.flags + "}"
		frame := []byte(`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"weft_template_translate","arguments":` + args + "}}")
		if ReadOnlyRPC(frame) != tt.read {
			t.Fatal(tt)
		}
		called = false
		b, ok := server.HandleJSONRPC(t.Context(), frame)
		if !ok || called != tt.read || (!tt.read && !bytes.Contains(b, []byte(ErrCodeWriteDisabled))) {
			t.Fatal(tt, string(b))
		}
	}
}
