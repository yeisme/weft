package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/png"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"testing/fstest"
	"time"

	"github.com/egoist/mygo"
	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/pkg/apitypes"
)

func shortDesktopTmpDir(t *testing.T) string {
	t.Helper()
	base := "/tmp"
	if runtime.GOOS == "windows" {
		base = ""
	}
	dir, err := os.MkdirTemp(base, "weft-desk-*")
	if err != nil {
		t.Fatalf("MkdirTemp: %v", err)
	}
	t.Cleanup(func() { _ = os.RemoveAll(dir) })
	return dir
}

func samplePNGBytes(t *testing.T) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, 4, 4))
	img.SetNRGBA(1, 1, color.NRGBA{R: 120, G: 200, B: 240, A: 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	return buf.Bytes()
}

func TestCSPAndSPAFallback(t *testing.T) {
	files := fstest.MapFS{
		"index.html":    {Data: []byte("<!doctype html><html><body><script>window.__boot=1</script></body></html>")},
		"capsule.html":  {Data: []byte("<!doctype html><html><body>capsule</body></html>")},
		"assets/app.js": {Data: []byte("console.log('ok')")},
	}
	h := newAppHandler(files, "http://127.0.0.1:1", "")

	for _, rawURL := range []string{"mygo://localhost/", "mygo://localhost/vault", "mygo://localhost/capsule.html"} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, rawURL, nil))
		if w.Code != http.StatusOK {
			t.Fatalf("%s: status=%d, want 200", rawURL, w.Code)
		}
		if got := w.Header().Get("X-Content-Type-Options"); got != "nosniff" {
			t.Fatalf("%s: X-Content-Type-Options=%q, want nosniff", rawURL, got)
		}
		csp := w.Header().Get("Content-Security-Policy")
		for _, directive := range []string{
			"default-src 'self'",
			"script-src 'self'",
			"connect-src 'self' http://127.0.0.1:*",
			"img-src 'self' data: blob: http://127.0.0.1:*",
			"media-src 'self' blob: http://127.0.0.1:*",
			"style-src 'self' 'unsafe-inline'",
			"object-src 'none'",
			"base-uri 'self'",
		} {
			if !strings.Contains(csp, directive) {
				t.Fatalf("%s: CSP missing %q; got %q", rawURL, directive, csp)
			}
		}
		if rawURL == "mygo://localhost/" && !strings.Contains(csp, "'sha256-") {
			t.Fatalf("expected inline script sha256 hash in CSP, got %q", csp)
		}
	}

	// Non-localhost mygo:// host must be rejected with 404.
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "mygo://evil.example/", nil))
	if w.Code != http.StatusNotFound {
		t.Fatalf("foreign mygo host status=%d, want 404", w.Code)
	}

	// Path traversal rejected with 400.
	w = httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "mygo://localhost/%2e%2e/secret", nil))
	if w.Code != http.StatusBadRequest {
		t.Fatalf("traversal status=%d, want 400", w.Code)
	}

	// Static JS served with proper MIME & nosniff.
	w = httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "mygo://localhost/assets/app.js", nil))
	if w.Code != http.StatusOK || !strings.Contains(w.Header().Get("Content-Type"), "javascript") {
		t.Fatalf("assets/app.js status=%d ct=%q", w.Code, w.Header().Get("Content-Type"))
	}
}

