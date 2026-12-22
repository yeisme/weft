package main

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/internal/watch"
	"github.com/yeisme/weft/pkg/apitypes"
)

func makeTestPNG(t *testing.T, c color.RGBA) []byte {
	t.Helper()
	var buf bytes.Buffer
	img := image.NewRGBA(image.Rect(0, 0, 8, 8))
	img.Set(0, 0, c)
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	return buf.Bytes()
}

func TestCLIClipTextURLClipboardAndScreenshot(t *testing.T) {
	ctx := t.Context()
	dataDir := filepath.Join(t.TempDir(), "weft-data")
	t.Setenv(platform.EnvDataDir, dataDir)

	// 1. `weft clip --help` must exit 0 (used by macOS Shortcuts recipes to detect Wave 3 CLI).
	var out, errBuf bytes.Buffer
	if code := run(ctx, []string{"clip", "--help"}, &out, &errBuf); code != 0 {
		t.Fatalf("weft clip --help -> %d, stderr=%s", code, errBuf.String())
	}

	// Create a named folder to verify --folder name resolution.
	b, err := app.OpenLocal(ctx, dataDir, false)
	if err != nil {
		t.Fatal(err)
	}
	folder, err := b.Vault.Store().CreateCollection(ctx, domain.Collection{Name: "Quick Clips", Kind: domain.CollectionFolder})
	if err != nil {
		t.Fatal(err)
	}
	_ = b.Close()

	// 2. --text with --folder name, --tags, --stage
	out.Reset()
	errBuf.Reset()
	code := run(ctx, []string{"clip", "--text", "Editorial spacing study", "--folder", "Quick Clips", "--tags", "type,grid", "--stage", "curated", "--no-daemon", "--json"}, &out, &errBuf)
	if code != 0 {
		t.Fatalf("weft clip --text -> %d: %s", code, errBuf.String())
	}
	var thoughtResp apitypes.CaptureThoughtResponse
	if err := json.Unmarshal(out.Bytes(), &thoughtResp); err != nil {
		t.Fatalf("unmarshal clip --text: %v\n%s", err, out.String())
	}
	if thoughtResp.Asset.ID == "" || thoughtResp.Asset.Stage != "curated" || len(thoughtResp.Asset.CollectionIDs) != 1 || thoughtResp.Asset.CollectionIDs[0] != folder.ID {
		t.Fatalf("unexpected clip --text asset: %+v", thoughtResp.Asset)
	}

	// 3. --text - reading stdin
	out.Reset()
	errBuf.Reset()
	code = runWithIO(ctx, []string{"clip", "--text", "-", "--no-daemon", "--json"}, strings.NewReader("Piped spark from stdin"), &out, &errBuf)
	if code != 0 {
		t.Fatalf("weft clip --text - -> %d: %s", code, errBuf.String())
	}

	// 4. --clipboard with PNG image (injected hook)
	origClip := clipClipboardFn
	t.Cleanup(func() { clipClipboardFn = origClip })
	clipClipboardFn = func(context.Context) (clipboardPayload, error) {
		return clipboardPayload{ImagePNG: makeTestPNG(t, color.RGBA{180, 60, 30, 255})}, nil
	}
	out.Reset()
	errBuf.Reset()
	if code := run(ctx, []string{"clip", "--clipboard", "--tags", "clipboard", "--folder", folder.ID, "--no-daemon", "--json"}, &out, &errBuf); code != 0 {
		t.Fatalf("weft clip --clipboard (png) -> %d: %s", code, errBuf.String())
	}
	if !strings.Contains(out.String(), `"asset"`) {
		t.Fatalf("expected asset in clipboard png output: %s", out.String())
	}

	// 5. --screenshot capture & cancel (injected hook)
	origShot := clipScreenshotFn
	t.Cleanup(func() { clipScreenshotFn = origShot })
	clipScreenshotFn = func(context.Context) ([]byte, bool, error) {
		return nil, true, nil // user pressed Esc
	}
	out.Reset()
	errBuf.Reset()
	if code := run(ctx, []string{"clip", "--screenshot", "--no-daemon", "--json"}, &out, &errBuf); code != 0 || !strings.Contains(out.String(), `"cancelled": true`) {
		t.Fatalf("cancelled screenshot -> code=%d out=%s err=%s", code, out.String(), errBuf.String())
	}

	clipScreenshotFn = func(context.Context) ([]byte, bool, error) {
		return makeTestPNG(t, color.RGBA{40, 120, 90, 255}), false, nil
	}
	out.Reset()
	errBuf.Reset()
	if code := run(ctx, []string{"clip", "--screenshot", "--tags", "screenshot", "--no-daemon", "--json"}, &out, &errBuf); code != 0 || !strings.Contains(out.String(), `"asset"`) {
		t.Fatalf("captured screenshot -> code=%d out=%s err=%s", code, out.String(), errBuf.String())
	}
}

