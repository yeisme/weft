package main

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCLIv2InitProjectTaskImportSkillAndCompletion(t *testing.T) {
	dataDir := t.TempDir()
	t.Setenv("WEFT_DATA", dataDir)
	ctx := context.Background()

	runCmd := func(args ...string) (int, string, string) {
		var out, errBuf bytes.Buffer
		code := runWithIO(ctx, args, strings.NewReader(""), &out, &errBuf)
		return code, out.String(), errBuf.String()
	}

	// 1. weft init --json
	code, out, errOut := runCmd("init", "--json")
	if code != 0 || !strings.Contains(out, `"initialized": true`) {
		t.Fatalf("weft init failed: code=%d out=%s err=%s", code, out, errOut)
	}

	// 2. weft project create / ls / promote
	code, out, errOut = runCmd("project", "create", "--title", "V2 Launch Kit", "--summary", "Bilingual showcase", "--json")
	if code != 0 {
		t.Fatalf("project create failed: code=%d err=%s", code, errOut)
	}
	var proj struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(out), &proj); err != nil || proj.ID == "" {
		t.Fatalf("parse created project: %v out=%s", err, out)
	}
	code, out, errOut = runCmd("project", "promote", proj.ID, "--stage", "realized", "--json")
	if code != 0 || !strings.Contains(out, `"realized"`) {
		t.Fatalf("project promote failed: code=%d out=%s err=%s", code, out, errOut)
	}

	// 3. weft task add & done
	code, out, errOut = runCmd("task", "add", "Verify Eagle importer", "--priority", "p1", "--project", proj.ID, "--json")
	if code != 0 {
		t.Fatalf("task add failed: code=%d err=%s", code, errOut)
	}
	var tk struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal([]byte(out), &tk); err != nil || tk.ID == "" {
		t.Fatalf("parse created task: %v out=%s", err, out)
	}
	code, out, errOut = runCmd("task", "done", tk.ID, "--json")
	if code != 0 || !strings.Contains(out, `"done"`) {
		t.Fatalf("task done failed: code=%d out=%s err=%s", code, out, errOut)
	}

	// 4. weft import bookmarks --json
	bmFile := filepath.Join(t.TempDir(), "bm.html")
	_ = os.WriteFile(bmFile, []byte(`<DT><H3>UI</H3><DT><A HREF="https://figma.com">Figma</A>`), 0o600)
	code, out, errOut = runCmd("import", "bookmarks", bmFile, "--json")
	if code != 0 || !strings.Contains(out, `"imported": 1`) {
		t.Fatalf("import bookmarks failed: code=%d out=%s err=%s", code, out, errOut)
	}

	// 5. weft skill validate
	skillFile := filepath.Join(t.TempDir(), "SKILL.md")
	_ = os.WriteFile(skillFile, []byte("---\nname: demo-skill\ndescription: Test skill\n---\n\nDo something helpful.\n"), 0o600)
	code, out, errOut = runCmd("skill", "validate", skillFile)
	if code != 0 || !strings.Contains(out, "valid SKILL.md") {
		t.Fatalf("skill validate failed: code=%d out=%s err=%s", code, out, errOut)
	}

	// 6. weft completion zsh
	code, out, errOut = runCmd("completion", "zsh")
	if code != 0 || !strings.Contains(out, "#compdef weft") {
		t.Fatalf("completion zsh failed: code=%d out=%s err=%s", code, out, errOut)
	}

	// 7. weft mcp client presets / add / ls / rm
	code, out, errOut = runCmd("mcp", "client", "presets", "--json")
	if code != 0 || !strings.Contains(out, `"figma"`) {
		t.Fatalf("mcp client presets failed: code=%d out=%s err=%s", code, out, errOut)
	}
	code, out, errOut = runCmd("mcp", "client", "add", "--preset", "figma", "--json")
	if code != 0 || !strings.Contains(out, `"id": "figma"`) {
		t.Fatalf("mcp client add failed: code=%d out=%s err=%s", code, out, errOut)
	}
	code, out, errOut = runCmd("mcp", "client", "ls", "--json")
	if code != 0 || !strings.Contains(out, `"figma"`) {
		t.Fatalf("mcp client ls failed: code=%d out=%s err=%s", code, out, errOut)
	}
	code, out, errOut = runCmd("mcp", "client", "rm", "figma")
	if code != 0 || !strings.Contains(out, "removed external MCP client figma") {
		t.Fatalf("mcp client rm failed: code=%d out=%s err=%s", code, out, errOut)
	}
}
