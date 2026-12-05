package app

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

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
