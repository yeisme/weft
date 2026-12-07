package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"flag"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"math"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/daemon"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/pkg/apitypes"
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

func shortCLITmpDir(t *testing.T) string {
	t.Helper()
	base := "/tmp"
	if runtime.GOOS == "windows" {
		base = ""
	}
	dir, err := os.MkdirTemp(base, "weft-cli-*")
	if err != nil {
		t.Fatalf("MkdirTemp: %v", err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	return dir
}

func writeSamplePNGFile(t *testing.T, dir, name string) string {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, 16, 16))
	for y := 2; y < 14; y++ {
		for x := 2; x < 14; x++ {
			img.SetNRGBA(x, y, color.NRGBA{R: 50, G: 180, B: 220, A: 255})
		}
	}
	p := filepath.Join(dir, name)
	f, err := os.Create(p)
	if err != nil {
		t.Fatalf("create sample png: %v", err)
	}
	if err := png.Encode(f, img); err != nil {
		_ = f.Close()
		t.Fatalf("encode sample png: %v", err)
	}
	_ = f.Close()
	return p
}

func TestDaemonAndVaultCLICommandsEndToEnd(t *testing.T) {
	dataDir := shortCLITmpDir(t)
	t.Setenv("WEFT_DATA", dataDir)
	t.Setenv("WEFT_ENDPOINT", "")

	var stdout, stderr bytes.Buffer

	// 1. daemon status when stopped (path-free JSON, clean stderr).
	code := run(context.Background(), []string{"daemon", "status", "--json"}, &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("daemon status (stopped) code=%d stderr=%s", code, stderr.String())
	}
	var st struct {
		Running    bool   `json:"running"`
		Endpoint   string `json:"endpoint"`
		Role       string `json:"role"`
		ActiveJobs int    `json:"active_jobs"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &st); err != nil || st.Running {
		t.Fatalf("unexpected stopped status: err=%v st=%+v raw=%s", err, st, stdout.String())
	}

	// 2. vault list --no-daemon when empty returns clean 0 items.
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"vault", "list", "--no-daemon", "--json"}, &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("vault list empty code=%d stderr=%s", code, stderr.String())
	}
	var emptyList struct {
		Source string `json:"source"`
		Total  int    `json:"total"`
		Items  []any  `json:"items"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &emptyList); err != nil || emptyList.Source != "local" || emptyList.Total != 0 {
		t.Fatalf("unexpected empty vault list: err=%v resp=%+v", err, emptyList)
	}

	// 3. --no-daemon strictly rejects vault ingest and vault gc with DAEMON_REQUIRED.
	imgPath := writeSamplePNGFile(t, t.TempDir(), "hero_shot.png")
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"vault", "ingest", "--no-daemon", "--file", imgPath}, &stdout, &stderr)
	if code == 0 || !strings.Contains(stderr.String(), "DAEMON_REQUIRED") {
		t.Fatalf("expected DAEMON_REQUIRED on vault ingest --no-daemon, code=%d stderr=%s", code, stderr.String())
	}
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"vault", "gc", "--no-daemon"}, &stdout, &stderr)
	if code == 0 || !strings.Contains(stderr.String(), "DAEMON_REQUIRED") {
		t.Fatalf("expected DAEMON_REQUIRED on vault gc --no-daemon, code=%d stderr=%s", code, stderr.String())
	}

	// 4. Start live UDS daemon in-process and exercise daemon status, vault ingest/list/gc, and daemon stop.
	rt, err := app.StartServer(context.Background(), app.ServerConfig{
		UseUDS:       true,
		DataDir:      dataDir,
		DisableWatch: true,
	})
	if err != nil {
		t.Fatalf("StartServer(UseUDS): %v", err)
	}
	waitDone := make(chan error, 1)
	go func() {
		waitDone <- rt.Wait(context.Background())
	}()
	defer func() {
		_ = rt.Shutdown(context.Background())
	}()

	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"daemon", "status", "--json"}, &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("daemon status (running) code=%d stderr=%s", code, stderr.String())
	}
	if strings.Contains(stdout.String(), dataDir) || strings.Contains(stdout.String(), "/Users/") {
		t.Fatalf("daemon status JSON leaked host path: %s", stdout.String())
	}
	if err := json.Unmarshal(stdout.Bytes(), &st); err != nil || !st.Running || st.Role != "leader" {
		t.Fatalf("unexpected running daemon status: err=%v st=%+v", err, st)
	}
	if runtime.GOOS != "windows" && st.Endpoint != "unix-socket" {
		t.Fatalf("expected sanitized unix-socket endpoint, got %q", st.Endpoint)
	}

	// 5. vault ingest via live UDS daemon (path-free JSON).
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{
		"vault", "ingest", "--file", imgPath, "--title", "CLI Hero", "--kind", "slot", "--slot", "head_core", "--json",
	}, &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("vault ingest code=%d stderr=%s stdout=%s", code, stderr.String(), stdout.String())
	}
	if strings.Contains(stdout.String(), imgPath) || strings.Contains(stdout.String(), dataDir) || strings.Contains(stdout.String(), "/Users/") {
		t.Fatalf("vault ingest JSON leaked host path: %s", stdout.String())
	}

	// 6. vault list via daemon AND via --no-daemon read-only local fallback.
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"vault", "list", "--slot", "head_core", "--json"}, &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("vault list (daemon) code=%d stderr=%s", code, stderr.String())
	}
	var daemonList struct {
		Source string `json:"source"`
		Total  int    `json:"total"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &daemonList); err != nil || daemonList.Source != "daemon" || daemonList.Total != 1 {
		t.Fatalf("unexpected daemon vault list: err=%v resp=%+v raw=%s", err, daemonList, stdout.String())
	}

	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"vault", "list", "--no-daemon", "--slot", "head_core", "--json"}, &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("vault list (--no-daemon) code=%d stderr=%s", code, stderr.String())
	}
	var localList struct {
		Source string `json:"source"`
		Total  int    `json:"total"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &localList); err != nil || localList.Source != "local" || localList.Total != 1 {
		t.Fatalf("unexpected local --no-daemon vault list: err=%v resp=%+v raw=%s", err, localList, stdout.String())
	}

	// 7. vault gc via daemon.
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"vault", "gc", "--json"}, &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("vault gc code=%d stderr=%s", code, stderr.String())
	}
	if strings.Contains(stdout.String(), dataDir) || strings.Contains(stdout.String(), "/Users/") {
		t.Fatalf("vault gc JSON leaked host path: %s", stdout.String())
	}

	// 8. daemon stop drains cleanly.
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"daemon", "stop", "--json"}, &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("daemon stop code=%d stderr=%s stdout=%s", code, stderr.String(), stdout.String())
	}
	select {
	case err := <-waitDone:
		if err != nil {
			t.Fatalf("daemon Wait returned error after stop: %v", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for daemon Wait to finish after stop")
	}
}

func TestDetachedServeAndDaemonRestartSubprocess(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("detached UDS subprocess lifecycle test runs on unix")
	}

	binDir := shortCLITmpDir(t)
	weftBin := filepath.Join(binDir, "weft")
	buildCmd := exec.Command("go", "build", "-o", weftBin, ".")
	buildCmd.Env = append(os.Environ(), "CGO_ENABLED=0", "GOPRIVATE=github.com/yeisme/*")
	if out, err := buildCmd.CombinedOutput(); err != nil {
		t.Fatalf("go build ./cmd/weft failed: %v\n%s", err, string(out))
	}

	dataDir := shortCLITmpDir(t)
	env := append(os.Environ(), "WEFT_DATA="+dataDir, "WEFT_ENDPOINT=", "WEFT_BIN="+weftBin)

	runBin := func(args ...string) (string, string) {
		t.Helper()
		cmd := exec.Command(weftBin, args...)
		cmd.Env = env
		var outBuf, errBuf bytes.Buffer
		cmd.Stdout = &outBuf
		cmd.Stderr = &errBuf
		if err := cmd.Run(); err != nil {
			t.Fatalf("weft %v failed: %v\nstdout: %s\nstderr: %s", args, err, outBuf.String(), errBuf.String())
		}
		return outBuf.String(), errBuf.String()
	}

	// Always clean up detached daemon on test exit.
	t.Cleanup(func() {
		cmd := exec.Command(weftBin, "daemon", "stop")
		cmd.Env = env
		_ = cmd.Run()
	})

	// 1. `weft serve --detach --idle-timeout=15m` spawns detached UDS daemon and exits promptly.
	out, errOut := runBin("serve", "--detach", "--idle-timeout=15m")
	if errOut != "" || !strings.Contains(out, "detached") || strings.Contains(out, dataDir) {
		t.Fatalf("unexpected serve --detach output: stdout=%q stderr=%q", out, errOut)
	}

	// 2. `weft daemon status --json` sees running daemon PID1.
	stOut, stErr := runBin("daemon", "status", "--json")
	if stErr != "" {
		t.Fatalf("daemon status stderr=%q", stErr)
	}
	var st1 struct {
		Running bool `json:"running"`
		PID     int  `json:"pid"`
	}
	if err := json.Unmarshal([]byte(stOut), &st1); err != nil || !st1.Running || st1.PID <= 0 {
		t.Fatalf("unexpected status #1: err=%v st=%+v raw=%s", err, st1, stOut)
	}

	// 3. `weft daemon restart --json` cleanly replaces daemon with a new PID2.
	rstOut, rstErr := runBin("daemon", "restart", "--json")
	if rstErr != "" || strings.Contains(rstOut, dataDir) {
		t.Fatalf("daemon restart stderr=%q stdout=%q", rstErr, rstOut)
	}
	var rst struct {
		Restarted bool `json:"restarted"`
		Running   bool `json:"running"`
		PID       int  `json:"pid"`
	}
	if err := json.Unmarshal([]byte(rstOut), &rst); err != nil || !rst.Restarted || !rst.Running || rst.PID <= 0 || rst.PID == st1.PID {
		t.Fatalf("unexpected restart result: err=%v rst=%+v prevPID=%d raw=%s", err, rst, st1.PID, rstOut)
	}

	// 4. `weft daemon stop --json` stops the restarted daemon cleanly.
	stopOut, stopErr := runBin("daemon", "stop", "--json")
	if stopErr != "" || !strings.Contains(stopOut, `"stopped": true`) {
		t.Fatalf("daemon stop stdout=%q stderr=%q", stopOut, stopErr)
	}
}

