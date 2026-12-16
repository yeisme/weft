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

func execCLI(t *testing.T, stdin string, args ...string) (int, string, string) {
	t.Helper()
	var out, errBuf bytes.Buffer
	code := runWithIO(context.Background(), args, strings.NewReader(stdin), &out, &errBuf)
	return code, out.String(), errBuf.String()
}

func TestCreatorCLIWorkflowE2E(t *testing.T) {
	dataDir := t.TempDir()
	t.Setenv("WEFT_DATA", dataDir)

	// 1. version & doctor (path-free!)
	if code, out, _ := execCLI(t, "", "version"); code != 0 || !strings.Contains(out, "weft ") {
		t.Fatalf("version = (%d, %q)", code, out)
	}
	if code, out, errOut := execCLI(t, "", "doctor", "--json"); code != 0 || strings.Contains(out, dataDir) {
		t.Fatalf("doctor = (%d, %q, %q)", code, out, errOut)
	}

	// 2. Capture thought (stdin), snippet, and local file
	code, out, errOut := execCLI(t, "Minimalist shader inspiration #ai #shader", "capture", "thought", "-", "--title", "Shader Spark", "--no-daemon", "--json")
	if code != 0 {
		t.Fatalf("capture thought failed (%d): %s", code, errOut)
	}
	var capResp struct {
		Asset struct {
			ID string `json:"id"`
		} `json:"asset"`
	}
	if err := json.Unmarshal([]byte(out), &capResp); err != nil || capResp.Asset.ID == "" {
		t.Fatalf("decode capture thought: %v (%s)", err, out)
	}
	assetID := capResp.Asset.ID

	if code, _, errOut := execCLI(t, "", "capture", "snippet", "const x = 42;", "--title", "TS Util", "--lang", "typescript", "--tags", "code,util", "--no-daemon", "--json"); code != 0 {
		t.Fatalf("capture snippet failed (%d): %s", code, errOut)
	}

	sampleFile := filepath.Join(t.TempDir(), "note.md")
	_ = os.WriteFile(sampleFile, []byte("# Design Token\nPaper white canvas"), 0o644)
	if code, _, errOut := execCLI(t, "", "capture", "file", sampleFile, "--tags", "design", "--no-daemon", "--json"); code != 0 {
		t.Fatalf("capture file failed (%d): %s", code, errOut)
	}

	// 3. SOOTY find query
	code, out, errOut = execCLI(t, "", "find", "#shader", "--no-daemon", "--json")
	if code != 0 || !strings.Contains(out, assetID) {
		t.Fatalf("find #shader = (%d, %s, %s)", code, out, errOut)
	}

	// 4. Tag management (ls / add / rename / merge / rm)
	if code, _, errOut := execCLI(t, "", "tag", "add", assetID, "gpu", "--no-daemon", "--json"); code != 0 {
		t.Fatalf("tag add: %s", errOut)
	}
	if code, _, errOut := execCLI(t, "", "tag", "rename", "gpu", "webgl", "--no-daemon", "--json"); code != 0 {
		t.Fatalf("tag rename: %s", errOut)
	}
	if code, _, errOut := execCLI(t, "", "tag", "merge", "webgl", "shader", "--no-daemon", "--json"); code != 0 {
		t.Fatalf("tag merge: %s", errOut)
	}
	if code, out, errOut := execCLI(t, "", "tag", "ls", "--no-daemon", "--json"); code != 0 || !strings.Contains(out, "shader") {
		t.Fatalf("tag ls = (%d, %s, %s)", code, out, errOut)
	}
	if code, _, errOut := execCLI(t, "", "tag", "rm", assetID, "shader", "--no-daemon", "--json"); code != 0 {
		t.Fatalf("tag rm: %s", errOut)
	}

	// 5. Insights
	if code, out, errOut := execCLI(t, "", "insight", "--no-daemon", "--json"); code != 0 || !strings.Contains(out, `"total_assets": 3`) {
		t.Fatalf("insight = (%d, %s, %s)", code, out, errOut)
	}

	// 6. Creator Skills (ls + offline run + apply)
	if code, out, errOut := execCLI(t, "", "skill", "ls", "--no-daemon", "--json"); code != 0 || !strings.Contains(out, "distill-sparks") {
		t.Fatalf("skill ls = (%d, %s, %s)", code, out, errOut)
	}
	if code, out, errOut := execCLI(t, "", "skill", "run", "distill-sparks", "--query", "stage:spark", "--apply", "--no-daemon", "--json"); code != 0 || !strings.Contains(out, "offline_fallback") {
		t.Fatalf("skill run = (%d, %s, %s)", code, out, errOut)
	}

	// 7. Pack export & dry-run import + vault commands
	packPath := filepath.Join(t.TempDir(), "creator.weftpack")
	if code, _, errOut := execCLI(t, "", "pack", "export", "-o", packPath, "--json"); code != 0 {
		t.Fatalf("pack export: %s", errOut)
	}
	if code, out, errOut := execCLI(t, "", "pack", "import", packPath, "--dry-run", "--json"); code != 0 || !strings.Contains(out, `"dry_run": true`) {
		t.Fatalf("pack import dry-run = (%d, %s, %s)", code, out, errOut)
	}
	if code, _, errOut := execCLI(t, "", "vault", "blobs", "--json"); code != 0 {
		t.Fatalf("vault blobs: %s", errOut)
	}
	if code, _, errOut := execCLI(t, "", "vault", "duplicates", "--json"); code != 0 {
		t.Fatalf("vault duplicates: %s", errOut)
	}
	if code, _, errOut := execCLI(t, "", "vault", "gc", "--json"); code != 0 {
		t.Fatalf("vault gc: %s", errOut)
	}

	// 8. MCP 2.0 (21 tools, setup snippet, direct call)
	code, out, errOut = execCLI(t, "", "mcp", "--list-tools", "--json")
	if code != 0 {
		t.Fatalf("mcp --list-tools: %s", errOut)
	}
	var tools []map[string]any
	if err := json.Unmarshal([]byte(out), &tools); err != nil || len(tools) != 21 {
		t.Fatalf("expected 21 MCP tools, got %d (err=%v)", len(tools), err)
	}
	if code, out, errOut := execCLI(t, "", "mcp", "setup", "--client", "claude"); code != 0 || !strings.Contains(out, `"mcpServers"`) {
		t.Fatalf("mcp setup = (%d, %s, %s)", code, out, errOut)
	}
	if code, out, errOut := execCLI(t, "", "mcp", "call", "weft_find", "--args", `{"query":"tag:design"}`, "--json"); code != 0 || !strings.Contains(out, `"result"`) {
		t.Fatalf("mcp call weft_find = (%d, %s, %s)", code, out, errOut)
	}

	// 9. Daemon status
	if code, out, errOut := execCLI(t, "", "daemon", "status", "--json"); code != 0 || !strings.Contains(out, `"running": false`) {
		t.Fatalf("daemon status = (%d, %s, %s)", code, out, errOut)
	}
}