func TestAPIProxy(t *testing.T) {
	var seenOrigin, seenReferer, seenXFF, seenToken string
	upstreamMux := http.NewServeMux()
	upstreamMux.HandleFunc("GET /api/v1/health", func(w http.ResponseWriter, r *http.Request) {
		seenOrigin = r.Header.Get("Origin")
		seenReferer = r.Header.Get("Referer")
		seenXFF = r.Header.Get("X-Forwarded-For")
		seenToken = r.Header.Get(client.TokenHeaderName)
		w.Header().Set("Server", "leaked-internal-server")
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(apitypes.HealthResponse{
			Version: "0.2.0",
			API:     apitypes.APIVersion,
			Role:    "leader",
			Mode:    "rw",
		})
	})

	// Test proxying over real Unix Domain Socket (on Unix) or loopback HTTP (on Windows).
	var endpoint string
	if runtime.GOOS != "windows" {
		tmpDir := shortDesktopTmpDir(t)
		sockPath := filepath.Join(tmpDir, "weftd.sock")
		ln, err := net.Listen("unix", sockPath)
		if err != nil {
			t.Fatalf("listen unix: %v", err)
		}
		defer ln.Close()
		srv := &http.Server{Handler: upstreamMux, ReadHeaderTimeout: 5 * time.Second}
		go func() { _ = srv.Serve(ln) }()
		defer srv.Close()
		endpoint = "unix://" + sockPath
	} else {
		ts := httptest.NewServer(upstreamMux)
		defer ts.Close()
		endpoint = ts.URL
	}

	h := newAppHandler(fstest.MapFS{"index.html": {Data: []byte("ok")}}, endpoint, "local-daemon-token")
	req := httptest.NewRequest(http.MethodGet, "mygo://localhost/api/v1/health", nil)
	req.Header.Set("Origin", "mygo://localhost")
	req.Header.Set("Referer", "mygo://localhost/vault")
	req.Header.Set("X-Forwarded-For", "198.51.100.9")

	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("proxy status=%d body=%s", w.Code, w.Body.String())
	}
	if seenOrigin != "" || seenReferer != "" || seenXFF != "" {
		t.Fatalf("proxy failed to strip provenance headers: origin=%q referer=%q xff=%q", seenOrigin, seenReferer, seenXFF)
	}
	if seenToken != "local-daemon-token" {
		t.Fatalf("proxy did not inject X-Weft-Token: got %q", seenToken)
	}
	if w.Header().Get("Server") != "" {
		t.Fatalf("proxy leaked Server header: %q", w.Header().Get("Server"))
	}

	// Verify serverState remote switch persists 0600 server.json and probes target.
	cfgDir := shortDesktopTmpDir(t)
	var switchedEP string
	st := newServerState(cfgDir, desktopConfig{dataDir: cfgDir}, func() (string, string) { return endpoint, "tok" }, func(ep, _ string) {
		switchedEP = ep
	})
	choice, err := st.setTarget(context.Background(), serverModeRemote, endpoint, "s101")
	if err != nil || choice.Mode != serverModeRemote || choice.Label != "s101" || switchedEP != endpoint {
		t.Fatalf("serverState.setTarget remote = (%+v, %v, switched=%q)", choice, err, switchedEP)
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(filepath.Join(cfgDir, serverChoiceFile))
		if err != nil || info.Mode().Perm() != 0o600 {
			t.Fatalf("server.json mode = %04o (err=%v), want 0600", info.Mode().Perm(), err)
		}
	}
}

func TestMediaRoute(t *testing.T) {
	pngData := samplePNGBytes(t)
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/v1/vault/assets/ast_01DEMO/content" && r.URL.Query().Get("variant") == "thumb256" {
			w.Header().Set("Content-Type", "image/png")
			w.Header().Set("ETag", `"sha256:abc123"`)
			_, _ = w.Write(pngData)
			return
		}
		http.NotFound(w, r)
	}))
	defer ts.Close()

	h := newAppHandler(fstest.MapFS{"index.html": {Data: []byte("ok")}}, ts.URL, "")

	// 1. Valid thumb256 request returns image with ETag + immutable Cache-Control + nosniff.
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "mygo://localhost/media/ast_01DEMO/thumb256", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("media status=%d body=%s", w.Code, w.Body.String())
	}
	if w.Header().Get("ETag") != `"sha256:abc123"` {
		t.Fatalf("ETag=%q, want \"sha256:abc123\"", w.Header().Get("ETag"))
	}
	if cc := w.Header().Get("Cache-Control"); !strings.Contains(cc, "immutable") || !strings.Contains(cc, "31536000") {
		t.Fatalf("Cache-Control=%q, want immutable 31536000", cc)
	}
	if w.Header().Get("X-Content-Type-Options") != "nosniff" {
		t.Fatalf("X-Content-Type-Options=%q", w.Header().Get("X-Content-Type-Options"))
	}
	if !bytes.Equal(w.Body.Bytes(), pngData) {
		t.Fatalf("media body mismatch")
	}

	// 2. If-None-Match returns 304 Not Modified.
	req304 := httptest.NewRequest(http.MethodGet, "mygo://localhost/media/ast_01DEMO/thumb256", nil)
	req304.Header.Set("If-None-Match", `"sha256:abc123"`)
	w304 := httptest.NewRecorder()
	h.ServeHTTP(w304, req304)
	if w304.Code != http.StatusNotModified {
		t.Fatalf("If-None-Match status=%d, want 304", w304.Code)
	}

	// 3. Disallowed variant ("original") is rejected (Channel 2 handles originals/videos).
	wBad := httptest.NewRecorder()
	h.ServeHTTP(wBad, httptest.NewRequest(http.MethodGet, "mygo://localhost/media/ast_01DEMO/original", nil))
	if wBad.Code != http.StatusBadRequest {
		t.Fatalf("original variant on /media status=%d, want 400", wBad.Code)
	}
}

