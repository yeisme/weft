package app

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/internal/daemon"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/internal/registry"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestParseAllowedRoots(t *testing.T) {
	t.Parallel()

	empty, err := ParseAllowedRoots("", nil)
	if err != nil {
		t.Fatalf("ParseAllowedRoots empty: %v", err)
	}
	if len(empty) != 0 {
		t.Fatalf("expected empty allowed roots by default, got %v", empty)
	}

	dirA := t.TempDir()
	dirB := t.TempDir()
	dirC := t.TempDir()

	got, err := ParseAllowedRoots("env1="+dirA+",env2="+dirB, []string{"env2=" + dirC, "cli1=" + dirA})
	if err != nil {
		t.Fatalf("ParseAllowedRoots valid: %v", err)
	}
	if got["env1"] != filepath.Clean(dirA) {
		t.Fatalf("env1 = %q, want %q", got["env1"], filepath.Clean(dirA))
	}
	if got["env2"] != filepath.Clean(dirC) {
		t.Fatalf("CLI override failed: env2 = %q, want %q", got["env2"], filepath.Clean(dirC))
	}
	if got["cli1"] != filepath.Clean(dirA) {
		t.Fatalf("cli1 = %q, want %q", got["cli1"], filepath.Clean(dirA))
	}

	if _, err := ParseAllowedRoots("", []string{"bad=/"}); err == nil {
		t.Fatal("expected filesystem root '/' to be rejected")
	}
	if _, err := ParseAllowedRoots("=missing-alias", nil); err == nil {
		t.Fatal("expected missing alias to be rejected")
	}
}

func TestValidateLoopbackAddr(t *testing.T) {
	t.Parallel()

	for _, ok := range []string{"127.0.0.1:0", "127.0.0.1:18990", "localhost:8080", "[::1]:0"} {
		if err := ValidateLoopbackAddr(ok); err != nil {
			t.Errorf("ValidateLoopbackAddr(%q) unexpected error: %v", ok, err)
		}
	}
	for _, bad := range []string{"", "0.0.0.0:18990", ":18990", "192.168.1.2:8080", "example.com:80", "127.0.0.1:99999"} {
		if err := ValidateLoopbackAddr(bad); err == nil {
			t.Errorf("ValidateLoopbackAddr(%q) expected error, got nil", bad)
		}
	}
}