func TestShareCodeLink(t *testing.T) {
	if got := shareCodeLink("https://example.test/share/", "AB CD"); got != "https://example.test/share/#c=AB+CD" {
		t.Fatalf("shareCodeLink = %q", got)
	}
	if got := shareCodeLink("", "secret"); got != "" {
		t.Fatalf("empty site URL leaked link %q", got)
	}
	for _, unsafe := range []string{"javascript:alert(1)", "https://user:pass@example.test/share"} {
		if got := shareCodeLink(unsafe, "secret"); got != "" {
			t.Fatalf("unsafe site URL generated link %q", got)
		}
	}
}

func TestShareLinkCommandParsesSeparateFlagsAndJSON(t *testing.T) {
	code, out, errOut := execCLI(t, "", "share", "link", "--site-url", "https://example.test/share", "--code", "0024-H36H-2NCS-VRH6-DAQF-6DVV-QZ", "--json")
	if code != 0 || errOut != "" {
		t.Fatalf("share link = (%d, %q, %q)", code, out, errOut)
	}
	var result map[string]string
	if err := json.Unmarshal([]byte(out), &result); err != nil || result["link"] != "https://example.test/share#c=0024-H36H-2NCS-VRH6-DAQF-6DVV-QZ" {
		t.Fatalf("share link JSON = %q, err=%v", out, err)
	}
}