// TestBindMethodsRequireTrustedCtx iterates EVERY exported method on *Host via
// reflection, asserting:
//  1. Exactly the 11 vetted native methods are exported.
//  2. First parameter is context.Context and last return value is error.
//  3. Calling each method with an untrusted context.Background() returns "forbidden".
func TestBindMethodsRequireTrustedCtx(t *testing.T) {
	expectedMethods := map[string]bool{
		"Capabilities":          true,
		"PickRepository":        true,
		"ImportFiles":           true,
		"PasteClipboardToVault": true,
		"CopyText":              true,
		"CopyAsset":             true,
		"DragAssetOut":          true,
		"RevealAsset":           true,
		"OpenExternal":          true,
		"ToggleCapsule":         true,
		"OpenMain":              true,
	}

	// Use default real trustedCall authorizer (and also verify zero-value &Host{} fails closed!).
	for _, hostCase := range []struct {
		name string
		h    *Host
	}{
		{name: "real-trustedCall", h: newHost(t.TempDir(), "", nil)},
		{name: "zero-value-fail-closed", h: &Host{}},
	} {
		t.Run(hostCase.name, func(t *testing.T) {
			hv := reflect.ValueOf(hostCase.h)
			ht := hv.Type()
			if ht.NumMethod() != len(expectedMethods) {
				t.Fatalf("*Host exports %d methods, want exactly %d", ht.NumMethod(), len(expectedMethods))
			}

			ctxType := reflect.TypeOf((*context.Context)(nil)).Elem()
			errType := reflect.TypeOf((*error)(nil)).Elem()

			for i := 0; i < ht.NumMethod(); i++ {
				m := ht.Method(i)
				if !expectedMethods[m.Name] {
					t.Errorf("unexpected exported method on *Host: %s", m.Name)
				}
				ft := m.Type
				// ft.In(0) is receiver *Host; ft.In(1) MUST be context.Context.
				if ft.NumIn() < 2 || ft.In(1) != ctxType {
					t.Fatalf("Host.%s must take context.Context as its first argument", m.Name)
				}
				if ft.NumOut() == 0 || !ft.Out(ft.NumOut()-1).Implements(errType) {
					t.Fatalf("Host.%s must return error as its final return value", m.Name)
				}

				args := make([]reflect.Value, ft.NumIn()-1)
				args[0] = reflect.ValueOf(context.Background())
				for j := 2; j < ft.NumIn(); j++ {
					args[j-1] = reflect.Zero(ft.In(j))
				}

				outs := hv.Method(i).Call(args)
				errVal := outs[len(outs)-1].Interface()
				err, _ := errVal.(error)
				if err == nil || !strings.Contains(strings.ToLower(err.Error()), "forbidden") {
					t.Fatalf("Host.%s with untrusted ctx returned err=%v, want forbidden", m.Name, err)
				}
			}
		})
	}
}

type fakeDaemonForHost struct {
	pngBytes []byte
	sha      string
}

func (f *fakeDaemonForHost) RegisterRepoByPath(_ context.Context, req client.RegisterRepoByPathRequest) (apitypes.RepoDTO, error) {
	id := req.ID
	if id == "" {
		id = "picked-repo"
	}
	return apitypes.RepoDTO{ID: id, DisplayLabel: req.DisplayLabel}, nil
}

func (f *fakeDaemonForHost) IngestAsset(_ context.Context, r io.Reader, _ string, opts client.IngestAssetOptions) (apitypes.IngestAssetResponse, error) {
	_, _ = io.Copy(io.Discard, r)
	return apitypes.IngestAssetResponse{
		Asset: apitypes.AssetDTO{
			ID:          "ast_01INGESTED",
			BlobSHA256:  f.sha,
			Kind:        "reference",
			Title:       "ingested",
			Rights:      "user-private",
			Sensitivity: "normal",
			QAStatus:    "pending",
			SourceLabel: opts.SourceLabel,
			ThumbURL:    "/media/ast_01INGESTED/thumb256",
			Revision:    1,
			ETag:        `W/"1"`,
		},
	}, nil
}

func (f *fakeDaemonForHost) GetAsset(_ context.Context, assetID string) (apitypes.AssetDTO, string, error) {
	return apitypes.AssetDTO{
		ID:         assetID,
		BlobSHA256: f.sha,
		Revision:   1,
		ETag:       `W/"1"`,
	}, `W/"1"`, nil
}

func (f *fakeDaemonForHost) OpenAssetContent(_ context.Context, _ string, _ string) (*client.AssetContentStream, error) {
	return &client.AssetContentStream{
		Body:        io.NopCloser(bytes.NewReader(f.pngBytes)),
		ContentType: "image/png",
		ETag:        `"sha256:test"`,
	}, nil
}

type fakeClipboard struct {
	files       []string
	png         []byte
	writtenText string
	writtenPNG  []byte
}

func (f *fakeClipboard) ReadFiles() ([]string, error) { return f.files, nil }
func (f *fakeClipboard) ReadPNG() ([]byte, error)     { return f.png, nil }
func (f *fakeClipboard) WriteText(t string) error     { f.writtenText = t; return nil }
func (f *fakeClipboard) WritePNG(b []byte) error      { f.writtenPNG = append([]byte(nil), b...); return nil }