func TestStartServerLeaderLockDiscoveryAuthAndDrain(t *testing.T) {
	t.Setenv("WEFT_ALLOWED_ROOTS", "")
	dataDir := t.TempDir()
	tokenOut := filepath.Join(t.TempDir(), "out.token")

	rt, err := StartServer(context.Background(), ServerConfig{
		Addr:         "127.0.0.1:0",
		DataDir:      dataDir,
		EnableUI:     true,
		TokenOutPath: tokenOut,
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

	// Verify hardened ReadHeaderTimeout (S7).
	if rt.HTTPServer().ReadHeaderTimeout != 5*time.Second {
		t.Fatalf("ReadHeaderTimeout = %v, want 5s", rt.HTTPServer().ReadHeaderTimeout)
	}

	// Verify --token-out wrote matching token.
	outTok, err := daemon.ReadTokenFile(tokenOut)
	if err != nil || outTok != rt.APIToken() {
		t.Fatalf("token-out mismatch: err=%v got=%q want=%q", err, outTok, rt.APIToken())
	}

	// Verify second leader fails cleanly with AlreadyRunningError wrapping ErrLockHeld.
	_, err = StartServer(context.Background(), ServerConfig{
		Addr:         "127.0.0.1:0",
		DataDir:      dataDir,
		DisableWatch: true,
	})
	if !errors.Is(err, daemon.ErrLockHeld) {
		t.Fatalf("second StartServer err = %v, want daemon.ErrLockHeld", err)
	}
	var already *AlreadyRunningError
	if !errors.As(err, &already) || !already.HasDiscovery || already.Discovery.Endpoint != rt.Endpoint() {
		t.Fatalf("expected AlreadyRunningError with discovery endpoint %q, got %v", rt.Endpoint(), err)
	}

	// Verify embedded WebUI serves index.html with strict CSP.
	resp, err := http.Get(rt.Endpoint() + "/")
	if err != nil {
		t.Fatalf("GET /: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET / status = %d, want 200", resp.StatusCode)
	}
	if resp.Header.Get("Content-Security-Policy") == "" {
		t.Fatal("GET / missing Content-Security-Policy header")
	}
	if !strings.Contains(string(body), "Weft Studio") {
		t.Fatalf("GET / unexpected body: %s", string(body))
	}

	// Verify one-time browser login URL mints HttpOnly SameSite=Strict cookie and cannot be replayed.
	noRedirect := &http.Client{
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	loginResp, err := noRedirect.Get(rt.LoginURL())
	if err != nil {
		t.Fatalf("GET loginURL: %v", err)
	}
	loginResp.Body.Close()
	if loginResp.StatusCode != http.StatusSeeOther {
		t.Fatalf("first login status = %d, want 303", loginResp.StatusCode)
	}
	if len(loginResp.Cookies()) == 0 || !loginResp.Cookies()[0].HttpOnly {
		t.Fatalf("expected HttpOnly session cookie, got %v", loginResp.Cookies())
	}
	replayResp, err := noRedirect.Get(rt.LoginURL())
	if err != nil {
		t.Fatalf("GET replay loginURL: %v", err)
	}
	replayResp.Body.Close()
	if replayResp.StatusCode != http.StatusForbidden {
		t.Fatalf("replayed one-time login status = %d, want 403", replayResp.StatusCode)
	}

	// Verify cross-origin POST /api/v1/repos is rejected with 403.
	evilReq, _ := http.NewRequest(http.MethodPost, rt.Endpoint()+"/api/v1/repos", bytes.NewBufferString(`{"root_alias":"any"}`))
	evilReq.Header.Set("Origin", "https://evil.example")
	evilReq.Header.Set("Content-Type", "application/json")
	evilReq.Header.Set("X-Weft-Token", rt.APIToken())
	evilResp, err := http.DefaultClient.Do(evilReq)
	if err != nil {
		t.Fatalf("evil POST: %v", err)
	}
	evilResp.Body.Close()
	if evilResp.StatusCode != http.StatusForbidden {
		t.Fatalf("cross-origin POST status = %d, want 403", evilResp.StatusCode)
	}

	// Verify default empty allowlist rejects POST /api/v1/repos (never allows arbitrary roots).
	denyReq, _ := http.NewRequest(http.MethodPost, rt.Endpoint()+"/api/v1/repos", bytes.NewBufferString(`{"root_alias":"anything","rel_subdir":"sub"}`))
	denyReq.Header.Set("Content-Type", "application/json")
	denyReq.Header.Set("X-Weft-Token", rt.APIToken())
	denyResp, err := http.DefaultClient.Do(denyReq)
	if err != nil {
		t.Fatalf("deny POST: %v", err)
	}
	denyBody, _ := io.ReadAll(denyResp.Body)
	denyResp.Body.Close()
	if denyResp.StatusCode != http.StatusForbidden {
		t.Fatalf("unallowlisted POST /api/v1/repos status = %d, want 403 (body=%s)", denyResp.StatusCode, string(denyBody))
	}

	// Verify ConnectLeader discovers the live server and GET /api/v1/dependencies has zero path leaks.
	cli, disc, ok := ConnectLeader(context.Background(), dataDir)
	if !ok || disc.Endpoint != rt.Endpoint() {
		t.Fatalf("ConnectLeader failed: ok=%v disc=%+v", ok, disc)
	}
	deps, err := cli.Dependencies(context.Background())
	if err != nil {
		t.Fatalf("cli.Dependencies: %v", err)
	}
	rawDeps, _ := json.Marshal(deps)
	if strings.Contains(string(rawDeps), "/Users/") || strings.Contains(string(rawDeps), "/home/") {
		t.Fatalf("dependencies leaked host path: %s", string(rawDeps))
	}

	// Verify POST /api/v1/admin/drain triggers clean Wait exit and removes discovery files.
	waitDone := make(chan error, 1)
	go func() {
		waitDone <- rt.Wait(context.Background())
	}()

	drainResp, err := cli.Drain(context.Background())
	if err != nil {
		t.Fatalf("cli.Drain: %v", err)
	}
	if !drainResp.Draining {
		t.Fatalf("expected draining=true, got %+v", drainResp)
	}

	select {
	case err := <-waitDone:
		if err != nil {
			t.Fatalf("rt.Wait returned error after drain: %v", err)
		}
	case <-time.After(4 * time.Second):
		t.Fatal("timed out waiting for server drain shutdown")
	}

	paths := platform.ResolvePathsFor(dataDir)
	if _, err := os.Stat(paths.DiscoveryPath); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("expected weftd.json to be removed after shutdown, stat err = %v", err)
	}
	if daemon.IsLocked(paths.LockPath) {
		t.Fatal("expected weftd.lock to be released after shutdown")
	}
}

func TestStartServerDevUIProxyAndRejectRemote(t *testing.T) {
	t.Setenv("WEFT_ALLOWED_ROOTS", "")
	dataDir := t.TempDir()

	// Reject non-loopback --dev-ui.
	if _, err := StartServer(context.Background(), ServerConfig{
		Addr:         "127.0.0.1:0",
		DataDir:      dataDir,
		EnableUI:     true,
		DevUIURL:     "http://evil.example:5178",
		DisableWatch: true,
	}); err == nil {
		t.Fatal("expected non-loopback --dev-ui to fail")
	}

	// Loopback --dev-ui proxies requests without spawning bun.
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		_, _ = io.WriteString(w, "<html>dev-ui-ok</html>")
	}))
	defer upstream.Close()

	rt, err := StartServer(context.Background(), ServerConfig{
		Addr:         "127.0.0.1:0",
		DataDir:      dataDir,
		EnableUI:     true,
		DevUIURL:     upstream.URL,
		DisableWatch: true,
	})
	if err != nil {
		t.Fatalf("StartServer --dev-ui: %v", err)
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = rt.Shutdown(ctx)
	}()

	resp, err := http.Get(rt.Endpoint() + "/")
	if err != nil {
		t.Fatalf("GET / via dev-ui proxy: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK || !strings.Contains(string(body), "dev-ui-ok") {
		t.Fatalf("unexpected dev-ui proxy response: status=%d body=%q", resp.StatusCode, string(body))
	}

	// Ensure health endpoint still routes to API, not dev proxy.
	hResp, err := http.Get(rt.Endpoint() + "/api/v1/health")
	if err != nil {
		t.Fatalf("GET /api/v1/health: %v", err)
	}
	var health apitypes.HealthResponse
	_ = json.NewDecoder(hResp.Body).Decode(&health)
	hResp.Body.Close()
	if hResp.StatusCode != http.StatusOK || health.API != apitypes.APIVersion {
		t.Fatalf("unexpected health response: status=%d body=%+v", hResp.StatusCode, health)
	}
}

