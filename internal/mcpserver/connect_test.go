package mcpserver

import (
	"archive/zip"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSupportedConnectHostsAll14AndPlanDryRun(t *testing.T) {
	hosts := SupportedConnectHosts()
	if len(hosts) != 14 {
		t.Fatalf("SupportedConnectHosts len = %d, want 14", len(hosts))
	}
	wantIDs := []string{
		"claude", "claude-code", "cursor", "codex", "vscode", "windsurf", "zed", "agy", "opencode",
		"dsh", "workbuddy", "qwenwork", "doubao", "qoder",
	}
	gotSet := map[string]bool{}
	var overseas, domestic int
	for _, h := range hosts {
		gotSet[h.ID] = true
		switch h.Category {
		case "overseas":
			overseas++
		case "domestic":
			domestic++
		default:
			t.Fatalf("unexpected category %q for host %s", h.Category, h.ID)
		}
	}
	if overseas != 9 || domestic != 5 {
		t.Fatalf("expected 9 overseas + 5 domestic, got %d + %d", overseas, domestic)
	}
	for _, id := range wantIDs {
		if !gotSet[id] {
			t.Fatalf("missing required host %q", id)
		}
	}

	home := t.TempDir()
	dshHome := filepath.Join(home, "custom-dsh")
	for _, id := range wantIDs {
		plan, err := PlanConnect(ConnectOptions{
			Host:       id,
			HomeDir:    home,
			DSHHome:    dshHome,
			AllowWrite: true,
			Toolset:    "core",
		})
		if err != nil {
			t.Fatalf("PlanConnect(%s): %v", id, err)
		}
		if !plan.DryRun {
			t.Fatalf("PlanConnect(%s) must default to DryRun=true", id)
		}
		if strings.TrimSpace(plan.Preview) == "" {
			t.Fatalf("PlanConnect(%s) returned empty preview", id)
		}
		if id == "doubao" {
			if !plan.ManualOnly || len(plan.PrintFormFields) < 4 {
				t.Fatalf("doubao plan must be ManualOnly with PrintFormFields, got %+v", plan)
			}
		} else {
			if _, statErr := os.Stat(plan.ConfigPath); statErr == nil {
				t.Fatalf("PlanConnect(%s) must not write file %s during dry-run", id, plan.ConfigPath)
			}
		}
		// Serialized JSON plan must never leak host absolute paths
		rawPlan, _ := json.Marshal(plan)
		if ContainsHostAbsolutePath(string(rawPlan)) {
			t.Fatalf("PlanConnect(%s) JSON leaked host path: %s", id, string(rawPlan))
		}
	}
}

// What else is in the file of another tool is not Weft's to show: it may hold that tool's keys.
func TestConnectPreviewShowsOnlyTheWeftEntry(t *testing.T) {
	dir := t.TempDir()
	const secret = "kept to itself"
	files := map[string]string{
		"cursor": `{"theme":"dark","mcpServers":{"other":{"command":"npx","env":{"API_KEY":"` + secret + `"}}}}`,
		"codex":  "api_key = \"" + secret + "\"\n\n[mcp_servers.other]\ncommand = \"npx\"\n",
		"zed":    "// Zed settings\n{\n  \"token\": \"" + secret + "\",\n  \"context_servers\": {}\n}\n",
	}
	for host, before := range files {
		path := filepath.Join(dir, host+".conf")
		if err := os.WriteFile(path, []byte(before), 0o600); err != nil {
			t.Fatal(err)
		}
		opts := ConnectOptions{Host: host, ConfigPath: path, AllowWrite: true}
		plan, err := PlanConnect(opts)
		if err != nil {
			t.Fatalf("%s: %v", host, err)
		}
		raw, _ := json.Marshal(plan)
		if strings.Contains(string(raw), secret) || strings.Contains(string(raw), "other") || !strings.Contains(plan.Preview, "weft") {
			t.Errorf("%s: the preview must be the weft entry alone, got\n%s", host, plan.Preview)
		}
		if wantHand := host == "zed"; plan.CannotMerge != wantHand {
			t.Errorf("%s: cannot_merge = %v, want %v", host, plan.CannotMerge, wantHand)
		}

		_, err = ApplyConnect(opts)
		after, _ := os.ReadFile(path)
		if host == "zed" {
			if err == nil || string(after) != before {
				t.Errorf("zed: a file with comments must be left alone, err %v, now\n%s", err, after)
			}
			continue
		}
		if err != nil || !strings.Contains(string(after), secret) || !strings.Contains(string(after), "weft") {
			t.Errorf("%s: installing must keep what was there and add weft, err %v, now\n%s", host, err, after)
		}
	}
}

func TestDSHConnectWebProfileOnly(t *testing.T) {
	home := t.TempDir()
	dshHome := filepath.Join(home, "dsh-home")

	// Default resolves strictly to <DSH_HOME>/profiles/web/package.json
	plan, err := PlanConnect(ConnectOptions{Host: "dsh", HomeDir: home, DSHHome: dshHome})
	if err != nil {
		t.Fatalf("PlanConnect(dsh): %v", err)
	}
	wantPath := filepath.Join(dshHome, "profiles", "web", "package.json")
	if plan.ConfigPath != wantPath {
		t.Fatalf("dsh config path = %q, want %q", plan.ConfigPath, wantPath)
	}

	// Must reject acp, console, headless, or arbitrary paths
	forbidden := []string{
		filepath.Join(dshHome, "profiles", "acp", "package.json"),
		filepath.Join(dshHome, "profiles", "console", "package.json"),
		filepath.Join(dshHome, "profiles", "headless", "package.json"),
		filepath.Join(dshHome, "package.json"),
	}
	for _, bad := range forbidden {
		if _, err := PlanConnect(ConnectOptions{Host: "dsh", HomeDir: home, DSHHome: dshHome, ConfigPath: bad}); err == nil {
			t.Fatalf("expected dsh PlanConnect to reject forbidden path %q", bad)
		}
	}

	// Preserve unrelated package.json fields when applying to profiles/web/package.json
	if err := os.MkdirAll(filepath.Dir(wantPath), 0o755); err != nil {
		t.Fatal(err)
	}
	initial := `{"name":"dsh-web-profile","version":"1.0.0","dependencies":{"dsh-core":"^1.0.0"},"mcpServers":{"other":{"url":"http://127.0.0.1:9999/mcp"}}}`
	if err := os.WriteFile(wantPath, []byte(initial), 0o600); err != nil {
		t.Fatal(err)
	}
	res, err := ApplyConnect(ConnectOptions{Host: "dsh", HomeDir: home, DSHHome: dshHome})
	if err != nil {
		t.Fatalf("ApplyConnect(dsh): %v", err)
	}
	if !res.Applied || !res.BackedUp || !strings.Contains(filepath.Base(res.BackupPath), ".bak-") {
		t.Fatalf("expected timestamped .bak-* backup on dsh apply, got %+v", res)
	}
	after, _ := os.ReadFile(wantPath)
	afterStr := string(after)
	for _, mustKeep := range []string{`"dsh-web-profile"`, `"dsh-core"`, `"other"`, `"weft"`} {
		if !strings.Contains(afterStr, mustKeep) {
			t.Fatalf("dsh apply dropped %s:\n%s", mustKeep, afterStr)
		}
	}
}

func TestApplyConnectBackupIdempotencyAndDoubaoManual(t *testing.T) {
	dir := t.TempDir()

	// 1. JSON idempotent apply + timestamped backup + preserve unrelated keys
	cursorPath := filepath.Join(dir, ".cursor", "mcp.json")
	if err := os.MkdirAll(filepath.Dir(cursorPath), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(cursorPath, []byte(`{"theme":"dark","mcpServers":{"keep":{"command":"npx","args":["keep"]}}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	r1, err := ApplyConnect(ConnectOptions{Host: "cursor", ConfigPath: cursorPath, AllowWrite: true, Toolset: "core"})
	if err != nil {
		t.Fatalf("ApplyConnect cursor 1: %v", err)
	}
	if !r1.Applied || !r1.BackedUp || !strings.Contains(r1.BackupPath, ".bak-") {
		t.Fatalf("expected backup on first apply, got %+v", r1)
	}
	firstContent, _ := os.ReadFile(cursorPath)
	r2, err := ApplyConnect(ConnectOptions{Host: "cursor", ConfigPath: cursorPath, AllowWrite: true, Toolset: "core"})
	if err != nil {
		t.Fatalf("ApplyConnect cursor 2: %v", err)
	}
	secondContent, _ := os.ReadFile(cursorPath)
	if string(firstContent) != string(secondContent) {
		t.Fatalf("JSON ApplyConnect is not idempotent:\n1:\n%s\n2:\n%s", firstContent, secondContent)
	}
	if !strings.Contains(string(secondContent), `"theme": "dark"`) || !strings.Contains(string(secondContent), `"keep"`) {
		t.Fatalf("JSON ApplyConnect lost unrelated keys:\n%s", secondContent)
	}
	if r2.BackupPath == r1.BackupPath {
		t.Fatalf("expected distinct timestamped backup path or non-empty backup, got %q", r2.BackupPath)
	}

	// 2. TOML idempotent apply for codex
	codexPath := filepath.Join(dir, ".codex", "config.toml")
	if err := os.MkdirAll(filepath.Dir(codexPath), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(codexPath, []byte("[mcp_servers.keep]\ncommand = \"keep\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := ApplyConnect(ConnectOptions{Host: "codex", ConfigPath: codexPath, AllowWrite: false}); err != nil {
		t.Fatalf("ApplyConnect codex 1: %v", err)
	}
	if _, err := ApplyConnect(ConnectOptions{Host: "codex", ConfigPath: codexPath, AllowWrite: false}); err != nil {
		t.Fatalf("ApplyConnect codex 2: %v", err)
	}
	tomlBytes, _ := os.ReadFile(codexPath)
	if strings.Count(string(tomlBytes), "[mcp_servers.weft]") != 1 || !strings.Contains(string(tomlBytes), "[mcp_servers.keep]") {
		t.Fatalf("unexpected codex TOML after idempotent apply:\n%s", string(tomlBytes))
	}

	// 3. Doubao manual form writes zero files
	doubaoRes, err := ApplyConnect(ConnectOptions{Host: "doubao", Endpoint: "http://127.0.0.1:17788/api/v1/mcp"})
	if err != nil {
		t.Fatalf("ApplyConnect doubao: %v", err)
	}
	if doubaoRes.Applied || !doubaoRes.ManualRequired || len(doubaoRes.Plan.PrintFormFields) == 0 {
		t.Fatalf("unexpected doubao apply result: %+v", doubaoRes)
	}
}

func TestCheckHostConnectRedactedAndZeroLeaks(t *testing.T) {
	for _, h := range SupportedConnectHosts() {
		chk := CheckHostConnect(h.ID, "http://127.0.0.1:17788/api/v1/mcp")
		if !chk.Connected {
			t.Fatalf("CheckHostConnect(%s) expected Connected=true, got %+v", h.ID, chk)
		}
		if chk.Protocol != MCPAppProtocol || !chk.FallbackSupport || !chk.ApprovalSupport || chk.Version == "" {
			t.Fatalf("CheckHostConnect(%s) missing required fields: %+v", h.ID, chk)
		}
		raw, _ := json.Marshal(chk)
		text := string(raw)
		if ContainsHostAbsolutePath(text) {
			t.Fatalf("CheckHostConnect(%s) leaked host path: %s", h.ID, text)
		}
		lower := strings.ToLower(text)
		for _, forbidden := range []string{"token_path", "bearer ", "sk-", "/users/", "/home/"} {
			if strings.Contains(lower, forbidden) {
				t.Fatalf("CheckHostConnect(%s) leaked %q: %s", h.ID, forbidden, text)
			}
		}
	}

	// Endpoint with embedded credentials must be rejected without echoing credentials
	bad := CheckHostConnect("cursor", "http://alice:supersecret@127.0.0.1:17788/api/v1/mcp")
	if bad.Connected || bad.Status != "invalid_endpoint" {
		t.Fatalf("expected invalid_endpoint for embedded creds, got %+v", bad)
	}
	rawBad, _ := json.Marshal(bad)
	if strings.Contains(string(rawBad), "supersecret") {
		t.Fatalf("CheckHostConnect leaked embedded credential: %s", string(rawBad))
	}

	// Unknown host with host path input must be sanitized
	unk := CheckHostConnect("/Users/alice/evil", "")
	if unk.Connected || ContainsHostAbsolutePath(unk.Host) {
		t.Fatalf("CheckHostConnect leaked host path in unknown host: %+v", unk)
	}
}

func TestPackSkillZipLayoutsAndTraversalRejection(t *testing.T) {
	work := t.TempDir()
	skillDir := filepath.Join(work, "weft-design-skill")
	if err := os.MkdirAll(filepath.Join(skillDir, "references", "sub"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte("# Weft Design Skill\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(skillDir, "references", "tokens.md"), []byte("# Tokens\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(skillDir, "references", "sub", "guide.md"), []byte("# Guide\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	cases := []struct {
		name       string
		hostTarget string
		flat       bool
		wantFiles  []string
	}{
		{
			name:       "aaif",
			hostTarget: "aaif",
			wantFiles:  []string{"skills/weft-design/SKILL.md", "skills/weft-design/references/sub/guide.md", "skills/weft-design/references/tokens.md"},
		},
		{
			name:       "doubao",
			hostTarget: "doubao",
			wantFiles:  []string{"weft-design/SKILL.md", "weft-design/references/sub/guide.md", "weft-design/references/tokens.md"},
		},
		{
			name:       "workbuddy",
			hostTarget: "workbuddy",
			wantFiles:  []string{"weft-design/SKILL.md", "weft-design/references/sub/guide.md", "weft-design/references/tokens.md"},
		},
		{
			name:       "flat",
			hostTarget: "doubao:flat",
			flat:       true,
			wantFiles:  []string{"SKILL.md", "references/sub/guide.md", "references/tokens.md"},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			outZip := filepath.Join(work, tc.name+".zip")
			res, err := PackSkillZip(skillDir, "weft-design", tc.hostTarget, outZip)
			if err != nil {
				t.Fatalf("PackSkillZip(%s): %v", tc.name, err)
			}
			if res.Flat != tc.flat || res.Bytes <= 0 || len(res.SHA256) != 64 {
				t.Fatalf("unexpected SkillZipResult: %+v", res)
			}
			zr, err := zip.OpenReader(outZip)
			if err != nil {
				t.Fatalf("open zip: %v", err)
			}
			defer zr.Close()
			var got []string
			for _, f := range zr.File {
				got = append(got, f.Name)
			}
			if strings.Join(got, ",") != strings.Join(tc.wantFiles, ",") {
				t.Fatalf("zip entries = %v, want %v", got, tc.wantFiles)
			}
			// Serialized result must not leak host absolute paths
			rawRes, _ := json.Marshal(res)
			if ContainsHostAbsolutePath(string(rawRes)) {
				t.Fatalf("SkillZipResult leaked host path: %s", string(rawRes))
			}
		})
	}

	// Reject path traversal in slug
	for _, badSlug := range []string{"../escape", "a/b", "..", ""} {
		if _, err := PackSkillZip(skillDir, badSlug, "aaif", filepath.Join(work, "bad.zip")); err == nil {
			t.Fatalf("expected PackSkillZip to reject bad slug %q", badSlug)
		}
	}

	// Reject symlink escape inside references/
	outsideFile := filepath.Join(work, "secret.txt")
	if err := os.WriteFile(outsideFile, []byte("top-secret"), 0o600); err != nil {
		t.Fatal(err)
	}
	symlinkSkillDir := filepath.Join(work, "symlink-skill")
	if err := os.MkdirAll(filepath.Join(symlinkSkillDir, "references"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(symlinkSkillDir, "SKILL.md"), []byte("# Skill\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outsideFile, filepath.Join(symlinkSkillDir, "references", "leak.md")); err != nil {
		t.Skipf("symlink creation not supported: %v", err)
	}
	if _, err := PackSkillZip(symlinkSkillDir, "symlink-skill", "doubao", filepath.Join(work, "leak.zip")); err == nil {
		t.Fatal("expected PackSkillZip to reject symlink inside references/")
	}
}
