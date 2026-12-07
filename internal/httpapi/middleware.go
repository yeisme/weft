package httpapi

import (
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

func isAllowedHost(rawHost string) bool {
	host := strings.TrimSpace(rawHost)
	if host == "" || strings.ContainsAny(host, " \t\r\n/@\\") {
		return false
	}
	name := host
	if strings.HasPrefix(host, "[") {
		if strings.HasSuffix(host, "]") {
			name = host[1 : len(host)-1]
		} else {
			h, p, err := net.SplitHostPort(host)
			if err != nil || !isValidPort(p) {
				return false
			}
			name = h
		}
	} else if strings.Contains(host, ":") {
		h, p, err := net.SplitHostPort(host)
		if err != nil || !isValidPort(p) {
			return false
		}
		name = h
	}
	switch strings.ToLower(name) {
	case "127.0.0.1", "localhost", "::1":
		return true
	}
	return false
}

func isValidPort(p string) bool {
	n, err := strconv.Atoi(p)
	return p != "" && err == nil && n >= 1 && n <= 65535
}

func normalizeOrigin(raw string) (string, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" || strings.EqualFold(raw, "null") || raw == "*" {
		return "", false
	}
	u, err := url.Parse(raw)
	if err != nil {
		return "", false
	}
	scheme := strings.ToLower(u.Scheme)
	if (scheme != "http" && scheme != "https" && scheme != "mygo") || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Path != "" || !isAllowedHost(u.Host) {
		return "", false
	}
	return scheme + "://" + strings.ToLower(u.Host), true
}

func buildAllowedOriginSet(origins []string) map[string]struct{} {
	set := make(map[string]struct{}, len(origins))
	for _, raw := range origins {
		if norm, ok := normalizeOrigin(raw); ok {
			set[norm] = struct{}{}
		}
	}
	return set
}

func (s *Server) isOriginAllowed(rawOrigin, reqHost string) (string, bool) {
	norm, ok := normalizeOrigin(rawOrigin)
	if !ok {
		return "", false
	}
	h := strings.ToLower(strings.TrimSpace(reqHost))
	if norm == "http://"+h || norm == "https://"+h {
		return rawOrigin, true
	}
	_, ok = s.allowedOrigins[norm]
	return rawOrigin, ok
}

func isMutatingMethod(m string) bool {
	return m == http.MethodPost || m == http.MethodPut || m == http.MethodPatch || m == http.MethodDelete
}

func isReadOnlyComputeRoute(method, path string) bool {
	return method == http.MethodPost && (path == "/api/v1/auth/session" || path == "/api/v1/auth/logout" || path == "/api/v1/changes:preview")
}

func (s *Server) securityMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !isAllowedHost(r.Host) {
			writeErrorCode(w, domain.ErrForbiddenOrigin, "disallowed Host header", nil)
			return
		}
		origin, originMatched := r.Header.Get("Origin"), false
		if origin != "" {
			matched, ok := s.isOriginAllowed(origin, r.Host)
			if !ok {
				writeErrorCode(w, domain.ErrForbiddenOrigin, "cross-origin request forbidden", nil)
				return
			}
			originMatched = true
			w.Header().Add("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Origin", matched)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Access-Control-Expose-Headers", "ETag")
			if r.Method == http.MethodOptions {
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
				w.Header().Set("Access-Control-Allow-Headers", "Content-Type, If-Match, Idempotency-Key, X-Weft-Token, Last-Event-ID")
				w.WriteHeader(http.StatusNoContent)
				return
			}
		} else if r.Method == http.MethodOptions && strings.HasPrefix(r.URL.Path, "/api/") {
			writeErrorCode(w, domain.ErrForbiddenOrigin, "missing Origin on preflight request", nil)
			return
		}
		if strings.EqualFold(strings.TrimSpace(r.Header.Get("Sec-Fetch-Site")), "cross-site") && !originMatched {
			writeErrorCode(w, domain.ErrForbiddenOrigin, "cross-site request forbidden", nil)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			w.Header().Set("X-Content-Type-Options", "nosniff")
			if isMutatingMethod(r.Method) {
				if s.requireAuth && !(r.Method == "POST" && r.URL.Path == "/api/v1/mcp") && !isReadOnlyComputeRoute(r.Method, r.URL.Path) && (s.auth == nil || !s.auth.AuthenticateRequest(r)) {
					writeErrorCode(w, domain.ErrForbiddenOrigin, "missing or invalid authentication token", nil)
					return
				}
				limit := s.bodyLimitForRequest(r)
				if r.ContentLength > limit {
					writeErrorCode(w, domain.ErrPayloadTooLarge, "request body exceeds maximum allowed size", nil)
					return
				}
				r.Body = http.MaxBytesReader(w, r.Body, limit)
			}
		}
		next.ServeHTTP(w, r)
	})
}
