// Package webui serves the embedded Weft Studio SPA assets with strict CSP,
// nosniff headers, and path traversal protection, plus an optional loopback
// reverse proxy for --dev-ui without spawning external processes.
package webui

import (
	"bytes"
	"embed"
	"fmt"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"path"
	"strings"
	"time"
)

//go:embed all:dist
var embeddedDist embed.FS

// DefaultCSP is the restrictive Content-Security-Policy enforced on all WebUI responses.
const DefaultCSP = "default-src 'self'; script-src 'self'; connect-src 'self' http://127.0.0.1:*; img-src 'self' data: blob: http://127.0.0.1:*; media-src 'self' blob: http://127.0.0.1:*; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'"

// NewHandler returns an http.Handler serving the embedded dist/ SPA bundle.
func NewHandler() http.Handler {
	sub, err := fs.Sub(embeddedDist, "dist")
	if err != nil {
		// embed.FS always contains dist/.
		panic(fmt.Errorf("webui embed sub-fs: %w", err))
	}
	return NewHandlerFromFS(sub)
}

// NewHandlerFromFS serves static SPA assets from fsys with strict security
// headers, traversal guards, and HTML5 history fallback to index.html.
func NewHandlerFromFS(fsys fs.FS) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		setSecurityHeaders(w, DefaultCSP)

		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		if hasTraversalAttempt(r) {
			http.Error(w, "forbidden path", http.StatusForbidden)
			return
		}

		rel := strings.TrimPrefix(r.URL.Path, "/")
		if rel == "" {
			serveEmbeddedFile(w, r, fsys, "index.html", false)
			return
		}

		// Clean path and forbid dotfiles (e.g. .gitkeep) or invalid fs paths.
		cleaned := path.Clean("/" + rel)
		cleanedRel := strings.TrimPrefix(cleaned, "/")
		if cleanedRel == "" || cleanedRel == "." {
			serveEmbeddedFile(w, r, fsys, "index.html", false)
			return
		}
		if hasDotSegment(cleanedRel) || !fs.ValidPath(cleanedRel) {
			http.NotFound(w, r)
			return
		}

		// Try exact file match in dist/.
		if info, err := fs.Stat(fsys, cleanedRel); err == nil && !info.IsDir() {
			immutable := strings.HasPrefix(cleanedRel, "assets/")
			serveEmbeddedFile(w, r, fsys, cleanedRel, immutable)
			return
		}

		// Do not mask missing static asset files or API paths with index.html.
		if isAssetLikePath(cleanedRel) {
			http.NotFound(w, r)
			return
		}

		// SPA fallback to index.html for client-side routes.
		serveEmbeddedFile(w, r, fsys, "index.html", false)
	})
}

// NewDevProxyHandler creates a reverse proxy to a local dev UI server (e.g.
// Vite on http://127.0.0.1:5178) for --dev-ui mode without ever spawning bun.
// Only loopback http/https targets are accepted.
func NewDevProxyHandler(devURL string) (http.Handler, error) {
	parsed, err := url.Parse(strings.TrimSpace(devURL))
	if err != nil {
		return nil, fmt.Errorf("parse dev UI URL: %w", err)
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return nil, fmt.Errorf("dev UI URL must use http or https scheme")
	}
	if !isLoopbackHost(parsed.Host) {
		return nil, fmt.Errorf("dev UI URL must target loopback host (127.0.0.1, localhost, or ::1)")
	}

	proxy := httputil.NewSingleHostReverseProxy(parsed)
	proxy.ErrorHandler = func(w http.ResponseWriter, _ *http.Request, _ error) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		http.Error(w, "dev UI upstream unavailable", http.StatusBadGateway)
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if hasTraversalAttempt(r) {
			http.Error(w, "forbidden path", http.StatusForbidden)
			return
		}
		proxy.ServeHTTP(w, r)
	}), nil
}

func setSecurityHeaders(w http.ResponseWriter, csp string) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", csp)
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Frame-Options", "DENY")
}

func serveEmbeddedFile(w http.ResponseWriter, r *http.Request, fsys fs.FS, rel string, immutable bool) {
	data, err := fs.ReadFile(fsys, rel)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	if ct := contentTypeFor(rel); ct != "" {
		w.Header().Set("Content-Type", ct)
	}
	if immutable {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	http.ServeContent(w, r, path.Base(rel), time.Time{}, bytes.NewReader(data))
}

func contentTypeFor(rel string) string {
	ext := strings.ToLower(path.Ext(rel))
	switch ext {
	case ".html":
		return "text/html; charset=utf-8"
	case ".js", ".mjs":
		return "application/javascript; charset=utf-8"
	case ".css":
		return "text/css; charset=utf-8"
	case ".json", ".map":
		return "application/json; charset=utf-8"
	case ".svg":
		return "image/svg+xml"
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".webp":
		return "image/webp"
	case ".ico":
		return "image/x-icon"
	case ".woff2":
		return "font/woff2"
	default:
		return mime.TypeByExtension(ext)
	}
}

func hasTraversalAttempt(r *http.Request) bool {
	candidates := []string{r.URL.Path, r.URL.RawPath}
	if r.RequestURI != "" {
		uriPath := r.RequestURI
		if q := strings.IndexByte(uriPath, '?'); q >= 0 {
			uriPath = uriPath[:q]
		}
		candidates = append(candidates, uriPath)
	}

	for _, raw := range candidates {
		if raw == "" {
			continue
		}
		if containsTraversalPattern(raw) {
			return true
		}
		// Check single and double URL decoding to catch %252e%252e / %2e%2e / %5c.
		decoded := raw
		for range 2 {
			next, err := url.PathUnescape(decoded)
			if err != nil || next == decoded {
				break
			}
			if containsTraversalPattern(next) {
				return true
			}
			decoded = next
		}
	}
	return false
}

func containsTraversalPattern(s string) bool {
	lower := strings.ToLower(s)
	if strings.Contains(lower, "\\") ||
		strings.Contains(lower, "%5c") ||
		strings.Contains(lower, "%2e") ||
		strings.Contains(lower, "%00") ||
		strings.ContainsRune(s, '\x00') ||
		strings.Contains(s, "..") {
		return true
	}
	return false
}

func hasDotSegment(rel string) bool {
	for _, seg := range strings.Split(rel, "/") {
		if strings.HasPrefix(seg, ".") {
			return true
		}
	}
	return false
}

func isAssetLikePath(rel string) bool {
	if strings.HasPrefix(rel, "assets/") || strings.HasPrefix(rel, "api/") {
		return true
	}
	return path.Ext(rel) != ""
}

func isLoopbackHost(rawHost string) bool {
	if rawHost == "" {
		return false
	}
	host := rawHost
	if strings.HasPrefix(host, "[") && strings.HasSuffix(host, "]") {
		host = host[1 : len(host)-1]
	} else if strings.Contains(host, ":") {
		h, _, err := net.SplitHostPort(host)
		if err != nil {
			return false
		}
		host = h
	}
	switch strings.ToLower(host) {
	case "127.0.0.1", "localhost", "::1":
		return true
	default:
		return false
	}
}