func TestCLIWatchLifecycleAndRunOnce(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	dataDir := filepath.Join(root, "data")
	watchDir := filepath.Join(root, "drops")
	if err := os.MkdirAll(watchDir, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv(platform.EnvDataDir, dataDir)

	var out, errBuf bytes.Buffer
	// Reject root & WEFT_DATA
	if code := run(ctx, []string{"watch", "add", "/", "--no-daemon"}, &out, &errBuf); code == 0 {
		t.Fatal("expected watch add / to fail")
	}
	if code := run(ctx, []string{"watch", "add", dataDir, "--no-daemon"}, &out, &errBuf); code == 0 {
		t.Fatal("expected watch add WEFT_DATA to fail")
	}

	// Add valid watch folder
	out.Reset()
	errBuf.Reset()
	if code := run(ctx, []string{"watch", "add", watchDir, "--tags", "watch,drop", "--recursive", "--no-daemon", "--json"}, &out, &errBuf); code != 0 {
		t.Fatalf("watch add -> %d: %s", code, errBuf.String())
	}
	var added apitypes.WatchFolderConfigDTO
	if err := json.Unmarshal(out.Bytes(), &added); err != nil {
		t.Fatalf("unmarshal watch add: %v", err)
	}
	if added.ID == "" || !added.Recursive || !added.Enabled {
		t.Fatalf("unexpected watch folder: %+v", added)
	}
	info, err := os.Stat(filepath.Join(dataDir, watch.ConfigFileName))
	if err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Fatalf("watch_folders.json perm = %o, want 0600", info.Mode().Perm())
	}

	// Drop PNG and run --once
	if err := os.WriteFile(filepath.Join(watchDir, "card.png"), makeTestPNG(t, color.RGBA{10, 90, 200, 255}), 0o644); err != nil {
		t.Fatal(err)
	}
	out.Reset()
	errBuf.Reset()
	if code := run(ctx, []string{"watch", "run", "--once", "--json"}, &out, &errBuf); code != 0 {
		t.Fatalf("watch run --once -> %d: %s", code, errBuf.String())
	}
	var scanRes apitypes.WatchScanResultDTO
	_ = json.Unmarshal(out.Bytes(), &scanRes)
	if scanRes.Ingested != 1 {
		t.Fatalf("expected 1 ingested, got %+v", scanRes)
	}

	// Disable / enable / ls / rm
	out.Reset()
	if code := run(ctx, []string{"watch", "disable", added.ID, "--no-daemon", "--json"}, &out, &errBuf); code != 0 || !strings.Contains(out.String(), `"enabled": false`) {
		t.Fatalf("watch disable -> %d out=%s err=%s", code, out.String(), errBuf.String())
	}
	out.Reset()
	if code := run(ctx, []string{"watch", "enable", added.ID, "--no-daemon", "--json"}, &out, &errBuf); code != 0 || !strings.Contains(out.String(), `"enabled": true`) {
		t.Fatalf("watch enable -> %d out=%s err=%s", code, out.String(), errBuf.String())
	}
	out.Reset()
	if code := run(ctx, []string{"watch", "ls", "--no-daemon", "--json"}, &out, &errBuf); code != 0 || !strings.Contains(out.String(), added.ID) {
		t.Fatalf("watch ls -> %d out=%s err=%s", code, out.String(), errBuf.String())
	}
	out.Reset()
	if code := run(ctx, []string{"watch", "rm", added.ID, "--no-daemon", "--json"}, &out, &errBuf); code != 0 {
		t.Fatalf("watch rm -> %d err=%s", code, errBuf.String())
	}
}

