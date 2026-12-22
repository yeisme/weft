package main

import (
	"crypto/sha256"
	"encoding/base64"
	"io"
	"io/fs"
	"net/http"
	"net/http/httputil"
	"net/url"
	"path"
	"regexp"
	"strings"
	"sync"

	"github.com/yeisme/weft/internal/client"
)

var (
	inlineScriptTagRe = regexp.MustCompile(`(?is)<script\b([^>]*)>(.*?)</script>`)
	scriptSrcAttrRe   = regexp.MustCompile(`(?i)\bsrc\s*=`)
	safeAssetIDRe     = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$`)
	extMIME           = map[string]string{
		".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
		".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8",
		".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
		".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".woff": "font/woff",
	}
)

type appHandler struct {
	files    fs.FS
	mu       sync.RWMutex
	endpoint string
	token    string
	target   *url.URL
	proxy    *httputil.ReverseProxy
	daemon   *client.Client
}

func newAppHandler(files fs.FS, endpoint, token string) *appHandler {
	h := &appHandler{files: files}
	if strings.TrimSpace(endpoint) != "" {
		_ = h.setTarget(endpoint, token)
	}
	return h
}

func (h *appHandler) setTarget(endpoint, token string) error {
	baseURL, tr, err := client.NewEndpointTransport(endpoint)
	if err != nil {
		return err
	}
	u, err := url.Parse(baseURL)
	if err != nil {
		return err
	}
	cli, err := client.New(client.Options{Endpoint: endpoint, Token: token, Transport: tr})
	if err != nil {
		return err
	}
	tok := strings.TrimSpace(token)
	proxy := &httputil.ReverseProxy{
		Transport: tr, FlushInterval: -1,
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.SetURL(u)
			for _, k := range []string{"Origin", "Referer", "X-Forwarded-For", "X-Forwarded-Host", "X-Forwarded-Proto", "Forwarded"} {
				pr.Out.Header.Del(k)
			}
			if tok != "" {
				pr.Out.Header.Set(client.TokenHeaderName, tok)
			}
		},
		ModifyResponse: func(resp *http.Response) error {
			resp.Header.Del("Server")
			resp.Header.Del("X-Powered-By")
			resp.Header.Set("X-Content-Type-Options", "nosniff")
			return nil
		},
		ErrorHandler: func(w http.ResponseWriter, _ *http.Request, _ error) {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.WriteHeader(http.StatusBadGateway)
			_, _ = w.Write([]byte(`{"error":{"code":"DAEMON_UNHEALTHY","message":"local daemon unavailable","retryable":true}}`))
		},
	}
	h.mu.Lock()
	h.endpoint, h.token, h.target, h.proxy, h.daemon = endpoint, tok, u, proxy, cli
	h.mu.Unlock()
	return nil
}

func (h *appHandler) snapshot() (*httputil.ReverseProxy, *client.Client) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.proxy, h.daemon
}

func (h *appHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if r.URL.Scheme == "mygo" && r.URL.Host != "localhost" && r.URL.Host != "mygo.localhost" {
		http.NotFound(w, r)
		return
	}
	if r.URL.Path == "/api/v1/admin" || strings.HasPrefix(r.URL.Path, "/api/v1/admin/") {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusForbidden)
		_, _ = w.Write([]byte(`{"error":{"code":"FORBIDDEN_ORIGIN","message":"admin endpoints are not accessible from renderer","retryable":false}}`))
		return
	}
	if r.URL.Path == "/api/v1" || strings.HasPrefix(r.URL.Path, "/api/v1/") {
		if r.Method == http.MethodConnect {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		proxy, _ := h.snapshot()
		if proxy == nil {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = w.Write([]byte(`{"error":{"code":"DAEMON_REQUIRED","message":"daemon not attached","retryable":true}}`))
			return
		}
		// MyGo can supply a body without a length header. ReverseProxy
		// drops zero-length bodies, so mark this stream as unknown length.
		if r.URL.Scheme == "mygo" && r.ContentLength == 0 && r.Body != nil && r.Body != http.NoBody && r.Header.Get("Content-Length") == "" {
			r = r.WithContext(r.Context())
			r.ContentLength = -1
		}
		proxy.ServeHTTP(w, r)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/media/") {
		h.serveMedia(w, r)
		return
	}
	h.serveStatic(w, r)
}

func (h *appHandler) serveMedia(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if hasUnsafeURLPath(r.URL) {
		http.Error(w, "bad media path", http.StatusBadRequest)
		return
	}
	parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/media/"), "/")
	if len(parts) != 2 {
		http.NotFound(w, r)
		return
	}
	assetID, variant := parts[0], parts[1]
	if !safeAssetIDRe.MatchString(assetID) {
		http.Error(w, "invalid asset id", http.StatusBadRequest)
		return
	}
	if variant != "thumb256" && variant != "preview1024" {
		http.Error(w, "unsupported media variant for same-origin channel", http.StatusBadRequest)
		return
	}
	_, cli := h.snapshot()
	if cli == nil {
		http.Error(w, "daemon unavailable", http.StatusServiceUnavailable)
		return
	}
	stream, err := cli.OpenAssetContent(r.Context(), assetID, variant)
	if err != nil {
		if client.IsCode(err, "NOT_FOUND") {
			http.NotFound(w, r)
			return
		}
		http.Error(w, "media fetch failed", http.StatusBadGateway)
		return
	}
	defer func() { _ = stream.Close() }()
	etag := strings.TrimSpace(stream.ETag)
	if etag == "" {
		etag = `W/"media-` + assetID + `-` + variant + `"`
	}
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if inm := strings.TrimSpace(r.Header.Get("If-None-Match")); inm != "" && etagMatch(inm, etag) {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.Header().Set("Content-Type", sanitizeMediaContentType(stream.ContentType))
	w.WriteHeader(http.StatusOK)
	if r.Method != http.MethodHead {
		_, _ = io.Copy(w, stream.Body)
	}
}

func (h *appHandler) serveStatic(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if hasUnsafeURLPath(r.URL) {
		http.Error(w, "bad path", http.StatusBadRequest)
		return
	}
	name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	if name == "." || name == "" {
		name = "index.html"
	}
	data, err := fs.ReadFile(h.files, name)
	servedHTML := strings.EqualFold(path.Ext(name), ".html")
	if err != nil && !strings.Contains(path.Base(name), ".") {
		data, err = fs.ReadFile(h.files, "index.html")
		servedHTML = true
	}
	if err != nil {
		http.NotFound(w, r)
		return
	}
	if servedHTML {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", contentSecurityPolicy(string(data)))
		w.Header().Set("Cache-Control", "no-store")
	} else {
		w.Header().Set("Content-Type", mimeForExt(name))
	}
	w.WriteHeader(http.StatusOK)
	if r.Method != http.MethodHead {
		_, _ = w.Write(data)
	}
}

func contentSecurityPolicy(html string) string {
	var hashes strings.Builder
	for _, m := range inlineScriptTagRe.FindAllStringSubmatch(html, -1) {
		if scriptSrcAttrRe.MatchString(m[1]) || m[2] == "" {
			continue
		}
		norm := strings.ReplaceAll(strings.ReplaceAll(m[2], "\r\n", "\n"), "\r", "\n")
		digest := sha256.Sum256([]byte(norm))
		hashes.WriteString(" 'sha256-" + base64.StdEncoding.EncodeToString(digest[:]) + "'")
	}
	return "default-src 'self'; script-src 'self'" + hashes.String() +
		"; connect-src 'self' http://127.0.0.1:*; img-src 'self' data: blob: http://127.0.0.1:*; " +
		"media-src 'self' blob: http://127.0.0.1:*; frame-src 'self' blob: data: http://127.0.0.1:* https:; " +
		"style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'"
}

func hasUnsafeURLPath(u *url.URL) bool {
	if strings.ContainsAny(u.Path, "\\\x00") {
		return true
	}
	esc := strings.ToLower(u.EscapedPath())
	if strings.Contains(esc, "%2e") || strings.Contains(esc, "%5c") || strings.Contains(esc, "%00") {
		return true
	}
	for _, seg := range strings.Split(u.Path, "/") {
		if seg == "." || seg == ".." {
			return true
		}
	}
	return false
}

func sanitizeMediaContentType(ct string) string {
	ct = strings.TrimSpace(ct)
	low := strings.ToLower(ct)
	if strings.HasPrefix(low, "image/png") || strings.HasPrefix(low, "image/jpeg") || strings.HasPrefix(low, "image/webp") || strings.HasPrefix(low, "image/gif") {
		return ct
	}
	return "application/octet-stream"
}

func etagMatch(headerVal, current string) bool {
	if headerVal == "*" {
		return true
	}
	normCur := strings.TrimPrefix(strings.TrimSpace(current), "W/")
	for _, part := range strings.Split(headerVal, ",") {
		if strings.TrimPrefix(strings.TrimSpace(part), "W/") == normCur {
			return true
		}
	}
	return false
}

func mimeForExt(name string) string {
	if m, ok := extMIME[strings.ToLower(path.Ext(name))]; ok {
		return m
	}
	return "application/octet-stream"
}
