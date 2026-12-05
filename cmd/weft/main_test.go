package main

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/daemon"
	"github.com/yeisme/weft/internal/platform"
)

func TestDoctorJSONNoAbsolutePaths(t *testing.T) {
	dataDir := t.TempDir()
	t.Setenv("WEFT_DATA", dataDir)

	var stdout, stderr bytes.Buffer
	code := run(context.Background(), []string{"doctor", "--json"}, &stdout, &stderr)
	if stderr.Len() != 0 {
		t.Fatalf("expected clean stderr in --json mode, got: %s", stderr.String())
	}

	var report app.DoctorReport
	if err := json.Unmarshal(stdout.Bytes(), &report); err != nil {
		t.Fatalf("decode doctor JSON (exit=%d): %v\nstdout: %s", code, err, stdout.String())
	}
	if report.WeftVersion == "" {
		t.Fatal("expected weft_version to be populated")
	}
	if report.Promptrepo == "" {
		t.Fatal("expected promptrepo_version to be populated")
	}
	raw := stdout.String()
	for _, forbidden := range []string{"/Users/", "/home/", dataDir} {
		if strings.Contains(raw, forbidden) {
			t.Fatalf("doctor JSON leaked host path %q: %s", forbidden, raw)
		}
	}
}

func TestSyncDefaultsToSafeStatusAndRejectsSyncRemote(t *testing.T) {
	dataDir := t.TempDir()
	t.Setenv("WEFT_DATA", dataDir)

	repoDir := initMinimalGitPromptRepo(t)

	// Register trusted local repo via CLI.
	var stdout, stderr bytes.Buffer
	code := run(context.Background(), []string{
		"repo", "register", "--id", "demo", "--path", repoDir, "--label", "Demo Repo", "--json",
	}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("repo register failed (exit=%d): stderr=%s stdout=%s", code, stderr.String(), stdout.String())
	}
	if strings.Contains(stdout.String(), repoDir) || strings.Contains(stdout.String(), "/Users/") {
		t.Fatalf("repo register JSON leaked host path: %s", stdout.String())
	}

	// Default `weft sync` MUST be read-only `status`.
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"sync", "--repo", "demo", "--json"}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("weft sync default failed (exit=%d): stderr=%s", code, stderr.String())
	}
	var syncResp struct {
		RepoID string `json:"repo_id"`
		Action string `json:"action"`
		OK     bool   `json:"ok"`
		Dirty  bool   `json:"dirty"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &syncResp); err != nil {
		t.Fatalf("decode sync status JSON: %v\nstdout: %s", err, stdout.String())
	}
	if syncResp.Action != "status" || !syncResp.OK || syncResp.Dirty || syncResp.RepoID != "demo" {
		t.Fatalf("unexpected default sync status response: %+v", syncResp)
	}

	// Legacy `sync-remote` MUST be rejected.
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"sync", "sync-remote", "--repo", "demo"}, &stdout, &stderr)
	if code != 2 {
		t.Fatalf("weft sync sync-remote exit = %d, want 2", code)
	}
	if !strings.Contains(stderr.String(), "removed for security") {
		t.Fatalf("expected security rejection message on stderr, got: %s", stderr.String())
	}
}

func TestRepoRegisterLsDaemonAndCheckOfficial(t *testing.T) {
	officialDir := filepath.Join("..", "..", "..", "yeisme-agent-templates", "data", "yeisme-prompt-templates")
	absOfficial, err := filepath.Abs(officialDir)
	if err != nil {
		t.Skipf("resolve official repo: %v", err)
	}
	if _, err := os.Stat(filepath.Join(absOfficial, "repository.json")); err != nil {
		t.Skipf("official repo not present locally at %s: %v", absOfficial, err)
	}

	dataDir := t.TempDir()
	t.Setenv("WEFT_DATA", dataDir)
	t.Setenv("WEFT_ALLOWED_ROOTS", "")

	// 1. Register official repo via CLI.
	var stdout, stderr bytes.Buffer
	code := run(context.Background(), []string{
		"repo", "register", "--id", "official", "--path", absOfficial, "--label", "Official Catalog", "--json",
	}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("repo register official failed (exit=%d): %s", code, stderr.String())
	}
	if strings.Contains(stdout.String(), absOfficial) {
		t.Fatalf("repo register leaked absolute path: %s", stdout.String())
	}

	// 2. `weft ls --repo official --json` works locally (read-only) when daemon is stopped.
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"ls", "--repo", "official", "--limit", "5", "--json"}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("weft ls local failed (exit=%d): %s", code, stderr.String())
	}
	var lsLocal struct {
		Repo   string `json:"repo"`
		Source string `json:"source"`
		Total  int    `json:"total"`
		Items  []any  `json:"items"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &lsLocal); err != nil {
		t.Fatalf("decode ls local JSON: %v", err)
	}
	if lsLocal.Source != "local" || lsLocal.Total < 100 || len(lsLocal.Items) != 5 {
		t.Fatalf("unexpected ls local response: %+v", lsLocal)
	}

	// 3. Start daemon leader -> `weft ls` automatically uses internal/client via weftd.json.
	rt, err := app.StartServer(context.Background(), app.ServerConfig{
		Addr:         "127.0.0.1:0",
		DataDir:      dataDir,
		DisableWatch: true,
	})
	if err != nil {
		t.Fatalf("StartServer: %v", err)
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = rt.Shutdown(ctx)
	}()

	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"ls", "--repo", "official", "--limit", "3", "--json"}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("weft ls daemon failed (exit=%d): %s", code, stderr.String())
	}
	var lsDaemon struct {
		Source string `json:"source"`
		Total  int    `json:"total"`
		Items  []any  `json:"items"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &lsDaemon); err != nil {
		t.Fatalf("decode ls daemon JSON: %v", err)
	}
	if lsDaemon.Source != "daemon" || lsDaemon.Total < 100 || len(lsDaemon.Items) != 3 {
		t.Fatalf("unexpected ls daemon response: %+v", lsDaemon)
	}

	// 4. `weft check --repo official --json` runs both catalog_validate and consumer_strict.
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"check", "--repo", "official", "--json"}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("weft check official failed (exit=%d): stderr=%s stdout=%s", code, stderr.String(), stdout.String())
	}
	if stderr.Len() != 0 {
		t.Fatalf("expected clean stderr on check --json, got: %s", stderr.String())
	}
	var chk struct {
		OK              bool `json:"ok"`
		CatalogValidate struct {
			OK bool `json:"ok"`
		} `json:"catalog_validate"`
		ConsumerStrict struct {
			OK bool `json:"ok"`
		} `json:"consumer_strict"`
		SolutionCount int `json:"solution_count"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &chk); err != nil {
		t.Fatalf("decode check JSON: %v\nstdout: %s", err, stdout.String())
	}
	if !chk.OK || !chk.CatalogValidate.OK || !chk.ConsumerStrict.OK || chk.SolutionCount < 100 {
		t.Fatalf("unexpected check result: %+v\nraw: %s", chk, stdout.String())
	}
	if strings.Contains(stdout.String(), absOfficial) || strings.Contains(stdout.String(), "/Users/") {
		t.Fatalf("check JSON leaked host path: %s", stdout.String())
	}
}

