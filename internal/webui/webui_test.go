package webui_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/yeisme/weft/internal/webui"
)

func TestCSPAndSPAFallback(t *testing.T) {
	// 1. Default embedded placeholder builds and serves cleanly without bun.
	embedded := webui.NewHandler()
	rootRec := httptest.NewRecorder()
	embedded.ServeHTTP(rootRec, httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/", nil))
	if rootRec.Code != http.StatusOK {
		t.Fatalf("GET / embedded status = %d, want 200", rootRec.Code)
	}
	if got := rootRec.Header().Get("Content-Security-Policy"); got != webui.DefaultCSP {
		t.Fatalf("CSP = %q, want %q", got, webui.DefaultCSP)
	}
	if got := rootRec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Fatalf("X-Content-Type-Options = %q, want nosniff", got)
	}
	if !strings.Contains(rootRec.Body.String(), "Weft Studio") && !strings.Contains(rootRec.Body.String(), `<div id="root"></div>`) {
		t.Fatalf("expected embedded Studio shell, got %q", rootRec.Body.String())
	}

	// Hidden .gitkeep must NEVER be served.
	gitkeepRec := httptest.NewRecorder()
	embedded.ServeHTTP(gitkeepRec, httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/.gitkeep", nil))
	if gitkeepRec.Code != http.StatusNotFound {
		t.Fatalf("GET /.gitkeep = %d, want 404", gitkeepRec.Code)
	}

	// 2. SPA fallback + static asset serving over custom FS.
	mockFS := fstest.MapFS{
		"index.html":        {Data: []byte("<!doctype html><html><body>SPA ROOT</body></html>")},
		"assets/main.js":    {Data: []byte("console.log('weft');")},
		"assets/styles.css": {Data: []byte("body { background: #111214; }")},
	}
	h := webui.NewHandlerFromFS(mockFS)

	// SPA deep route falls back to index.html.
	spaRec := httptest.NewRecorder()
	h.ServeHTTP(spaRec, httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/s/official/image/hero-beta/main?mode=prompt", nil))
	if spaRec.Code != http.StatusOK {
		t.Fatalf("SPA deep route status = %d, want 200", spaRec.Code)
	}
	if !strings.Contains(spaRec.Body.String(), "SPA ROOT") {
		t.Fatalf("expected SPA index fallback, got %q", spaRec.Body.String())
	}
	if spaRec.Header().Get("Content-Security-Policy") != webui.DefaultCSP {
		t.Fatalf("missing CSP on SPA route")
	}

	// Static JS asset served with exact MIME type and immutable cache control.
	jsRec := httptest.NewRecorder()
	h.ServeHTTP(jsRec, httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/assets/main.js", nil))
	if jsRec.Code != http.StatusOK {
		t.Fatalf("GET /assets/main.js = %d, want 200", jsRec.Code)
	}
	if ct := jsRec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/javascript") {
		t.Fatalf("JS Content-Type = %q", ct)
	}
	if cc := jsRec.Header().Get("Cache-Control"); !strings.Contains(cc, "immutable") {
		t.Fatalf("expected immutable Cache-Control for /assets/*, got %q", cc)
	}

	// Missing static asset returns 404 (not index.html!).
	missingRec := httptest.NewRecorder()
	h.ServeHTTP(missingRec, httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/assets/missing.js", nil))
	if missingRec.Code != http.StatusNotFound {
		t.Fatalf("GET /assets/missing.js = %d, want 404", missingRec.Code)
	}

	// 3. Dev reverse proxy enforces loopback target and proxies cleanly.
	if _, err := webui.NewDevProxyHandler("https://evil.example:5178"); err == nil {
		t.Fatal("expected NewDevProxyHandler to reject non-loopback target")
	}
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("vite-hmr:" + r.URL.Path))
	}))
	defer upstream.Close()

	devProxy, err := webui.NewDevProxyHandler(upstream.URL)
	if err != nil {
		t.Fatalf("NewDevProxyHandler(%q): %v", upstream.URL, err)
	}
	devRec := httptest.NewRecorder()
	devProxy.ServeHTTP(devRec, httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/src/main.tsx", nil))
	if devRec.Code != http.StatusOK || devRec.Body.String() != "vite-hmr:/src/main.tsx" {
		t.Fatalf("dev proxy unexpected response: code=%d body=%q", devRec.Code, devRec.Body.String())
	}
}

func TestPathTraversalRejected(t *testing.T) {
	h := webui.NewHandler()

	attacks := []string{
		"/../etc/passwd",
		"/assets/../../etc/passwd",
		"/%2e%2e/etc/passwd",
		"/%2E%2E/%2e%2e/secret",
		"/%252e%252e/secret",
		"/assets/%5c..%5csecret",
		"/foo%5cbar",
		"/foo\\bar",
		"/index.html%00.txt",
	}

	for _, attack := range attacks {
		t.Run(attack, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/", nil)
			req.RequestURI = attack
			req.URL.RawPath = attack
			// Also populate Path where applicable.
			if !strings.Contains(attack, "%") {
				req.URL.Path = attack
			}

			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Fatalf("traversal %q status = %d, want 403", attack, rec.Code)
			}
			if rec.Header().Get("X-Content-Type-Options") != "nosniff" {
				t.Fatalf("traversal %q missing nosniff header", attack)
			}
		})
	}
}