func TestMCPListToolsMatchesGoldenAndStdioJSONRPCEndToEnd(t *testing.T) {
	dataDir := shortCLITmpDir(t)
	t.Setenv("WEFT_DATA", dataDir)
	t.Setenv("WEFT_ENDPOINT", "")

	// 1. `weft mcp --list-tools --json` MUST match internal/mcpserver/testdata/tools.golden exactly.
	var stdout, stderr bytes.Buffer
	code := runWithIO(context.Background(), []string{"mcp", "--list-tools", "--json"}, strings.NewReader(""), &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("weft mcp --list-tools --json code=%d stderr=%s", code, stderr.String())
	}
	var tools []struct {
		Name string `json:"name"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &tools); err != nil {
		t.Fatalf("decode --list-tools JSON: %v\nstdout=%s", err, stdout.String())
	}
	names := make([]string, len(tools))
	for i, item := range tools {
		names[i] = item.Name
	}
	sort.Strings(names)
	gotGolden := strings.Join(names, "\n") + "\n"
	wantGoldenBytes, err := os.ReadFile(filepath.Join("..", "..", "internal", "mcpserver", "testdata", "tools.golden"))
	if err != nil {
		t.Fatalf("read tools.golden: %v", err)
	}
	if gotGolden != string(wantGoldenBytes) {
		t.Fatalf("--list-tools mismatch vs tools.golden:\ngot:\n%s\nwant:\n%s", gotGolden, string(wantGoldenBytes))
	}

	// Seed one public-eval normal asset + one user-private asset into local Vault.
	imgDir := t.TempDir()
	pubImg := writeSamplePNGFile(t, imgDir, "public_hero.png")
	privImg := writeGradientPNGFile(t, imgDir, "private_ref.png", 10)

	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{
		"vault", "ingest", "--file", pubImg, "--title", "MCP Hero", "--kind", "slot", "--slot", "head_core",
		"--rights", "internal", "--sensitivity", "normal", "--json",
	}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("ingest public asset failed (code=%d): %s", code, stderr.String())
	}
	var ingPub struct {
		Asset struct {
			ID string `json:"id"`
		} `json:"asset"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &ingPub); err != nil || ingPub.Asset.ID == "" {
		t.Fatalf("decode public ingest: err=%v raw=%s", err, stdout.String())
	}

	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{
		"vault", "ingest", "--file", privImg, "--title", "MCP Private", "--kind", "reference",
		"--rights", "user-private", "--sensitivity", "normal", "--json",
	}, &stdout, &stderr)
	if code != 0 {
		t.Fatalf("ingest private asset failed (code=%d): %s", code, stderr.String())
	}

	// 2. Live stdio JSON-RPC WITHOUT --allow-write:
	//    initialize + tools/list + weft_asset_search (returns normal only) + weft_evidence_record (WRITE_DISABLED).
	evDigest := "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	roRequests := strings.Join([]string{
		`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05"}}`,
		`{"jsonrpc":"2.0","id":2,"method":"tools/list"}`,
		`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"weft_asset_search","arguments":{"query":"MCP","limit":10}}}`,
		fmt.Sprintf(`{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"weft_evidence_record","arguments":{"output_asset_id":%q,"solution_ref":"promptrepo://official/image/demo@1.0.0-beta.1","role":"main","locale":"en","template_digest":%q,"variables":{"subject":"hero"}}}}`, ingPub.Asset.ID, evDigest),
	}, "\n") + "\n"

	stdout.Reset()
	stderr.Reset()
	code = runWithIO(context.Background(), []string{"mcp"}, strings.NewReader(roRequests), &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("weft mcp (read-only) code=%d stderr=%s stdout=%s", code, stderr.String(), stdout.String())
	}
	if strings.Contains(stdout.String(), dataDir) || strings.Contains(stdout.String(), imgDir) || strings.Contains(stdout.String(), "/Users/") {
		t.Fatalf("mcp stdio response leaked host path: %s", stdout.String())
	}

	roLines := strings.Split(strings.TrimSpace(stdout.String()), "\n")
	if len(roLines) != 4 {
		t.Fatalf("expected 4 JSON-RPC responses, got %d:\n%s", len(roLines), stdout.String())
	}

	// Verify initialize response.
	if !strings.Contains(roLines[0], `"name":"weft"`) {
		t.Fatalf("unexpected initialize response: %s", roLines[0])
	}
	// Verify tools/list returns exact 14 tools.
	var listResp struct {
		Result struct {
			Tools []struct {
				Name string `json:"name"`
			} `json:"tools"`
		} `json:"result"`
	}
	if err := json.Unmarshal([]byte(roLines[1]), &listResp); err != nil || len(listResp.Result.Tools) != 14 {
		t.Fatalf("unexpected tools/list response: err=%v raw=%s", err, roLines[1])
	}
	// Verify weft_asset_search returns MCP Hero and hides user-private MCP Private.
	if !strings.Contains(roLines[2], `"MCP Hero"`) || strings.Contains(roLines[2], `"MCP Private"`) {
		t.Fatalf("weft_asset_search privacy filtering failed: %s", roLines[2])
	}
	// Verify weft_evidence_record is blocked without --allow-write.
	if !strings.Contains(roLines[3], `"isError":true`) || !strings.Contains(roLines[3], "WRITE_DISABLED") {
		t.Fatalf("expected WRITE_DISABLED without --allow-write, got: %s", roLines[3])
	}

	// 3. Live stdio JSON-RPC WITH --allow-write (attached to a live UDS daemon!).
	rt, err := app.StartServer(context.Background(), app.ServerConfig{
		UseUDS:       true,
		DataDir:      dataDir,
		DisableWatch: true,
	})
	if err != nil {
		t.Fatalf("StartServer(UseUDS for MCP): %v", err)
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = rt.Shutdown(ctx)
	}()

	pngBytes, err := os.ReadFile(pubImg)
	if err != nil {
		t.Fatalf("read pubImg: %v", err)
	}
	rwRequests := strings.Join([]string{
		fmt.Sprintf(`{"jsonrpc":"2.0","id":10,"method":"tools/call","params":{"name":"weft_evidence_record","arguments":{"output_asset_id":%q,"solution_ref":"promptrepo://official/image/demo@1.0.0-beta.1","role":"main","locale":"en","template_digest":%q,"variables":{"subject":"hero","prompt_secret":"top-secret-value"},"provider":"eikona","model":"flux-dev","canonical":true}}}`, ingPub.Asset.ID, evDigest),
		fmt.Sprintf(`{"jsonrpc":"2.0","id":11,"method":"tools/call","params":{"name":"weft_asset_ingest","arguments":{"data_base64":%q,"kind":"slot","slot":"body_core","title":"MCP Base64","rights":"internal","sensitivity":"normal"}}}`, base64.StdEncoding.EncodeToString(pngBytes)),
	}, "\n") + "\n"

	stdout.Reset()
	stderr.Reset()
	code = runWithIO(context.Background(), []string{"mcp", "--allow-write"}, strings.NewReader(rwRequests), &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("weft mcp --allow-write code=%d stderr=%s stdout=%s", code, stderr.String(), stdout.String())
	}
	rwLines := strings.Split(strings.TrimSpace(stdout.String()), "\n")
	if len(rwLines) != 2 {
		t.Fatalf("expected 2 JSON-RPC responses in --allow-write mode, got %d:\n%s", len(rwLines), stdout.String())
	}
	if strings.Contains(rwLines[0], `"isError":true`) || !strings.Contains(rwLines[0], `"weft://evidence/evd_`) {
		t.Fatalf("expected successful weft_evidence_record over live daemon, got: %s", rwLines[0])
	}
	if strings.Contains(rwLines[0], "top-secret-value") {
		t.Fatalf("weft_evidence_record leaked unredacted secret: %s", rwLines[0])
	}
	if strings.Contains(rwLines[1], `"isError":true`) || !strings.Contains(rwLines[1], `"weft://asset/ast_`) {
		t.Fatalf("expected successful weft_asset_ingest over live daemon, got: %s", rwLines[1])
	}

	// Verify audit log under ${WEFT_DATA}/logs/mcp-audit.jsonl contains denied + allowed entries and zero host paths.
	auditPath := filepath.Join(platform.ResolvePathsFor(dataDir).LogsDir, "mcp-audit.jsonl")
	auditRaw, err := os.ReadFile(auditPath)
	if err != nil {
		t.Fatalf("read mcp-audit.jsonl: %v", err)
	}
	auditText := string(auditRaw)
	if !strings.Contains(auditText, `"WRITE_DISABLED"`) || !strings.Contains(auditText, `"action":"allowed"`) {
		t.Fatalf("unexpected mcp-audit.jsonl contents:\n%s", auditText)
	}
	if strings.Contains(auditText, dataDir) || strings.Contains(auditText, "/Users/") || strings.Contains(auditText, "top-secret-value") {
		t.Fatalf("mcp-audit.jsonl leaked host path or secret:\n%s", auditText)
	}
}