func TestCLIOpenDeepLinkAndBrowser(t *testing.T) {
	ctx := t.Context()
	t.Setenv(platform.EnvDataDir, filepath.Join(t.TempDir(), "weft-data"))

	var opened []string
	origOpen := openURLFn
	t.Cleanup(func() { openURLFn = origOpen })
	openURLFn = func(u string) { opened = append(opened, u) }

	var out, errBuf bytes.Buffer
	if code := run(ctx, []string{"open", "ast_01TESTASSET", "--region", "rgn_01TESTREG", "--json"}, &out, &errBuf); code != 0 {
		t.Fatalf("open asset+region -> %d: %s", code, errBuf.String())
	}
	if len(opened) != 1 || opened[0] != "weft://open?asset=ast_01TESTASSET&region=rgn_01TESTREG&route=%2Flibrary" {
		t.Fatalf("unexpected opened deep link: %v", opened)
	}

	out.Reset()
	errBuf.Reset()
	if code := run(ctx, []string{"open", "/sync", "--browser", "--dry-run", "--json"}, &out, &errBuf); code != 0 {
		t.Fatalf("open /sync --browser -> %d: %s", code, errBuf.String())
	}
	if !strings.Contains(out.String(), `"http://127.0.0.1:17788/sync"`) || len(opened) != 1 {
		t.Fatalf("unexpected browser dry-run output: %s opened=%v", out.String(), opened)
	}

	// Reject traversal / unsupported routes
	if code := run(ctx, []string{"open", "/../etc/passwd", "--dry-run"}, &out, &errBuf); code == 0 {
		t.Fatal("expected traversal route to be rejected")
	}
}