func TestDoctorNoAbsolutePaths(t *testing.T) {
	dataDir := t.TempDir()
	report := Doctor(context.Background(), dataDir, registry.LookupOptions{})
	raw, err := json.Marshal(report)
	if err != nil {
		t.Fatalf("marshal doctor report: %v", err)
	}
	text := string(raw)
	if strings.Contains(text, "/Users/") || strings.Contains(text, "/home/") || strings.Contains(text, dataDir) {
		t.Fatalf("doctor report leaked host path: %s", text)
	}
	if report.Promptrepo == "" {
		t.Fatal("expected promptrepo version to be populated")
	}
	if report.WeftVersion == "" {
		t.Fatal("expected weft version to be populated")
	}
}

func shortTempDataDir(t *testing.T) string {
	t.Helper()
	base := "/tmp"
	if runtime.GOOS == "windows" {
		base = ""
	}
	dir, err := os.MkdirTemp(base, "weft-app-*")
	if err != nil {
		t.Fatalf("MkdirTemp: %v", err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	return dir
}

func sampleAlphaPNGBytes(t *testing.T) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, 32, 32))
	for y := 4; y < 28; y++ {
		for x := 4; x < 28; x++ {
			img.SetNRGBA(x, y, color.NRGBA{R: 220, G: 90, B: 60, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	return buf.Bytes()
}

func TestUDSDaemonVaultMediaServerAndAdminReposEndToEnd(t *testing.T) {
	t.Setenv("WEFT_ALLOWED_ROOTS", "")
	t.Setenv("WEFT_ENDPOINT", "")
	dataDir := shortTempDataDir(t)

	rt, err := StartServer(context.Background(), ServerConfig{
		UseUDS:       true,
		DataDir:      dataDir,
		DisableWatch: true,
	})
	if err != nil {
		t.Fatalf("StartServer(UseUDS): %v", err)
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = rt.Shutdown(ctx)
	}()

	if runtime.GOOS != "windows" {
		if !strings.HasPrefix(rt.Endpoint(), "unix://") {
			t.Fatalf("expected unix:// endpoint on unix, got %q", rt.Endpoint())
		}
		paths := platform.ResolvePathsFor(dataDir)
		runInfo, err := os.Stat(paths.RunDir)
		if err != nil || runInfo.Mode().Perm() != 0o700 {
			t.Fatalf("run dir mode = %04o (err=%v), want 0700", runInfo.Mode().Perm(), err)
		}
		sockInfo, err := os.Stat(paths.SocketPath)
		if err != nil || sockInfo.Mode().Perm() != 0o600 {
			t.Fatalf("socket mode = %04o (err=%v), want 0600", sockInfo.Mode().Perm(), err)
		}
	}

	// 1. ConnectLeader discovers the live UDS daemon and verifies health contract.
	cli, disc, ok := ConnectLeader(context.Background(), dataDir)
	if !ok || disc.Endpoint != rt.Endpoint() {
		t.Fatalf("ConnectLeader failed: ok=%v disc=%+v want=%q", ok, disc, rt.Endpoint())
	}
	defer cli.CloseIdleConnections()

	health, err := cli.Health(context.Background())
	if err != nil {
		t.Fatalf("cli.Health: %v", err)
	}
	if health.Role != "leader" || health.API != apitypes.APIVersion || health.Version != Version || health.ActiveJobs != 0 {
		t.Fatalf("unexpected health response: %+v", health)
	}

	// 2. Stream RGBA PNG ingest via client.IngestAsset (dedupes on repeat).
	pngBytes := sampleAlphaPNGBytes(t)
	ing, err := cli.IngestAsset(context.Background(), bytes.NewReader(pngBytes), "/Users/alice/secret/hero_front.png", client.IngestAssetOptions{
		Kind:        "slot",
		Slot:        "head_core",
		ViewID:      "detail_front",
		Title:       "Hero Front",
		SourceLabel: "desktop",
	})
	if err != nil {
		t.Fatalf("cli.IngestAsset: %v", err)
	}
	if ing.Asset.ID == "" || ing.DedupeHit || ing.Asset.Slot != "head_core" || ing.Asset.SourceLabel != "desktop" {
		t.Fatalf("unexpected ingest response: %+v", ing)
	}

	ing2, err := cli.IngestAsset(context.Background(), bytes.NewReader(pngBytes), "duplicate.png", client.IngestAssetOptions{
		Slot: "head_core",
	})
	if err != nil {
		t.Fatalf("second cli.IngestAsset: %v", err)
	}
	if !ing2.DedupeHit || ing2.Asset.BlobSHA256 != ing.Asset.BlobSHA256 {
		t.Fatalf("expected deduplicated hit with same blob sha, got %+v", ing2)
	}

	// Wait for background analysis worker pool to finish generating derived thumbnails & alpha metrics.
	waitCtx, waitCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer waitCancel()
	if err := rt.Vault().WaitIdle(waitCtx); err != nil {
		t.Fatalf("Vault.WaitIdle: %v", err)
	}

	// 3. client.ListAssets verifies search, slot filter, analysis metrics, and zero host path leaks.
	listed, err := cli.ListAssets(context.Background(), client.ListAssetsOptions{
		Query:  "Hero",
		Slot:   "head_core",
		ViewID: "detail_front",
	})
	if err != nil {
		t.Fatalf("cli.ListAssets: %v", err)
	}
	if listed.Total < 1 || len(listed.Items) < 1 {
		t.Fatalf("expected >= 1 listed asset, got %+v", listed)
	}
	gotAsset := listed.Items[0]
	if gotAsset.Blob == nil || gotAsset.Blob.HasAlpha == nil || !*gotAsset.Blob.HasAlpha {
		t.Fatalf("expected analyzed alpha metadata on asset, got %+v", gotAsset.Blob)
	}
	if gotAsset.Blob.FakeAlphaSuspect == nil || *gotAsset.Blob.FakeAlphaSuspect {
		t.Fatalf("expected fake_alpha_suspect=false for true RGBA PNG, got %+v", gotAsset.Blob.FakeAlphaSuspect)
	}
	rawListed, _ := json.Marshal(listed)
	if strings.Contains(string(rawListed), "/Users/") || strings.Contains(string(rawListed), dataDir) {
		t.Fatalf("ListAssets leaked host path: %s", string(rawListed))
	}

	// 4. Channel 1 streaming over UDS (exact RPC used by desktop/handler.go /media/{id}/thumb256).
	thumbStream, err := cli.OpenAssetContent(context.Background(), ing.Asset.ID, "thumb256")
	if err != nil {
		t.Fatalf("cli.OpenAssetContent(thumb256): %v", err)
	}
	thumbData, err := io.ReadAll(thumbStream.Body)
	_ = thumbStream.Close()
	if err != nil || len(thumbData) == 0 {
		t.Fatalf("read thumb256 stream failed: len=%d err=%v", len(thumbData), err)
	}
	if thumbStream.ContentType != "image/png" || !strings.Contains(thumbStream.CacheControl, "immutable") || thumbStream.ETag == "" {
		t.Fatalf("unexpected thumb256 headers: ct=%q cc=%q etag=%q", thumbStream.ContentType, thumbStream.CacheControl, thumbStream.ETag)
	}

	// 5. Channel 2 capability minting + MediaServer 206 Range streaming with strict Origin checks.
	capInfo, err := cli.RequestMediaCap(context.Background(), ing.Asset.ID, "original")
	if err != nil {
		t.Fatalf("cli.RequestMediaCap: %v", err)
	}
	if capInfo.URL == "" || capInfo.Cap == "" || !strings.HasPrefix(capInfo.URL, "http://127.0.0.1:") {
		t.Fatalf("unexpected media capability: %+v", capInfo)
	}

	rangeReq, _ := http.NewRequest(http.MethodGet, capInfo.URL, nil)
	rangeReq.Header.Set("Origin", "mygo://localhost")
	rangeReq.Header.Set("Range", "bytes=0-15")
	rangeResp, err := http.DefaultClient.Do(rangeReq)
	if err != nil {
		t.Fatalf("GET MediaServer Range: %v", err)
	}
	rangeBody, _ := io.ReadAll(rangeResp.Body)
	rangeResp.Body.Close()
	if rangeResp.StatusCode != http.StatusPartialContent {
		t.Fatalf("MediaServer Range status = %d, want 206 (body=%s)", rangeResp.StatusCode, string(rangeBody))
	}
	if !bytes.Equal(rangeBody, pngBytes[:16]) {
		t.Fatalf("MediaServer 206 Range bytes mismatch: got %x want %x", rangeBody, pngBytes[:16])
	}
	if got := rangeResp.Header.Get("Access-Control-Allow-Origin"); got != "mygo://localhost" {
		t.Fatalf("MediaServer ACAO = %q, want mygo://localhost", got)
	}
	if got := rangeResp.Header.Get("Cache-Control"); got != "no-store" {
		t.Fatalf("MediaServer Cache-Control = %q, want no-store", got)
	}
	if got := rangeResp.Header.Get("X-Content-Type-Options"); got != "nosniff" {
		t.Fatalf("MediaServer nosniff = %q, want nosniff", got)
	}

	// MediaServer must reject untrusted foreign origins with 403.
	evilMediaReq, _ := http.NewRequest(http.MethodGet, capInfo.URL, nil)
	evilMediaReq.Header.Set("Origin", "https://evil.example")
	evilMediaResp, err := http.DefaultClient.Do(evilMediaReq)
	if err != nil {
		t.Fatalf("evil MediaServer GET: %v", err)
	}
	evilMediaResp.Body.Close()
	if evilMediaResp.StatusCode != http.StatusForbidden {
		t.Fatalf("MediaServer foreign origin status = %d, want 403", evilMediaResp.StatusCode)
	}

	// 6. POST /api/v1/admin/repos over UDS validates EvalSymlinks + repository.json and returns path-free RepoDTO,
	// while browser POST /api/v1/repos remains strictly allowlist-gated!
	realRepoDir := filepath.Join(t.TempDir(), "trusted-repo")
	if err := os.MkdirAll(realRepoDir, 0o755); err != nil {
		t.Fatalf("mkdir trusted-repo: %v", err)
	}
	if err := os.WriteFile(filepath.Join(realRepoDir, "repository.json"), []byte(`{"schema_version":"v1","id":"desktop-picked","name":"Desktop Picked","default_locale":"en","taxonomy_version":"v1"}`), 0o644); err != nil {
		t.Fatalf("write repository.json: %v", err)
	}
	linkDir := filepath.Join(t.TempDir(), "repo-symlink")
	if err := os.Symlink(realRepoDir, linkDir); err != nil {
		linkDir = realRepoDir // fallback on platforms restricting symlinks
	}

	regDTO, err := cli.RegisterRepoByPath(context.Background(), client.RegisterRepoByPathRequest{
		Path:         linkDir,
		DisplayLabel: "Picked Repo",
	})
	if err != nil {
		t.Fatalf("cli.RegisterRepoByPath: %v", err)
	}
	if regDTO.ID != "desktop-picked" || regDTO.DisplayLabel != "Picked Repo" {
		t.Fatalf("unexpected RegisterRepoByPath DTO: %+v", regDTO)
	}
	rawReg, _ := json.Marshal(regDTO)
	if strings.Contains(string(rawReg), realRepoDir) || strings.Contains(string(rawReg), linkDir) || strings.Contains(string(rawReg), "/Users/") {
		t.Fatalf("RegisterRepoByPath leaked host path: %s", string(rawReg))
	}

	// Missing repository.json must be rejected cleanly.
	emptyDir := t.TempDir()
	if _, err := cli.RegisterRepoByPath(context.Background(), client.RegisterRepoByPathRequest{Path: emptyDir}); err == nil {
		t.Fatal("expected RegisterRepoByPath on dir without repository.json to fail")
	}

	// Browser POST /api/v1/repos MUST remain strictly allowlist-gated (empty allowlist -> 403 PATH_DENIED).
	if _, err := cli.RegisterRepo(context.Background(), apitypes.RegisterRepoRequest{
		RootAlias: "anything",
		RelSubdir: "sub",
	}); !client.IsCode(err, "PATH_DENIED") {
		t.Fatalf("expected POST /api/v1/repos to remain allowlist-gated (PATH_DENIED), got err=%v", err)
	}

	// 7. POST /api/v1/admin/vault/gc succeeds over UDS with path-free output.
	gcResp, err := cli.VaultGC(context.Background(), DefaultBlobGCRetention)
	if err != nil {
		t.Fatalf("cli.VaultGC: %v", err)
	}
	if gcResp.SweptCount != 0 {
		t.Fatalf("expected 0 swept active blobs, got %+v", gcResp)
	}
}

func TestAdminReposSecurityBoundariesOnLoopbackTCP(t *testing.T) {
	t.Setenv("WEFT_ALLOWED_ROOTS", "")
	dataDir := t.TempDir()

	rt, err := StartServer(context.Background(), ServerConfig{
		Addr:         "127.0.0.1:0",
		DataDir:      dataDir,
		EnableUI:     true,
		DisableWatch: true,
	})
	if err != nil {
		t.Fatalf("StartServer(TCP): %v", err)
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = rt.Shutdown(ctx)
	}()

	repoDir := filepath.Join(t.TempDir(), "tcp-repo")
	if err := os.MkdirAll(repoDir, 0o755); err != nil {
		t.Fatalf("mkdir tcp-repo: %v", err)
	}
	if err := os.WriteFile(filepath.Join(repoDir, "repository.json"), []byte(`{"schema_version":"v1","id":"tcp-admin-repo","name":"TCP Admin Repo","default_locale":"en","taxonomy_version":"v1"}`), 0o644); err != nil {
		t.Fatalf("write repository.json: %v", err)
	}

	// Mint a valid browser session cookie via one-time login URL.
	noRedirect := &http.Client{
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	loginResp, err := noRedirect.Get(rt.LoginURL())
	if err != nil || len(loginResp.Cookies()) == 0 {
		t.Fatalf("login failed: err=%v cookies=%v", err, loginResp.Cookies())
	}
	loginResp.Body.Close()
	sessionCookie := loginResp.Cookies()[0]

	bodyJSON, _ := json.Marshal(client.RegisterRepoByPathRequest{Path: repoDir})

	// 1. Cookie-only browser call to POST /api/v1/admin/repos MUST be rejected (403).
	cookieReq, _ := http.NewRequest(http.MethodPost, rt.Endpoint()+"/api/v1/admin/repos", bytes.NewReader(bodyJSON))
	cookieReq.Header.Set("Content-Type", "application/json")
	cookieReq.AddCookie(sessionCookie)
	cookieResp, err := http.DefaultClient.Do(cookieReq)
	if err != nil {
		t.Fatalf("cookie POST /api/v1/admin/repos: %v", err)
	}
	cookieResp.Body.Close()
	if cookieResp.StatusCode != http.StatusForbidden {
		t.Fatalf("cookie-only admin/repos status = %d, want 403", cookieResp.StatusCode)
	}

	// 2. Request with browser Origin header (even with valid X-Weft-Token) MUST be rejected (403).
	originReq, _ := http.NewRequest(http.MethodPost, rt.Endpoint()+"/api/v1/admin/repos", bytes.NewReader(bodyJSON))
	originReq.Header.Set("Content-Type", "application/json")
	originReq.Header.Set("Origin", rt.Endpoint())
	originReq.Header.Set("X-Weft-Token", rt.APIToken())
	originResp, err := http.DefaultClient.Do(originReq)
	if err != nil {
		t.Fatalf("origin POST /api/v1/admin/repos: %v", err)
	}
	originResp.Body.Close()
	if originResp.StatusCode != http.StatusForbidden {
		t.Fatalf("Origin-bearing admin/repos status = %d, want 403", originResp.StatusCode)
	}

	// 3. Non-browser token-bearing admin call MUST succeed (201) and return path-free RepoDTO.
	cli, err := client.New(client.Options{Endpoint: rt.Endpoint(), Token: rt.APIToken()})
	if err != nil {
		t.Fatalf("client.New: %v", err)
	}
	defer cli.CloseIdleConnections()

	dto, err := cli.RegisterRepoByPath(context.Background(), client.RegisterRepoByPathRequest{Path: repoDir})
	if err != nil {
		t.Fatalf("token-bearing RegisterRepoByPath: %v", err)
	}
	if dto.ID != "tcp-admin-repo" {
		t.Fatalf("unexpected dto: %+v", dto)
	}
}

func TestUDSDaemonIdleTimeoutTracksSSEAndExitsCleanly(t *testing.T) {
	t.Setenv("WEFT_ENDPOINT", "")
	dataDir := shortTempDataDir(t)

	rt, err := StartServer(context.Background(), ServerConfig{
		UseUDS:       true,
		DataDir:      dataDir,
		DisableWatch: true,
		IdleTimeout:  160 * time.Millisecond,
	})
	if err != nil {
		t.Fatalf("StartServer(idle): %v", err)
	}

	waitDone := make(chan error, 1)
	go func() {
		waitDone <- rt.Wait(context.Background())
	}()

	// Hold an SSE stream open longer than IdleTimeout; daemon MUST stay alive.
	baseURL, tr, err := client.NewEndpointTransport(rt.Endpoint())
	if err != nil {
		t.Fatalf("NewEndpointTransport: %v", err)
	}
	sseCtx, sseCancel := context.WithCancel(context.Background())
	sseReq, _ := http.NewRequestWithContext(sseCtx, http.MethodGet, baseURL+"/api/v1/events", nil)
	sseClient := &http.Client{Transport: tr}
	sseResp, err := sseClient.Do(sseReq)
	if err != nil {
		sseCancel()
		t.Fatalf("GET /api/v1/events: %v", err)
	}

	select {
	case err := <-waitDone:
		sseCancel()
		_ = sseResp.Body.Close()
		t.Fatalf("daemon exited prematurely while SSE stream was active (err=%v)", err)
	case <-time.After(260 * time.Millisecond):
	}

	// Closing SSE stream makes daemon completely idle -> exits cleanly after IdleTimeout.
	sseCancel()
	_ = sseResp.Body.Close()
	sseClient.CloseIdleConnections()

	select {
	case err := <-waitDone:
		if err != nil {
			t.Fatalf("Wait after idle timeout returned error: %v", err)
		}
	case <-time.After(3 * time.Second):
		_ = rt.Shutdown(context.Background())
		t.Fatal("timed out waiting for idle daemon shutdown")
	}

	paths := platform.ResolvePathsFor(dataDir)
	if daemon.IsLocked(paths.LockPath) {
		t.Fatal("expected weftd.lock to be released after idle exit")
	}
}