func TestVaultKitWeftpackExportImportBlobsDuplicatesAndPushValidation(t *testing.T) {
	dataDir := shortCLITmpDir(t)
	freshDir := shortCLITmpDir(t)
	t.Setenv("WEFT_DATA", dataDir)
	t.Setenv("WEFT_ENDPOINT", "")

	imgDir := t.TempDir()
	img1 := writeGradientPNGFile(t, imgDir, "hero_v1.png", 0)
	img2 := writeGradientPNGFile(t, imgDir, "hero_v2.png", 2) // visually near-identical to hero_v1!
	privImg := writeGradientPNGFile(t, imgDir, "private_only.png", 90)

	ingestAsset := func(filePath, title, rights string) string {
		t.Helper()
		var out, errBuf bytes.Buffer
		code := run(context.Background(), []string{
			"vault", "ingest", "--file", filePath, "--title", title,
			"--kind", "slot", "--slot", "head_core", "--rights", rights, "--sensitivity", "normal", "--json",
		}, &out, &errBuf)
		if code != 0 || errBuf.Len() != 0 {
			t.Fatalf("ingest %s failed (code=%d): stderr=%s", title, code, errBuf.String())
		}
		var resp struct {
			Asset struct {
				ID string `json:"id"`
			} `json:"asset"`
		}
		if err := json.Unmarshal(out.Bytes(), &resp); err != nil || resp.Asset.ID == "" {
			t.Fatalf("decode ingest %s: err=%v raw=%s", title, err, out.String())
		}
		return resp.Asset.ID
	}

	id1 := ingestAsset(img1, "Hero V1", "internal")
	id2 := ingestAsset(img2, "Hero V2", "internal")
	idPriv := ingestAsset(privImg, "Private Asset", "user-private")

	// 1. `weft vault kit create --name demo --asset id1 --asset id2 --asset idPriv --json`
	var stdout, stderr bytes.Buffer
	code := run(context.Background(), []string{
		"vault", "kit", "create", "--name", "demo", "--asset", id1, "--asset", id2, "--asset", idPriv, "--json",
	}, &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("vault kit create failed (code=%d): stderr=%s stdout=%s", code, stderr.String(), stdout.String())
	}
	var kitResp struct {
		ID    string `json:"id"`
		Kind  string `json:"kind"`
		Name  string `json:"name"`
		Items []any  `json:"items"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &kitResp); err != nil || kitResp.Name != "demo" || kitResp.Kind != "subject_kit" || len(kitResp.Items) != 3 {
		t.Fatalf("unexpected vault kit create response: err=%v kit=%+v raw=%s", err, kitResp, stdout.String())
	}

	// 2. `weft vault export --kit demo -o "$TMP/demo.weftpack" --json` (excludes user-private by default!).
	packPath := filepath.Join(t.TempDir(), "demo.weftpack")
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{
		"vault", "export", "--kit", "demo", "-o", packPath, "--json",
	}, &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("vault export failed (code=%d): stderr=%s", code, stderr.String())
	}
	if strings.Contains(stdout.String(), packPath) || strings.Contains(stdout.String(), dataDir) || strings.Contains(stdout.String(), "/Users/") {
		t.Fatalf("vault export JSON leaked host path: %s", stdout.String())
	}
	var expResp struct {
		Schema         string `json:"schema"`
		Kit            string `json:"kit"`
		AssetCount     int    `json:"asset_count"`
		BlobCount      int    `json:"blob_count"`
		SkippedPrivate int    `json:"skipped_private"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &expResp); err != nil || expResp.Schema != "weft.pack.v1" || expResp.AssetCount != 2 || expResp.SkippedPrivate != 1 {
		t.Fatalf("unexpected export result: err=%v exp=%+v raw=%s", err, expResp, stdout.String())
	}

	// 3. `weft vault import "$TMP/demo.weftpack" --dry-run --json` -> conflicts == 0!
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{
		"vault", "import", packPath, "--dry-run", "--json",
	}, &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("vault import --dry-run failed (code=%d): stderr=%s", code, stderr.String())
	}
	if strings.Contains(stdout.String(), packPath) || strings.Contains(stdout.String(), dataDir) || strings.Contains(stdout.String(), "/Users/") {
		t.Fatalf("vault import --dry-run JSON leaked host path: %s", stdout.String())
	}
	var dryResp struct {
		DryRun       bool `json:"dry_run"`
		Conflicts    int  `json:"conflicts"`
		Deduplicated int  `json:"deduplicated"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &dryResp); err != nil || !dryResp.DryRun || dryResp.Conflicts != 0 || dryResp.Deduplicated < 2 {
		t.Fatalf("unexpected dry-run import result: err=%v resp=%+v raw=%s", err, dryResp, stdout.String())
	}

	// 4. Real import into a brand-new Vault (`--data-dir freshDir`), then `--stdin --dry-run`, then `vault blobs`.
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{
		"vault", "import", packPath, "--data-dir", freshDir, "--json",
	}, &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("vault import (fresh) failed (code=%d): stderr=%s", code, stderr.String())
	}
	var impResp struct {
		Imported  int `json:"imported"`
		Conflicts int `json:"conflicts"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &impResp); err != nil || impResp.Imported < 2 || impResp.Conflicts != 0 {
		t.Fatalf("unexpected fresh import result: err=%v resp=%+v raw=%s", err, impResp, stdout.String())
	}

	packBytes, err := os.ReadFile(packPath)
	if err != nil {
		t.Fatalf("read packPath: %v", err)
	}
	stdout.Reset()
	stderr.Reset()
	code = runWithIO(context.Background(), []string{
		"vault", "import", "--stdin", "--dry-run", "--data-dir", freshDir, "--json",
	}, bytes.NewReader(packBytes), &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("vault import --stdin --dry-run failed (code=%d): stderr=%s", code, stderr.String())
	}
	if err := json.Unmarshal(stdout.Bytes(), &dryResp); err != nil || dryResp.Conflicts != 0 || dryResp.Deduplicated < 2 {
		t.Fatalf("unexpected stdin dry-run result: err=%v resp=%+v raw=%s", err, dryResp, stdout.String())
	}

	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"vault", "blobs", "--data-dir", freshDir, "--json"}, &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("vault blobs failed (code=%d): stderr=%s", code, stderr.String())
	}
	var blobsResp struct {
		Blobs []string `json:"blobs"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &blobsResp); err != nil || len(blobsResp.Blobs) != 2 {
		t.Fatalf("unexpected vault blobs result: err=%v resp=%+v raw=%s", err, blobsResp, stdout.String())
	}

	// 5. `weft vault duplicates <id1> --max-dist 8 --json` detects near-duplicate <id2>.
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"vault", "duplicates", id1, "--max-dist", "8", "--json"}, &stdout, &stderr)
	if code != 0 || stderr.Len() != 0 {
		t.Fatalf("vault duplicates failed (code=%d): stderr=%s", code, stderr.String())
	}
	var dupResp struct {
		AssetID string `json:"asset_id"`
		Count   int    `json:"count"`
		Items   []struct {
			AssetID  string `json:"asset_id"`
			Distance int    `json:"distance"`
		} `json:"items"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &dupResp); err != nil || dupResp.Count < 1 {
		t.Fatalf("expected >=1 near-duplicate for %s, got err=%v resp=%+v raw=%s", id1, err, dupResp, stdout.String())
	}
	foundID2 := false
	for _, it := range dupResp.Items {
		if it.AssetID == id2 && it.Distance <= 8 {
			foundID2 = true
		}
	}
	if !foundID2 {
		t.Fatalf("expected %s in near-duplicates list, got %+v", id2, dupResp.Items)
	}

	// 6. `weft vault push` rejects leading-dash SSH host injection cleanly without executing ssh.
	stdout.Reset()
	stderr.Reset()
	code = run(context.Background(), []string{"vault", "push", "-oProxyCommand=evil", "--remote-path", "/srv/weft"}, &stdout, &stderr)
	if code == 0 {
		t.Fatal("expected vault push with leading-dash SSH host to fail")
	}
}

