package main

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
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
