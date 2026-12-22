package main

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/platform"
)

func TestV3ConnectPluginAndSkillPackCLI(t *testing.T) {
	ctx := context.Background()
	tmp := t.TempDir()
	t.Setenv(platform.EnvDataDir, tmp)

	// 1. weft connect list --json
	var out, errBuf bytes.Buffer
	if code := runWithIO(ctx, []string{"connect", "list", "--json"}, strings.NewReader(""), &out, &errBuf); code != 0 {
		t.Fatalf("connect list failed (%d): %s", code, errBuf.String())
	}
	if !strings.Contains(out.String(), `"total": 14`) && !strings.Contains(out.String(), `"total":14`) {
		t.Fatalf("expected 14 hosts in connect list:\n%s", out.String())
	}

	// 2. weft connect host-check --host cursor --json
	out.Reset()
	errBuf.Reset()
	if code := runWithIO(ctx, []string{"connect", "host-check", "--host", "cursor", "--json"}, strings.NewReader(""), &out, &errBuf); code != 0 {
		t.Fatalf("connect host-check failed (%d): %s", code, errBuf.String())
	}
	if !strings.Contains(out.String(), mcpserver.MCPAppProtocol) || mcpserver.ContainsHostAbsolutePath(out.String()) {
		t.Fatalf("unexpected host-check output:\n%s", out.String())
	}

	// 3. weft connect doubao --print-form & weft connect cursor --install
	out.Reset()
	errBuf.Reset()
	if code := runWithIO(ctx, []string{"connect", "doubao", "--print-form"}, strings.NewReader(""), &out, &errBuf); code != 0 {
		t.Fatalf("connect doubao --print-form failed (%d): %s", code, errBuf.String())
	}
	if !strings.Contains(out.String(), "Endpoint URL:") {
		t.Fatalf("expected Doubao print-form output:\n%s", out.String())
	}

	cursorCfg := filepath.Join(tmp, "cursor-mcp.json")
	out.Reset()
	errBuf.Reset()
	if code := runWithIO(ctx, []string{"connect", "cursor", "--install", "--config", cursorCfg, "--toolset", "core", "--json"}, strings.NewReader(""), &out, &errBuf); code != 0 {
		t.Fatalf("connect cursor --install failed (%d): %s", code, errBuf.String())
	}
	if _, err := os.Stat(cursorCfg); err != nil {
		t.Fatalf("expected cursor config written to %s: %v", cursorCfg, err)
	}

	// 4. weft plugin ls / reload / doctor
	for _, sub := range []string{"ls", "reload", "doctor"} {
		out.Reset()
		errBuf.Reset()
		if code := runWithIO(ctx, []string{"plugin", sub, "--json"}, strings.NewReader(""), &out, &errBuf); code != 0 {
			t.Fatalf("plugin %s failed (%d): %s", sub, code, errBuf.String())
		}
		if mcpserver.ContainsHostAbsolutePath(out.String()) {
			t.Fatalf("plugin %s leaked host path:\n%s", sub, out.String())
		}
	}

	// 5. weft skill pack --slug demo-skill --host doubao --dir <tmp> --out <zip> --flat --json
	skillDir := filepath.Join(tmp, "demo-skill")
	if err := os.MkdirAll(filepath.Join(skillDir, "references"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte("# Demo Skill\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(skillDir, "references", "ref.md"), []byte("# Ref\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	zipOut := filepath.Join(tmp, "demo-skill.zip")
	out.Reset()
	errBuf.Reset()
	if code := runWithIO(ctx, []string{"skill", "pack", "--slug", "demo-skill", "--host", "doubao", "--dir", skillDir, "--out", zipOut, "--flat", "--json"}, strings.NewReader(""), &out, &errBuf); code != 0 {
		t.Fatalf("skill pack failed (%d): %s", code, errBuf.String())
	}
	if !strings.Contains(out.String(), `"SKILL.md"`) || !strings.Contains(out.String(), `"flat": true`) {
		t.Fatalf("unexpected skill pack output:\n%s", out.String())
	}
}

func TestV3DesignProtoLintAndCallCLI(t *testing.T) {
	ctx := context.Background()
	tmp := t.TempDir()
	t.Setenv(platform.EnvDataDir, tmp)

	// 6. weft design import-dtcg -> export-dtcg & brand-extract
	dtcgPath := filepath.Join(tmp, "tokens.json")
	if err := os.WriteFile(dtcgPath, []byte(`{"color":{"primary":{"$value":"#2563eb","$type":"color"},"bg":{"$value":"#ffffff","$type":"color"}}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	var out, errBuf bytes.Buffer
	if code := runWithIO(ctx, []string{"design", "import-dtcg", dtcgPath, "--name", "CLI DTCG", "--json"}, strings.NewReader(""), &out, &errBuf); code != 0 {
		t.Fatalf("design import-dtcg failed (%d): %s", code, errBuf.String())
	}
	var imp struct {
		DesignSystem struct {
			ID string `json:"id"`
		} `json:"design_system"`
	}
	if err := json.Unmarshal(out.Bytes(), &imp); err != nil || imp.DesignSystem.ID == "" {
		t.Fatalf("parse import-dtcg output: %v\n%s", err, out.String())
	}

	out.Reset()
	errBuf.Reset()
	if code := runWithIO(ctx, []string{"design", "export-dtcg", imp.DesignSystem.ID, "--json"}, strings.NewReader(""), &out, &errBuf); code != 0 {
		t.Fatalf("design export-dtcg failed (%d): %s", code, errBuf.String())
	}
	if !strings.Contains(out.String(), domain.SchemaDesignTokenV1) {
		t.Fatalf("unexpected export-dtcg output:\n%s", out.String())
	}

	htmlPath := filepath.Join(tmp, "brand.html")
	if err := os.WriteFile(htmlPath, []byte(`<html><head><style>:root{--primary:#0d9488;--bg:#f8fafc;}</style></head><body><h1>Brand</h1></body></html>`), 0o600); err != nil {
		t.Fatal(err)
	}
	out.Reset()
	errBuf.Reset()
	if code := runWithIO(ctx, []string{"design", "brand-extract", "--html-file", htmlPath, "--name", "HTML Brand", "--json"}, strings.NewReader(""), &out, &errBuf); code != 0 {
		t.Fatalf("design brand-extract failed (%d): %s", code, errBuf.String())
	}
	if !strings.Contains(out.String(), domain.SchemaDesignTokenV1) {
		t.Fatalf("unexpected brand-extract output:\n%s", out.String())
	}

	// 7. weft proto lint <proto-id> [--screen <sid>] --json
	b, err := app.OpenLocal(ctx, tmp, false)
	if err != nil {
		t.Fatal(err)
	}
	p, err := b.Vault.Store().CreatePrototype(ctx, domain.Prototype{
		Title:          "CLI Lint Proto",
		ArtifactKind:   domain.ArtifactPrototype,
		DeviceType:     domain.DeviceDesktop,
		DesignSystemID: imp.DesignSystem.ID,
	})
	if err != nil {
		t.Fatal(err)
	}
	sc, err := b.Vault.Store().CreatePrototypeScreen(ctx, domain.PrototypeScreen{
		PrototypeID: p.ID,
		Title:       "Home",
		DeviceType:  domain.DeviceDesktop,
		HTML:        `<!doctype html><html><body><main><h1>Home</h1><button>Go</button></main></body></html>`,
	})
	if err != nil {
		t.Fatal(err)
	}
	_ = b.Close()

	out.Reset()
	errBuf.Reset()
	if code := runWithIO(ctx, []string{"proto", "lint", p.ID, "--screen", sc.ID, "--json"}, strings.NewReader(""), &out, &errBuf); code != 0 {
		t.Fatalf("proto lint failed (%d): %s", code, errBuf.String())
	}
	if !strings.Contains(out.String(), domain.SchemaDesignLintV1) {
		t.Fatalf("unexpected proto lint output:\n%s", out.String())
	}

	// 8. weft call <mcp_tool> [key=value ...] with @filepath and - stdin
	noteFile := filepath.Join(tmp, "note.txt")
	if err := os.WriteFile(noteFile, []byte("Captured via @filepath"), 0o600); err != nil {
		t.Fatal(err)
	}
	out.Reset()
	errBuf.Reset()
	if code := runWithIO(ctx, []string{"call", "weft_capture", "mode=thought", "title=FileNote", "content=@" + noteFile, "--allow-write", "--json"}, strings.NewReader(""), &out, &errBuf); code != 0 {
		t.Fatalf("weft call @filepath failed (%d): stdout=%s stderr=%s", code, out.String(), errBuf.String())
	}

	out.Reset()
	errBuf.Reset()
	if code := runWithIO(ctx, []string{"call", "weft_capture", "mode=thought", "title=StdinNote", "content=-", "--allow-write", "--json"}, strings.NewReader("Captured via stdin"), &out, &errBuf); code != 0 {
		t.Fatalf("weft call stdin failed (%d): stdout=%s stderr=%s", code, out.String(), errBuf.String())
	}

	// Read-only call without --allow-write works
	out.Reset()
	errBuf.Reset()
	if code := runWithIO(ctx, []string{"call", "weft_find", "query=", "limit=5", "--json"}, strings.NewReader(""), &out, &errBuf); code != 0 {
		t.Fatalf("weft call weft_find failed (%d): stdout=%s stderr=%s", code, out.String(), errBuf.String())
	}
	if !strings.Contains(out.String(), "FileNote") || !strings.Contains(out.String(), "StdinNote") {
		t.Fatalf("unexpected weft call weft_find output:\n%s", out.String())
	}
}