func writeGradientPNGFile(t *testing.T, dir, name string, brightnessShift int) string {
	t.Helper()
	w, h := 64, 64
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			fx := float64(x) / float64(w)
			fy := float64(y) / float64(h)
			v := 35 + 40*fx + 20*fy
			if fx > 0.68 && fy < 0.72 {
				v += 75 * (1 - math.Abs(fy-0.35))
			}
			dx, dy := (fx-0.46)/0.18, (fy-0.36)/0.22
			if dx*dx+dy*dy < 1.0 {
				v = 175 - 55*dx + 25*math.Sin(fx*17)*math.Cos(fy*13)
			}
			if fx > 0.08 && fx < 0.24 && fy > 0.65 && fy < 0.90 {
				v = 215
			}
			v += float64(brightnessShift)
			if v < 0 {
				v = 0
			}
			if v > 255 {
				v = 255
			}
			u := uint8(v)
			img.SetNRGBA(x, y, color.NRGBA{R: u, G: u, B: u, A: 255})
		}
	}
	p := filepath.Join(dir, name)
	f, err := os.Create(p)
	if err != nil {
		t.Fatalf("create gradient png: %v", err)
	}
	if err := png.Encode(f, img); err != nil {
		_ = f.Close()
		t.Fatalf("encode gradient png: %v", err)
	}
	_ = f.Close()
	return p
}

