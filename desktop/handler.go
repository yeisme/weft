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
)

// appHandler serves mygo://localhost embedded SPA & capsule.html with strict CSP,
// reverse-proxies /api/v1/* over UDS or loopback HTTP, and serves same-origin
// /media/{asset_id}/{thumb256|preview1024} thumbnails directly from the daemon.
type appHandler struct {
	files fs.FS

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

// setTarget hot-swaps the daemon reverse-proxy & /media transport (UDS or HTTP).
func (h *appHandler) setTarget(endpoint, token string) error {
	baseURL, tr, err := client.NewEndpointTransport(endpoint)
	if err != nil {
		return err
	}
	u, err := url.Parse(baseURL)
	if err != nil {
		return err
	}
	cli, err := client.New(client.Options{
		Endpoint:  endpoint,
		Token:     token,
		Transport: tr,
	})
	if err != nil {
		return err
	}

	tok := strings.TrimSpace(token)
	proxy := &httputil.ReverseProxy{
		Transport:     tr,
		FlushInterval: -1, // Immediate flush for /api/v1/events SSE streams.
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.SetURL(u)
			// Strip browser & network provenance headers so the daemon sees a trusted local call.
			for _, key := range []string{
				"Origin",
				"Referer",
				"X-Forwarded-For",
				"X-Forwarded-Host",
				"X-Forwarded-Proto",
				"Forwarded",
			} {
				pr.Out.Header.Del(key)
			}
			if tok != "" {
				pr.Out.Header.Set(client.TokenHeaderName, tok)
			}
		},
		ModifyResponse: func(resp *http.Response) error {
			// Strip headers that could leak host environment metadata.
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
	h.endpoint = endpoint
	h.token = tok
	h.target = u
	h.proxy = proxy
	h.daemon = cli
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

	// Reject any mygo:// host other than localhost / mygo.localhost.
	if r.URL.Scheme == "mygo" && r.URL.Host != "localhost" && r.URL.Host != "mygo.localhost" {
		http.NotFound(w, r)
		return
	}

	// 1. Reverse-proxy /api/v1/* to the active daemon control plane.
	// Block /api/v1/admin/* from WebView JS so privileged admin calls (trusted
	// repo path registration, drain, vault GC) can only originate from Go native code.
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
		proxy.ServeHTTP(w, r)
		return
	}

	// 2. Channel 1 same-origin media bridge: /media/{asset_id}/{thumb256|preview1024}.
	if strings.HasPrefix(r.URL.Path, "/media/") {
		h.serveMedia(w, r)
		return
	}

	// 3. Static SPA & capsule.html from embedded renderer/.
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

	trimmed := strings.TrimPrefix(r.URL.Path, "/media/")
	parts := strings.Split(trimmed, "/")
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

	ct := sanitizeMediaContentType(stream.ContentType)
	w.Header().Set("Content-Type", ct)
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
	for _, match := range inlineScriptTagRe.FindAllStringSubmatch(html, -1) {
		if scriptSrcAttrRe.MatchString(match[1]) || match[2] == "" {
			continue
		}
		normalized := strings.ReplaceAll(strings.ReplaceAll(match[2], "\r\n", "\n"), "\r", "\n")
		digest := sha256.Sum256([]byte(normalized))
		hashes.WriteString(" 'sha256-")
		hashes.WriteString(base64.StdEncoding.EncodeToString(digest[:]))
		hashes.WriteByte('\'')
	}
	return "default-src 'self'; script-src 'self'" + hashes.String() +
		"; connect-src 'self' http://127.0.0.1:*; img-src 'self' data: blob: http://127.0.0.1:*; " +
		"media-src 'self' blob: http://127.0.0.1:*; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'"
}

func hasUnsafeURLPath(u *url.URL) bool {
	if strings.ContainsAny(u.Path, "\\\x00") {
		return true
	}
	escaped := strings.ToLower(u.EscapedPath())
	if strings.Contains(escaped, "%2e") || strings.Contains(escaped, "%5c") || strings.Contains(escaped, "%00") {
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
	lower := strings.ToLower(ct)
	switch {
	case strings.HasPrefix(lower, "image/png"),
		strings.HasPrefix(lower, "image/jpeg"),
		strings.HasPrefix(lower, "image/webp"),
		strings.HasPrefix(lower, "image/gif"):
		return ct
	default:
		return "application/octet-stream"
	}
}

func etagMatch(headerVal, current string) bool {
	if headerVal == "*" {
		return true
	}
	normCur := strings.TrimPrefix(strings.TrimSpace(current), "W/")
	for _, part := range strings.Split(headerVal, ",") {
		p := strings.TrimPrefix(strings.TrimSpace(part), "W/")
		if p == normCur {
			return true
		}
	}
	return false
}

func mimeForExt(name string) string {
	switch strings.ToLower(path.Ext(name)) {
	case ".js", ".mjs":
		return "text/javascript; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".html":
		return "text/html; charset=utf-8"
	case ".json":
		return "application/json"
	case ".svg":
		return "image/svg+xml"
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".webp":
		return "image/webp"
	case ".woff2":
		return "font/woff2"
	case ".woff":
		return "font/woff"
	default:
		return "application/octet-stream"
	}
}