func TestCLIClipperInstallHostAndNativeMessagingProtocol(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	dataDir := filepath.Join(root, "data")
	fakeHome := filepath.Join(root, "home")
	if err := os.MkdirAll(fakeHome, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv(platform.EnvDataDir, dataDir)

	origHome := nativeHostHomeDirFn
	t.Cleanup(func() { nativeHostHomeDirFn = origHome })
	nativeHostHomeDirFn = func() (string, error) { return fakeHome, nil }

	var out, errBuf bytes.Buffer
	// Reject wildcard and invalid extension IDs
	for _, badID := range []string{"*", "abc", "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz", "ABCDEFGHIJKLMNOPABCDEFGHIJKLMNOP"} {
		out.Reset()
		errBuf.Reset()
		if code := run(ctx, []string{"clipper", "install-host", "--extension-id", badID}, &out, &errBuf); code == 0 {
			t.Fatalf("expected invalid extension-id %q to fail", badID)
		}
	}

	validExtID := "abcdefghijklmnopabcdefghijklmnop"
	// Dry run writes nothing
	out.Reset()
	errBuf.Reset()
	if code := run(ctx, []string{"clipper", "install-host", "--extension-id", validExtID, "--browser", "all", "--dry-run", "--json"}, &out, &errBuf); code != 0 {
		t.Fatalf("install-host --dry-run -> %d: %s", code, errBuf.String())
	}
	var dryRes nativeHostInstallResult
	if err := json.Unmarshal(out.Bytes(), &dryRes); err != nil {
		t.Fatal(err)
	}
	if !dryRes.DryRun || len(dryRes.ManifestPaths) == 0 || dryRes.Manifest.AllowedOrigins[0] != "chrome-extension://"+validExtID+"/" {
		t.Fatalf("unexpected dry-run result: %+v", dryRes)
	}
	if _, err := os.Stat(dryRes.ManifestPaths[0]); !os.IsNotExist(err) {
		t.Fatalf("dry-run wrote manifest file %s", dryRes.ManifestPaths[0])
	}

	// Real install writes wrapper + manifest
	out.Reset()
	errBuf.Reset()
	if code := run(ctx, []string{"clipper", "install-host", "--extension-id", validExtID, "--browser", "chrome", "--json"}, &out, &errBuf); code != 0 {
		t.Fatalf("install-host -> %d: %s", code, errBuf.String())
	}
	var instRes nativeHostInstallResult
	_ = json.Unmarshal(out.Bytes(), &instRes)
	if _, err := os.Stat(instRes.WrapperPath); err != nil {
		t.Fatalf("missing wrapper script: %v", err)
	}
	rawManifest, err := os.ReadFile(instRes.ManifestPaths[0])
	if err != nil {
		t.Fatalf("read manifest: %v", err)
	}
	if !strings.Contains(string(rawManifest), "chrome-extension://"+validExtID+"/") || strings.Contains(string(rawManifest), "*") {
		t.Fatalf("unexpected manifest content: %s", string(rawManifest))
	}

	// Test Native Messaging 4-byte LE framing: reject >1 MiB frame
	var oversize bytes.Buffer
	_ = binary.Write(&oversize, binary.LittleEndian, uint32(maxNativeHostFrameBytes+1))
	var hostOut bytes.Buffer
	if err := serveNativeMessagingHost(ctx, dataDir, &oversize, &hostOut); err == nil {
		t.Fatal("expected oversized native messaging frame to be rejected")
	}

	// Start a real loopback daemon with a secret master API token and verify native-host returns endpoint ONLY (zero token leakage!)
	masterToken := "master_secret_token_never_leak_via_native_host_0123456789abcdef"
	rt, err := app.StartServer(ctx, app.ServerConfig{
		DataDir:                  dataDir,
		Addr:                     "127.0.0.1:0",
		APIToken:                 masterToken,
		DisableResearchScheduler: true,
	})
	if err != nil {
		t.Fatalf("StartServer: %v", err)
	}
	t.Cleanup(func() { _ = rt.Shutdown(context.Background()) })

	var reqBuf bytes.Buffer
	reqJSON := []byte(`{"action":"discover","client":"weft-clipper"}`)
	_ = binary.Write(&reqBuf, binary.LittleEndian, uint32(len(reqJSON)))
	reqBuf.Write(reqJSON)
	hostOut.Reset()
	if code := runWithIO(ctx, []string{"clipper", "native-host"}, &reqBuf, &hostOut, &errBuf); code != 0 {
		t.Fatalf("weft clipper native-host -> %d: %s", code, errBuf.String())
	}
	var respLen uint32
	if err := binary.Read(&hostOut, binary.LittleEndian, &respLen); err != nil {
		t.Fatalf("read native response length: %v", err)
	}
	respBytes := hostOut.Next(int(respLen))
	if bytes.Contains(respBytes, []byte(masterToken)) || strings.Contains(string(respBytes), "token") {
		t.Fatalf("native-host leaked token info: %s", string(respBytes))
	}
	var nhResp nativeHostResponse
	if err := json.Unmarshal(respBytes, &nhResp); err != nil {
		t.Fatalf("unmarshal native response: %v", err)
	}
	if !nhResp.OK || !nhResp.Running || nhResp.Endpoint != rt.Endpoint() || nhResp.API != apitypes.APIVersion {
		t.Fatalf("unexpected native-host response: %+v (want endpoint=%s)", nhResp, rt.Endpoint())
	}
}

func TestCLIDoctorBundleRedactsAllSecretsAndHostPaths(t *testing.T) {
	ctx := t.Context()
	root := t.TempDir()
	dataDir := filepath.Join(root, "weft-data")
	watchDir := filepath.Join(root, "my-inspo-folder")
	if err := os.MkdirAll(watchDir, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv(platform.EnvDataDir, dataDir)

	// Initialize vault, companion client, watch folder, local_auth_token, and log file containing secrets.
	b, err := app.OpenLocal(ctx, dataDir, false)
	if err != nil {
		t.Fatal(err)
	}
	cmpRawToken := "wft_cmp_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
	cmpClient, err := b.Vault.Store().CreateCompanionClient(ctx, domain.CompanionClient{
		Name:          "Clipper Secret",
		Kind:          domain.CompanionClipper,
		AllowedOrigin: "chrome-extension://abcdefghijklmnopabcdefghijklmnop",
		Scopes:        []domain.CompanionScope{domain.ScopeCapture, domain.ScopeRead},
	}, cmpRawToken)
	if err != nil {
		t.Fatal(err)
	}
	_ = b.Close()

	if _, err := watch.NewConfigStore(dataDir).Add(watch.AddRuleInput{Path: watchDir, Tags: []string{"inspo"}}); err != nil {
		t.Fatal(err)
	}

	localSecret := "local_master_auth_secret_9876543210abcdef9876543210abcdef"
	if err := os.WriteFile(filepath.Join(dataDir, "local_auth_token"), []byte(localSecret+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	homeDir, _ := os.UserHomeDir()
	fakeBearer := "bearer_secret_xyz_99887766"
	fakeOpenAI := "sk-proj-supersecretkey1234567890abcdef"
	fakeGitHub := "ghp_1234567890abcdefghij1234567890"
	fakePEM := "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQ\n-----END PRIVATE KEY-----"
	fakeUserPath := "/Users/alice_private/Documents/secret-brief.md"
	logBody := strings.Join([]string{
		"INFO daemon started at " + dataDir,
		"WARN auth failed X-Weft-Token: " + localSecret,
		"WARN companion header Authorization: Bearer " + fakeBearer,
		"WARN companion token " + cmpRawToken,
		"WARN provider key " + fakeOpenAI + " gh=" + fakeGitHub,
		fakePEM,
		"INFO watched home path " + homeDir + "/Desktop/shot.png and " + fakeUserPath,
	}, "\n")
	if err := os.WriteFile(filepath.Join(dataDir, "logs", "weftd.log"), []byte(logBody), 0o600); err != nil {
		t.Fatal(err)
	}

	bundlePath := filepath.Join(root, "diag-out.zip")
	var out, errBuf bytes.Buffer
	if code := run(ctx, []string{"doctor", "--bundle", "--out", bundlePath, "--json"}, &out, &errBuf); code != 0 {
		t.Fatalf("weft doctor --bundle -> %d: %s", code, errBuf.String())
	}
	var summary apitypes.DiagnosticBundleSummaryDTO
	if err := json.Unmarshal(out.Bytes(), &summary); err != nil {
		t.Fatalf("unmarshal bundle summary: %v\n%s", err, out.String())
	}
	if summary.RedactedFields < 5 || len(summary.IncludedFiles) < 6 {
		t.Fatalf("unexpected bundle summary: %+v", summary)
	}

	zr, err := zip.OpenReader(bundlePath)
	if err != nil {
		t.Fatalf("open bundle zip: %v", err)
	}
	defer zr.Close()

	forbidden := []string{
		localSecret,
		cmpRawToken,
		cmpClient.TokenHash,
		fakeBearer,
		fakeOpenAI,
		fakeGitHub,
		"MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQ",
		"alice_private",
		dataDir,
	}
	if homeDir != "" && homeDir != "/" {
		forbidden = append(forbidden, homeDir)
	}

	seenFiles := map[string]string{}
	for _, f := range zr.File {
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		raw, err := io.ReadAll(rc)
		_ = rc.Close()
		if err != nil {
			t.Fatal(err)
		}
		text := string(raw)
		seenFiles[f.Name] = text
		for _, secret := range forbidden {
			if strings.Contains(text, secret) {
				t.Fatalf("diagnostic bundle entry %s leaked forbidden secret/path %q!\n%s", f.Name, secret, text)
			}
		}
	}

	for _, reqFile := range []string{"summary.json", "doctor.json", "environment.json", "watch_folders.json", "companion_clients.json", "logs/weftd.log"} {
		if _, ok := seenFiles[reqFile]; !ok {
			t.Fatalf("diagnostic bundle missing required file %q (got %v)", reqFile, summary.IncludedFiles)
		}
	}
	if !strings.Contains(seenFiles["logs/weftd.log"], "<HOME>") || !strings.Contains(seenFiles["logs/weftd.log"], "<WEFT_DATA>") {
		t.Fatalf("expected <HOME> and <WEFT_DATA> markers in scrubbed log:\n%s", seenFiles["logs/weftd.log"])
	}
}