func TestM5UpReusableTokenOptIn(t *testing.T) {
	for _, tc := range []struct {
		env  string
		args []string
		want bool
	}{
		{"", nil, false}, {"true", nil, false}, {"1", nil, true}, {"", []string{"--dev-reusable-token"}, true}, {"1", []string{"--dev-reusable-token=false"}, false},
	} {
		t.Setenv("WEFT_DEV_REUSABLE_TOKEN", tc.env)
		flags := flag.NewFlagSet("up", flag.ContinueOnError)
		enabled := registerDevReusableTokenFlag(flags)
		if err := flags.Parse(tc.args); err != nil {
			t.Fatal(err)
		}
		if *enabled != tc.want {
			t.Errorf("env=%q args=%v: got %t", tc.env, tc.args, *enabled)
		}
	}
}

func TestM7CLIStudioAndStdio(t *testing.T) {
	dir := shortCLITmpDir(t)
	t.Setenv("WEFT_DATA", dir)
	t.Setenv("WEFT_ENDPOINT", "")
	call := func(args ...string) []byte {
		t.Helper()
		var out, errs bytes.Buffer
		if n := runWithIO(t.Context(), args, strings.NewReader(""), &out, &errs); n != 0 || errs.Len() != 0 {
			t.Fatalf("%s: %d %s", args, n, errs.Bytes())
		}
		if !json.Valid(out.Bytes()) {
			t.Fatalf("%s: invalid JSON: %s", args, out.Bytes())
		}
		return out.Bytes()
	}
	first := call("drama", "seed", "--json")
	var seed apitypes.SeedDramaDemoResponse
	if e := json.Unmarshal(first, &seed); e != nil || seed.Project.ID == "" {
		t.Fatal(e, string(first))
	}
	call("drama", "ls", "--json")
	call("drama", "show", seed.Project.ID, "--json")
	dest := filepath.Join(t.TempDir(), "production.md")
	call("drama", "export", seed.Project.ID, "--target", "production_markdown", "-o", dest, "--json")
	b, e := os.ReadFile(dest)
	if e != nil || len(b) < 100 {
		t.Fatal(e)
	}
	call("template", "search", "scene", "--json")
	call("remote", "ls", "--json")
	call("remote", "catalog", "--json")
	for _, client := range []string{"claude", "cursor", "codex", "agy", "json"} {
		call("mcp", "setup", "--client", client, "--json")
	}
	call("mcp", "setup", "--client", "cursor", "--http", "--endpoint", "http://localhost:9999", "--json")
	raw := call("mcp", "call", "weft_drama_get", "--args", fmt.Sprintf(`{"project_id":%q}`, seed.Project.ID), "--json")
	if !bytes.Contains(raw, []byte(seed.Project.ID)) {
		t.Fatal(string(raw))
	}
	var out, errs bytes.Buffer
	frame := `{"jsonrpc":"2.0","id":1,"method":"resources/list"}`
	if n := runWithIO(t.Context(), []string{"mcp"}, strings.NewReader(frame), &out, &errs); n != 0 || !strings.Contains(out.String(), "weft://drama/"+seed.Project.ID) {
		t.Fatal(n, out.String(), errs.String())
	}
}