// TestBindResultsHaveNoAbsolutePaths verifies via static reflection over ALL
// *Host return struct definitions AND runtime JSON output checks that ZERO
// host filesystem path fields or values ever cross the Bind boundary.
func TestBindResultsHaveNoAbsolutePaths(t *testing.T) {
	// 1. Static reflection check across EVERY exported method's return types.
	ht := reflect.TypeOf(&Host{})
	errType := reflect.TypeOf((*error)(nil)).Elem()
	visited := map[reflect.Type]bool{}

	var checkType func(method string, typ reflect.Type)
	checkType = func(method string, typ reflect.Type) {
		for typ.Kind() == reflect.Pointer || typ.Kind() == reflect.Slice || typ.Kind() == reflect.Array {
			typ = typ.Elem()
		}
		if typ.Kind() == reflect.Map {
			checkType(method, typ.Key())
			checkType(method, typ.Elem())
			return
		}
		if typ.Kind() != reflect.Struct || visited[typ] {
			return
		}
		visited[typ] = true

		for i := 0; i < typ.NumField(); i++ {
			sf := typ.Field(i)
			if !sf.IsExported() {
				continue
			}
			nameLower := strings.ToLower(sf.Name)
			jsonTag := strings.ToLower(strings.Split(sf.Tag.Get("json"), ",")[0])
			for _, forbidden := range []string{"path", "root_dir", "rootdir", "local_dir", "localdir", "abspath", "filepath", "workdir"} {
				if strings.Contains(nameLower, forbidden) || strings.Contains(jsonTag, forbidden) {
					t.Errorf("Host.%s return type %s contains forbidden path-like field %s (json:%q)", method, typ.Name(), sf.Name, jsonTag)
				}
			}
			checkType(method, sf.Type)
		}
	}

	for i := 0; i < ht.NumMethod(); i++ {
		m := ht.Method(i)
		for o := 0; o < m.Type.NumOut(); o++ {
			outType := m.Type.Out(o)
			if outType.Implements(errType) {
				continue
			}
			checkType(m.Name, outType)
		}
	}

	// 2. Runtime JSON check across concrete invocations using real temp files/dirs.
	tmpDir := t.TempDir()
	repoDir := filepath.Join(tmpDir, "secret-user-repo")
	if err := os.MkdirAll(repoDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(repoDir, "repository.json"), []byte(`{"id":"official","name":"Official Repo"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	imgPath := filepath.Join(tmpDir, "hero.png")
	pngData := samplePNGBytes(t)
	if err := os.WriteFile(imgPath, pngData, 0o644); err != nil {
		t.Fatal(err)
	}

	sha := strings.Repeat("a", 64)
	h := &Host{
		dataDir:    tmpDir,
		authorizer: func(context.Context, pageScope) bool { return true },
		daemon:     &fakeDaemonForHost{pngBytes: pngData, sha: sha},
		clipboard:  &fakeClipboard{png: pngData},
		openDialog: func(_ context.Context, opts mygo.OpenDialogOptions) ([]string, error) {
			if opts.Directory {
				return []string{repoDir}, nil
			}
			return []string{imgPath}, nil
		},
		capsule: &capsuleController{},
	}

	ctx := context.Background()
	grant, err := h.PickRepository(ctx)
	if err != nil || grant == nil || grant.RepoID != "official" {
		t.Fatalf("PickRepository = (%+v, %v)", grant, err)
	}
	jobRef, err := h.ImportFiles(ctx, ImportOptions{Kind: "slot", Slot: "head_core"})
	if err != nil || jobRef == nil || jobRef.Imported != 1 || jobRef.Progress != 1.0 || jobRef.CreatedAt.IsZero() {
		t.Fatalf("ImportFiles = (%+v, %v), want imported=1 progress=1.0 non-zero created_at", jobRef, err)
	}
	pasted, err := h.PasteClipboardToVault(ctx)
	if err != nil || pasted == nil || pasted.Asset.ID != "ast_01INGESTED" {
		t.Fatalf("PasteClipboardToVault = (%+v, %v)", pasted, err)
	}
	caps, err := h.Capabilities(ctx)
	if err != nil || caps.DragOut {
		t.Fatalf("Capabilities = (%+v, %v), want DragOut=false", caps, err)
	}

	for name, val := range map[string]any{
		"Capabilities":          caps,
		"PickRepository":        grant,
		"ImportFiles":           jobRef,
		"PasteClipboardToVault": pasted,
	} {
		raw, err := json.Marshal(val)
		if err != nil {
			t.Fatalf("marshal %s: %v", name, err)
		}
		s := string(raw)
		for _, leak := range []string{tmpDir, repoDir, imgPath, "/Users/", "/tmp/", `C:\`, "secret-user-repo"} {
			if strings.Contains(s, leak) {
				t.Fatalf("Host.%s leaked host path fragment %q in JSON: %s", name, leak, s)
			}
		}
	}
}

func TestCapsuleLeastPrivilege(t *testing.T) {
	const mainURL = "mygo://localhost/"
	const capsuleURL = "mygo://localhost/capsule.html"

	type pageURLKey struct{}
	withPageURL := func(raw string) context.Context {
		return context.WithValue(context.Background(), pageURLKey{}, raw)
	}

	tmpDir := t.TempDir()
	sha := strings.Repeat("b", 64)
	blobPath := filepath.Join(tmpDir, "vault", "objects", "sha256", sha[:2], sha[2:4], sha)
	if err := os.MkdirAll(filepath.Dir(blobPath), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(blobPath, []byte("blob"), 0o444); err != nil {
		t.Fatal(err)
	}

	pngData := samplePNGBytes(t)
	cb := &fakeClipboard{png: pngData}
	var revealedPath, openedExternal, handedOffRoute string
	var showedInactive atomic.Bool

	h := &Host{
		dataDir: tmpDir,
		authorizer: func(ctx context.Context, scope pageScope) bool {
			raw, _ := ctx.Value(pageURLKey{}).(string)
			return trustedCallURL(raw, "", scope)
		},
		daemon:    &fakeDaemonForHost{pngBytes: pngData, sha: sha},
		clipboard: cb,
		openDialog: func(_ context.Context, _ mygo.OpenDialogOptions) ([]string, error) {
			return nil, nil
		},
		revealFile:   func(p string) error { revealedPath = p; return nil },
		openExternal: func(u string) error { openedExternal = u; return nil },
		capsule: &capsuleController{
			show: func() { showedInactive.Store(true) },
			hide: func() {},
		},
		focusMain: func(route string) error { handedOffRoute = route; return nil },
	}

	capCtx := withPageURL(capsuleURL)
	mainCtx := withPageURL(mainURL)

	// Capsule MUST be forbidden from privileged main-only operations!
	if _, err := h.PickRepository(capCtx); !errors.Is(err, errForbidden) {
		t.Fatalf("Capsule PickRepository err=%v, want forbidden", err)
	}
	if _, err := h.ImportFiles(capCtx, ImportOptions{}); !errors.Is(err, errForbidden) {
		t.Fatalf("Capsule ImportFiles err=%v, want forbidden", err)
	}
	if err := h.RevealAsset(capCtx, "ast_01DEMO"); !errors.Is(err, errForbidden) {
		t.Fatalf("Capsule RevealAsset err=%v, want forbidden", err)
	}
	if err := h.OpenExternal(capCtx, "https://example.com"); !errors.Is(err, errForbidden) {
		t.Fatalf("Capsule OpenExternal err=%v, want forbidden", err)
	}

	// Capsule MUST be allowed to call the 7 safe capsule methods.
	if caps, err := h.Capabilities(capCtx); err != nil || !caps.Capsule || caps.DragOut {
		t.Fatalf("Capsule Capabilities = (%+v, %v)", caps, err)
	}
	if _, err := h.PasteClipboardToVault(capCtx); err != nil {
		t.Fatalf("Capsule PasteClipboardToVault err=%v", err)
	}
	if err := h.CopyText(capCtx, "promptrepo://official/image/hero@1.0.0?role=main&locale=en"); err != nil || cb.writtenText == "" {
		t.Fatalf("Capsule CopyText err=%v", err)
	}
	if err := h.CopyAsset(capCtx, "ast_01DEMO"); err != nil || !bytes.HasPrefix(cb.writtenPNG, pngMagic) {
		t.Fatalf("Capsule CopyAsset err=%v len=%d", err, len(cb.writtenPNG))
	}
	if err := h.DragAssetOut(capCtx, "ast_01DEMO"); !errors.Is(err, errUnsupportedInWebView) {
		t.Fatalf("Capsule DragAssetOut err=%v, want unsupported_in_webview", err)
	}
	if vis, err := h.ToggleCapsule(capCtx); err != nil || !vis || !showedInactive.Load() {
		t.Fatalf("Capsule ToggleCapsule = (%v, %v, showedInactive=%v)", vis, err, showedInactive.Load())
	}
	if err := h.OpenMain(capCtx, "/vault?slot=head_core"); err != nil || handedOffRoute != "/vault?slot=head_core" {
		t.Fatalf("Capsule OpenMain err=%v route=%q", err, handedOffRoute)
	}
	// OpenMain rejects protocol-relative / unsafe routes.
	for _, bad := range []string{"//evil.example", "https://evil.example", `/bad\path`, "/bad\x00path"} {
		if err := h.OpenMain(capCtx, bad); err == nil {
			t.Fatalf("OpenMain accepted unsafe route %q", bad)
		}
	}

	// Main window IS permitted to call RevealAsset & OpenExternal (https only).
	if err := h.RevealAsset(mainCtx, "ast_01DEMO"); err != nil || revealedPath == "" {
		t.Fatalf("Main RevealAsset err=%v revealed=%q", err, revealedPath)
	}
	if err := h.OpenExternal(mainCtx, "https://github.com/yeisme/weft"); err != nil || openedExternal != "https://github.com/yeisme/weft" {
		t.Fatalf("Main OpenExternal https err=%v opened=%q", err, openedExternal)
	}
	for _, badURL := range []string{"http://example.com", "file:///etc/passwd", "javascript:alert(1)", "https://user:pass@example.com"} {
		if err := h.OpenExternal(mainCtx, badURL); err == nil {
			t.Fatalf("OpenExternal accepted disallowed URL %q", badURL)
		}
	}

	// Verify Tray tooltip format contains ONLY anonymous counts (zero paths) and PNG icon is valid 32x32.
	if tip := formatTrayTooltip(TrayStatus{}); tip != "Weft · Idle" {
		t.Fatalf("idle tray tooltip = %q", tip)
	}
	tip := formatTrayTooltip(TrayStatus{Validating: 2, IngestDone: 3, IngestTotal: 10, Conflicts: 1})
	if tip != "Weft · 校验中 2 · 入库 3/10 · 冲突 1" {
		t.Fatalf("active tray tooltip = %q", tip)
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(weftTrayIconPNG()))
	if err != nil || cfg.Width != 32 || cfg.Height != 32 {
		t.Fatalf("tray icon PNG config = (%+v, %v), want 32x32", cfg, err)
	}

	// Verify Capsule window options & shortcut regex + graceful fallback.
	winOpts := capsuleWindowOptions("", false)
	if winOpts.Width != 360 || winOpts.Height != 64 || winOpts.MaxHeight != 420 || !winOpts.Frameless || !winOpts.AlwaysOnTop || !winOpts.SkipTaskbar || !winOpts.DisableResize || !winOpts.Hidden {
		t.Fatalf("unexpected capsule window options: %+v", winOpts)
	}
	if !isValidAccelerator("CmdOrCtrl+Shift+W") || isValidAccelerator("rm -rf /") {
		t.Fatal("accelerator validation failed")
	}
	if registerGlobalShortcut("CmdOrCtrl+Shift+W", func() {}, func(string, func()) error { return errors.New("conflict") }) {
		t.Fatal("expected graceful false return on global shortcut conflict")
	}
}

func TestAttachOrSpawnFakeSpawner(t *testing.T) {
	dataDir := shortDesktopTmpDir(t)
	runDir := filepath.Join(dataDir, "run")
	if err := os.MkdirAll(runDir, 0o700); err != nil {
		t.Fatal(err)
	}

	var spawnedReq DaemonSpawnRequest
	var spawnCount atomic.Int32

	attached, err := AttachOrSpawn(context.Background(), AttachConfig{
		DataDir:          dataDir,
		ClientVersion:    "0.2.0",
		BinaryPath:       "/bundled/weft",
		ReadinessTimeout: 3 * time.Second,
		Getenv:           func(string) string { return "" },
		Spawner: func(_ context.Context, req DaemonSpawnRequest) error {
			spawnCount.Add(1)
			spawnedReq = req
			go func() {
				time.Sleep(25 * time.Millisecond)
				mux := http.NewServeMux()
				mux.HandleFunc("GET /api/v1/health", func(w http.ResponseWriter, _ *http.Request) {
					_ = json.NewEncoder(w).Encode(apitypes.HealthResponse{
						Version: "0.2.0",
						API:     apitypes.APIVersion,
						Role:    "leader",
						Mode:    "rw",
					})
				})
				var ep string
				if runtime.GOOS != "windows" {
					sockPath := filepath.Join(runDir, "weftd.sock")
					ln, err := net.Listen("unix", sockPath)
					if err != nil {
						return
					}
					srv := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
					go func() { _ = srv.Serve(ln) }()
					t.Cleanup(func() { _ = srv.Close(); _ = ln.Close() })
					ep = "unix://" + sockPath
				} else {
					ts := httptest.NewServer(mux)
					t.Cleanup(ts.Close)
					ep = ts.URL
				}
				raw, _ := json.Marshal(discoveryRecord{
					PID:       os.Getpid(),
					Version:   "0.2.0",
					API:       apitypes.APIVersion,
					Endpoint:  ep,
					StartedAt: time.Now().UTC(),
				})
				_ = os.WriteFile(filepath.Join(runDir, "weftd.json"), raw, 0o600)
			}()
			return nil
		},
	})
	if err != nil {
		t.Fatalf("AttachOrSpawn failed: %v", err)
	}
	defer attached.Client.CloseIdleConnections()

	if !attached.Spawned || spawnCount.Load() != 1 || attached.Health.Version != "0.2.0" {
		t.Fatalf("unexpected AttachedDaemon: %+v (spawns=%d)", attached, spawnCount.Load())
	}
	if !strings.Contains(strings.Join(spawnedReq.Args, " "), "--detach") || !strings.Contains(strings.Join(spawnedReq.Args, " "), "--idle-timeout=15m") {
		t.Fatalf("unexpected spawn args: %v", spawnedReq.Args)
	}

	// Verify bundled binary priority: Contents/Resources/bin/weft beats WEFT_BIN.
	appRoot := t.TempDir()
	macosDir := filepath.Join(appRoot, "Weft.app", "Contents", "MacOS")
	resBinDir := filepath.Join(appRoot, "Weft.app", "Contents", "Resources", "bin")
	if err := os.MkdirAll(macosDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(resBinDir, 0o755); err != nil {
		t.Fatal(err)
	}
	bundledWeft := filepath.Join(resBinDir, "weft")
	if err := os.WriteFile(bundledWeft, []byte("#!/bin/sh\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	gotBin, err := resolveWeftBinaryFrom(
		func() (string, error) { return filepath.Join(macosDir, "weft-desktop"), nil },
		"darwin",
		func(k string) string {
			if k == "WEFT_BIN" {
				return "/other/weft"
			}
			return ""
		},
	)
	if err != nil || gotBin != bundledWeft {
		t.Fatalf("resolveWeftBinaryFrom = (%q, %v), want bundled %q", gotBin, err, bundledWeft)
	}
}

func TestDesktopMediaProxyAgainstLiveUDSDaemon(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("live UDS desktop proxy integration test runs on unix")
	}

	repoRoot, err := filepath.Abs("..")
	if err != nil {
		t.Fatalf("resolve repo root: %v", err)
	}
	binDir := shortDesktopTmpDir(t)
	weftBin := filepath.Join(binDir, "weft")
	buildCmd := exec.Command("go", "build", "-o", weftBin, "./cmd/weft")
	buildCmd.Dir = repoRoot
	buildCmd.Env = append(os.Environ(), "CGO_ENABLED=0", "GOPRIVATE=github.com/yeisme/*")
	if out, err := buildCmd.CombinedOutput(); err != nil {
		t.Fatalf("go build ./cmd/weft failed: %v\n%s", err, string(out))
	}

	dataDir := shortDesktopTmpDir(t)
	daemonCtx, daemonCancel := context.WithCancel(context.Background())
	defer daemonCancel()

	var daemonLogs bytes.Buffer
	daemonCmd := exec.CommandContext(daemonCtx, weftBin, "serve", "--uds")
	daemonCmd.Env = append(os.Environ(), "WEFT_DATA="+dataDir, "WEFT_ALLOWED_ROOTS=")
	daemonCmd.Stdout = &daemonLogs
	daemonCmd.Stderr = &daemonLogs
	if err := daemonCmd.Start(); err != nil {
		t.Fatalf("start live weft serve --uds: %v", err)
	}
	defer func() {
		daemonCancel()
		_ = daemonCmd.Wait()
	}()

	// Poll discovery file & health probe until live UDS daemon is ready.
	var ep, tok string
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		ep, tok = resolveDaemonTarget(dataDir, "", func(string) string { return "" })
		if cli, health, ok := probeDaemon(context.Background(), ep, tok, 300*time.Millisecond); ok && health.Role == "leader" {
			cli.CloseIdleConnections()
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	if !strings.HasPrefix(ep, "unix://") {
		t.Fatalf("expected live unix:// endpoint, got %q (logs=%s)", ep, daemonLogs.String())
	}

	cli, err := client.New(client.Options{Endpoint: ep, Token: tok})
	if err != nil {
		t.Fatalf("client.New: %v", err)
	}
	defer cli.CloseIdleConnections()

	// 1. Ingest a real PNG over UDS.
	pngBytes := samplePNGBytes(t)
	ing, err := cli.IngestAsset(context.Background(), bytes.NewReader(pngBytes), "live_hero.png", client.IngestAssetOptions{
		Kind:        "slot",
		Slot:        "head_core",
		Title:       "Live Hero",
		SourceLabel: "desktop",
	})
	if err != nil {
		t.Fatalf("client.IngestAsset against live UDS daemon: %v", err)
	}

	// 2. Wire desktop/handler.go appHandler against the live UDS daemon.
	h := newAppHandler(fstest.MapFS{"index.html": {Data: []byte("ok")}}, ep, tok)

	// 2a. Proxied GET /api/v1/health returns live leader health with active_jobs.
	hw := httptest.NewRecorder()
	h.ServeHTTP(hw, httptest.NewRequest(http.MethodGet, "mygo://localhost/api/v1/health", nil))
	if hw.Code != http.StatusOK {
		t.Fatalf("proxied /api/v1/health status=%d body=%s", hw.Code, hw.Body.String())
	}
	var healthResp apitypes.HealthResponse
	if err := json.Unmarshal(hw.Body.Bytes(), &healthResp); err != nil {
		t.Fatalf("decode proxied health: %v", err)
	}
	if healthResp.Role != "leader" || healthResp.API != apitypes.APIVersion || healthResp.ActiveJobs != 0 {
		t.Fatalf("unexpected proxied health: %+v", healthResp)
	}

	// 2b. Channel 1 /media/{asset_id}/thumb256 & preview1024 stream live derived PNGs with ETag + immutable + 304.
	mw := httptest.NewRecorder()
	h.ServeHTTP(mw, httptest.NewRequest(http.MethodGet, "mygo://localhost/media/"+ing.Asset.ID+"/thumb256", nil))
	if mw.Code != http.StatusOK {
		t.Fatalf("/media/thumb256 status=%d body=%s", mw.Code, mw.Body.String())
	}
	if mw.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("/media/thumb256 Content-Type=%q, want image/png", mw.Header().Get("Content-Type"))
	}
	if cc := mw.Header().Get("Cache-Control"); !strings.Contains(cc, "immutable") {
		t.Fatalf("/media/thumb256 Cache-Control=%q, want immutable", cc)
	}
	etag := mw.Header().Get("ETag")
	if etag == "" {
		t.Fatal("/media/thumb256 missing ETag")
	}
	if _, err := png.Decode(bytes.NewReader(mw.Body.Bytes())); err != nil {
		t.Fatalf("/media/thumb256 did not return valid PNG bytes: %v", err)
	}

	req304 := httptest.NewRequest(http.MethodGet, "mygo://localhost/media/"+ing.Asset.ID+"/thumb256", nil)
	req304.Header.Set("If-None-Match", etag)
	mw304 := httptest.NewRecorder()
	h.ServeHTTP(mw304, req304)
	if mw304.Code != http.StatusNotModified {
		t.Fatalf("/media/thumb256 If-None-Match status=%d, want 304", mw304.Code)
	}

	pw := httptest.NewRecorder()
	h.ServeHTTP(pw, httptest.NewRequest(http.MethodGet, "mygo://localhost/media/"+ing.Asset.ID+"/preview1024", nil))
	if pw.Code != http.StatusOK {
		t.Fatalf("/media/preview1024 status=%d body=%s", pw.Code, pw.Body.String())
	}

	// 2c. WebView proxy MUST block /api/v1/admin/* with 403 FORBIDDEN_ORIGIN.
	adminReq := httptest.NewRequest(http.MethodPost, "mygo://localhost/api/v1/admin/repos", bytes.NewBufferString(`{"path":"/tmp"}`))
	adminW := httptest.NewRecorder()
	h.ServeHTTP(adminW, adminReq)
	if adminW.Code != http.StatusForbidden {
		t.Fatalf("WebView proxy /api/v1/admin/repos status=%d, want 403", adminW.Code)
	}

	// 2d. Channel 2 RequestMediaCap -> live MediaServer 206 Range streaming.
	capInfo, err := cli.RequestMediaCap(context.Background(), ing.Asset.ID, "original")
	if err != nil {
		t.Fatalf("RequestMediaCap: %v", err)
	}
	rangeReq, _ := http.NewRequest(http.MethodGet, capInfo.URL, nil)
	rangeReq.Header.Set("Origin", "mygo://localhost")
	rangeReq.Header.Set("Range", "bytes=0-15")
	rangeResp, err := http.DefaultClient.Do(rangeReq)
	if err != nil {
		t.Fatalf("MediaServer Range GET: %v", err)
	}
	rangeData, _ := io.ReadAll(rangeResp.Body)
	rangeResp.Body.Close()
	if rangeResp.StatusCode != http.StatusPartialContent || !bytes.Equal(rangeData, pngBytes[:16]) {
		t.Fatalf("MediaServer Range response status=%d got=%x want=%x", rangeResp.StatusCode, rangeData, pngBytes[:16])
	}

	// 3. Cleanly drain-stop the live UDS daemon subprocess.
	drainResp, err := cli.AdminDrain(context.Background())
	if err != nil || !drainResp.Draining {
		t.Fatalf("AdminDrain live daemon = (%+v, %v)", drainResp, err)
	}
	waitForDaemonExit(context.Background(), ep, tok, 300*time.Millisecond, 3*time.Second)
}
