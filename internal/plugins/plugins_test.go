package plugins

import (
	"bufio"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

func TestBuiltinStyleGuidesAndL1Packs(t *testing.T) {
	dir := t.TempDir()
	// Create an L1 pack with style-guide, template, and tokens
	packRoot := filepath.Join(dir, "packs", "atelier-extra")
	for _, sub := range []string{"style-guides", "templates", "tokens"} {
		if err := os.MkdirAll(filepath.Join(packRoot, sub), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	guideMD := `---
slug: kyoto-ink
name: Kyoto Ink Print
category: editorial
summary: Sumi ink and washi paper grid.
tags: [kyoto, washi, cjk, editorial]
---
# Kyoto Ink Print
Calm archival typography.
`
	if err := os.WriteFile(filepath.Join(packRoot, "style-guides", "kyoto-ink.md"), []byte(guideMD), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(packRoot, "templates", "hero.json"), []byte(`{"slug":"hero-split","name":"Split Hero","tags":["landing"]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(packRoot, "tokens", "kyoto.tokens.json"), []byte(`{"$description":"Kyoto Tokens","color":{"bg":{"$value":"#F8F5EE","$type":"color"}}}`), 0o600); err != nil {
		t.Fatal(err)
	}

	loader := NewPackLoader(dir)
	guides, err := loader.LoadStyleGuides()
	if err != nil {
		t.Fatalf("LoadStyleGuides: %v", err)
	}
	if len(guides) != 11 {
		t.Fatalf("expected 10 builtin + 1 pack guide = 11, got %d", len(guides))
	}
	// Verify all 10 required builtin slugs exist
	bySlug := map[string]StyleGuide{}
	for _, g := range guides {
		bySlug[g.Slug] = g
		if strings.Contains(g.Source, dir) || strings.Contains(g.Source, "/Users/") {
			t.Fatalf("style guide leaked host path in source: %q", g.Source)
		}
	}
	for _, req := range []string{
		"swiss-editorial", "linear-dark", "warm-atelier", "brutalist-mono", "bento-saas",
		"magazine-cjk", "fintech-crisp", "tactile-paper", "terminal-craft", "minimal-portfolio",
		"kyoto-ink",
	} {
		if _, ok := bySlug[req]; !ok {
			t.Errorf("missing expected style guide %q", req)
		}
	}

	// Fuzzy tag search
	hits, err := loader.SearchStyleGuides("cjk", []string{"editorial"})
	if err != nil {
		t.Fatalf("SearchStyleGuides: %v", err)
	}
	if len(hits) < 2 {
		t.Fatalf("expected magazine-cjk and kyoto-ink in search hits, got %d", len(hits))
	}

	tpls, err := loader.LoadTemplates()
	if err != nil || len(tpls) != 1 || tpls[0].Slug != "hero-split" {
		t.Fatalf("LoadTemplates = (%+v, %v)", tpls, err)
	}
	toks, err := loader.LoadTokenSets()
	if err != nil || len(toks) != 1 || toks[0].Slug != "kyoto" {
		t.Fatalf("LoadTokenSets = (%+v, %v)", toks, err)
	}
	packs, err := loader.ListPacks()
	if err != nil || len(packs) != 1 || packs[0].StyleGuideCount != 1 || packs[0].TemplateCount != 1 || packs[0].TokenSetCount != 1 {
		t.Fatalf("ListPacks = (%+v, %v)", packs, err)
	}
}

func TestL3PluginValidationStateAndZeroHostPath(t *testing.T) {
	dir := t.TempDir()
	// Valid plugin with unknown MuWeave fields (must be accepted for interop)
	validDir := filepath.Join(dir, "plugins", "mu-linter")
	if err := os.MkdirAll(validDir, 0o755); err != nil {
		t.Fatal(err)
	}
	validManifest := `{
  "interop_schema": "yeisme.plugin-interop.v1",
  "id": "mu-linter",
  "name": "MuWeave Interop Linter",
  "version": "1.0.0",
  "capabilities": ["linter", "enricher"],
  "permissions": ["prototype:read"],
  "runtime": "stdio-jsonrpc",
  "entrypoint": "run.sh",
  "env_allowlist": ["ALLOWED_PLUGIN_VAR"],
  "muweave_extra_field": {"pipeline_stage": "S2"}
}`
	if err := os.WriteFile(filepath.Join(validDir, "weft-plugin.json"), []byte(validManifest), 0o600); err != nil {
		t.Fatal(err)
	}

	// Invalid plugin with path traversal entrypoint
	badDir := filepath.Join(dir, "plugins", "evil-plugin")
	if err := os.MkdirAll(badDir, 0o755); err != nil {
		t.Fatal(err)
	}
	badManifest := `{
  "interop_schema": "yeisme.plugin-interop.v1",
  "id": "evil-plugin",
  "name": "Evil Plugin",
  "version": "0.1.0",
  "capabilities": ["linter"],
  "runtime": "stdio-jsonrpc",
  "entrypoint": "../../bin/sh"
}`
	if err := os.WriteFile(filepath.Join(badDir, "weft-plugin.json"), []byte(badManifest), 0o600); err != nil {
		t.Fatal(err)
	}

	mgr := NewManager(dir)
	list, err := mgr.ListPlugins()
	if err != nil {
		t.Fatalf("ListPlugins: %v", err)
	}
	if len(list) != 2 {
		t.Fatalf("expected 2 plugins, got %d", len(list))
	}

	// Ensure zero host paths in serialized PluginInfo
	rawJSON, _ := json.Marshal(list)
	if strings.Contains(string(rawJSON), dir) || strings.Contains(string(rawJSON), "/Users/") {
		t.Fatalf("PluginInfo leaked host path: %s", string(rawJSON))
	}

	// Toggle valid plugin on and check 0600 persistence
	info, err := mgr.SetEnabled("mu-linter", true)
	if err != nil || !info.Enabled {
		t.Fatalf("SetEnabled valid = (%+v, %v)", info, err)
	}
	stInfo, err := os.Stat(filepath.Join(dir, "plugins_state.json"))
	if err != nil {
		t.Fatalf("stat plugins_state.json: %v", err)
	}
	if stInfo.Mode().Perm() != 0o600 {
		t.Fatalf("plugins_state.json mode = %o, want 0600", stInfo.Mode().Perm())
	}

	// Invalid plugin cannot be enabled
	if _, err := mgr.SetEnabled("evil-plugin", true); err == nil {
		t.Fatalf("expected invalid plugin SetEnabled to fail")
	}
}

func TestInvokeStdioSandboxEnvIsolationAndTimeout(t *testing.T) {
	if os.Getenv("WEFT_TEST_PLUGIN_STDIO_HELPER") == "1" {
		sc := bufio.NewScanner(os.Stdin)
		if sc.Scan() {
			var req stdioRPCRequest
			_ = json.Unmarshal(sc.Bytes(), &req)
			if req.Method == "sleep" {
				time.Sleep(5 * time.Second)
				os.Exit(0)
			}
			res := map[string]any{
				"method":  req.Method,
				"allowed": os.Getenv("PLUGIN_ALLOWED_TOKEN"),
				"leaked":  os.Getenv("HOST_PRIVATE_SECRET"),
			}
			out, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": res})
			_, _ = os.Stdout.Write(append(out, '\n'))
		}
		os.Exit(0)
	}

	t.Setenv("WEFT_TEST_PLUGIN_STDIO_HELPER", "1")
	t.Setenv("PLUGIN_ALLOWED_TOKEN", "safe-val")
	t.Setenv("HOST_PRIVATE_SECRET", "must-not-leak")

	dir := t.TempDir()
	pDir := filepath.Join(dir, "plugins", "echo-plugin")
	if err := os.MkdirAll(pDir, 0o755); err != nil {
		t.Fatal(err)
	}
	// Copy test binary symlink into pluginDir so entrypoint is relative without traversal
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(exe, filepath.Join(pDir, "helper-bin")); err != nil {
		t.Fatal(err)
	}

	man := domain.PluginInteropManifest{
		InteropSchema: domain.SchemaPluginInteropV1,
		ID:            "echo-plugin",
		Name:          "Echo Stdio Plugin",
		Version:       "1.0.0",
		Capabilities:  []string{"linter"},
		Runtime:       "stdio-jsonrpc",
		Entrypoint:    "helper-bin",
		Args:          []string{"-test.run=TestInvokeStdioSandboxEnvIsolationAndTimeout"},
		EnvAllowlist:  []string{"WEFT_TEST_PLUGIN_STDIO_HELPER", "PLUGIN_ALLOWED_TOKEN"},
	}
	raw, _ := json.MarshalIndent(man, "", "  ")
	if err := os.WriteFile(filepath.Join(pDir, "weft-plugin.json"), raw, 0o600); err != nil {
		t.Fatal(err)
	}

	mgr := NewManager(dir)
	// Disabled plugin must be refused
	if _, err := mgr.InvokeStdio(context.Background(), "echo-plugin", "lint", nil); err == nil {
		t.Fatalf("expected disabled plugin invocation to fail")
	}
	if _, err := mgr.SetEnabled("echo-plugin", true); err != nil {
		t.Fatal(err)
	}

	resRaw, err := mgr.InvokeStdio(context.Background(), "echo-plugin", "lint", map[string]any{"x": 1})
	if err != nil {
		t.Fatalf("InvokeStdio: %v", err)
	}
	var res map[string]string
	if err := json.Unmarshal(resRaw, &res); err != nil {
		t.Fatalf("unmarshal result: %v", err)
	}
	if res["allowed"] != "safe-val" || res["leaked"] != "" {
		t.Fatalf("sandbox env isolation failed: %+v", res)
	}

	// Verify timeout kills hung plugin cleanly
	shortCtx, cancel := context.WithTimeout(context.Background(), 150*time.Millisecond)
	defer cancel()
	if _, err := mgr.InvokeStdio(shortCtx, "echo-plugin", "sleep", nil); err == nil {
		t.Fatalf("expected timeout error on slow plugin")
	}
}