func TestUpPrintsLoginURLAndShutdownCleanly(t *testing.T) {
	dataDir := t.TempDir()
	t.Setenv("WEFT_DATA", dataDir)
	t.Setenv("WEFT_ALLOWED_ROOTS", "")

	runCtx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var stdout, stderr bytes.Buffer
	done := make(chan int, 1)
	go func() {
		done <- run(runCtx, []string{"up", "--addr", "127.0.0.1:0", "--no-browser"}, &stdout, &stderr)
	}()

	paths := platform.ResolvePathsFor(dataDir)
	var disc daemon.Discovery
	deadline := time.Now().Add(4 * time.Second)
	for time.Now().Before(deadline) {
		if d, err := daemon.ReadDiscovery(paths.DiscoveryPath); err == nil && d.Endpoint != "" {
			disc = d
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	if disc.Endpoint == "" {
		cancel()
		t.Fatalf("weft up did not publish weftd.json; stderr=%s stdout=%s", stderr.String(), stdout.String())
	}

	resp, err := http.Get(disc.Endpoint + "/api/v1/health")
	if err != nil {
		cancel()
		t.Fatalf("GET health: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		cancel()
		t.Fatalf("GET health status = %d, want 200", resp.StatusCode)
	}

	cancel()
	select {
	case code := <-done:
		if code != 0 {
			t.Fatalf("weft up exit code = %d, want 0; stderr=%s", code, stderr.String())
		}
	case <-time.After(4 * time.Second):
		t.Fatal("weft up did not shut down cleanly on context cancel")
	}

	if !strings.Contains(stdout.String(), "/auth/login?token=") {
		t.Fatalf("expected weft up stdout to include one-time login URL, got: %s", stdout.String())
	}
}

func TestServeRejectsNonLoopbackAddr(t *testing.T) {
	t.Setenv("WEFT_DATA", t.TempDir())

	var stdout, stderr bytes.Buffer
	code := run(context.Background(), []string{"serve", "--addr", "0.0.0.0:18990"}, &stdout, &stderr)
	if code == 0 {
		t.Fatal("expected weft serve --addr 0.0.0.0:18990 to fail")
	}
	if !strings.Contains(stderr.String(), "loopback") {
		t.Fatalf("expected loopback error on stderr, got: %s", stderr.String())
	}
}

func initMinimalGitPromptRepo(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	meta := `{"schema_version":"v1","id":"demo","name":"Demo Repo","default_locale":"en","taxonomy_version":"v1"}` + "\n"
	if err := os.WriteFile(filepath.Join(dir, "repository.json"), []byte(meta), 0o644); err != nil {
		t.Fatalf("write repository.json: %v", err)
	}
	cmds := [][]string{
		{"git", "init"},
		{"git", "config", "user.email", "test@example.com"},
		{"git", "config", "user.name", "Weft Test"},
		{"git", "add", "repository.json"},
		{"git", "commit", "-m", "init"},
	}
	for _, argv := range cmds {
		cmd := exec.Command(argv[0], argv[1:]...)
		cmd.Dir = dir
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git setup %v failed: %v\n%s", argv, err, string(out))
		}
	}
	return dir
}
