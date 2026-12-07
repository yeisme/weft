package httpapi

import (
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

// isAllowedHost enforces the strict loopback Host allowlist to block DNS
// rebinding attacks (S1). Only 127.0.0.1, localhost, and [::1] (with optional
// valid TCP port) are permitted.
func isAllowedHost(rawHost string) bool {
	host := strings.TrimSpace(rawHost)
	if host == "" {
		return false
	}
	// Reject whitespace, slashes, or credentials inside Host header.
	if strings.ContainsAny(host, " \t\r\n/@\\") {
		return false
	}

	var name string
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
	} else {
		name = host
	}

	switch strings.ToLower(name) {
	case "127.0.0.1", "localhost", "::1":
		return true
	default:
		return false
	}
}

func isValidPort(p string) bool {
	if p == "" {
		return false
	}
	n, err := strconv.Atoi(p)
	return err == nil && n >= 1 && n <= 65535
}

// normalizeOrigin parses an Origin header value into canonical "scheme://host[:port]"
// form. Wildcards, "null", paths, queries, fragments, and userinfo are rejected.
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
	if scheme != "http" && scheme != "https" && scheme != "mygo" {
		return "", false
	}
	if u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return "", false
	}
	if u.Path != "" && u.Path != "/" {
		return "", false
	}
	if u.Path == "/" {
		return "", false
	}
	if !isAllowedHost(u.Host) {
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
	hostLower := strings.ToLower(strings.TrimSpace(reqHost))
	if norm == "http://"+hostLower || norm == "https://"+hostLower {
		return rawOrigin, true
	}
	if _, ok := s.allowedOrigins[norm]; ok {
		return rawOrigin, true
	}
	return "", false
}

func isMutatingMethod(method string) bool {
	switch method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		return true
	default:
		return false
	}
}

func isReadOnlyComputeRoute(method, path string) bool {
	if method != http.MethodPost {
		return false
	}
	if path == "/api/v1/auth/session" || path == "/api/v1/auth/logout" {
		return true
	}
	if rest, ok := strings.CutPrefix(path, "/api/v1/drama/projects/"); ok {
		id, ok := strings.CutSuffix(rest, ":compile-export")
		return ok && id != "" && !strings.ContainsAny(id, "/:")
	}
	rest, ok := strings.CutPrefix(path, "/api/v1/repos/")
	if !ok {
		return false
	}
	repo, action, ok := strings.Cut(rest, "/")
	if !ok || repo == "" {
		return false
	}
	parts := strings.Split(action, "/")
	if len(parts) == 3 && parts[0] == "solutions" && parts[1] != "" {
		id, act, ok := strings.Cut(parts[2], ":")
		if ok && id != "" && act == "translate" {
			return true
		}
	}
	if action == "preview" {
		return true
	}
	recipe, ok := strings.CutPrefix(action, "recipes/")
	id, check := strings.CutSuffix(recipe, ":check")
	return ok && check && id != "" && !strings.Contains(id, "/")
}

// securityMiddleware enforces S1 (Host allowlist, strict Origin guard, no
// wildcard CORS), browser session/token auth, and S6 (4 MiB MaxBytesReader).
func (s *Server) securityMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// 1. Strict Host allowlist (blocks DNS rebinding on every route).
		if !isAllowedHost(r.Host) {
			writeErrorCode(w, domain.ErrForbiddenOrigin, "disallowed Host header", nil)
			return
		}

		// 2. Strict Origin validation (NO wildcard ACAO ever).
		origin := r.Header.Get("Origin")
		originMatched := false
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
		} else if r.Method == http.MethodOptions {
			// Preflight without Origin is disallowed on API routes.
			if strings.HasPrefix(r.URL.Path, "/api/") {
				writeErrorCode(w, domain.ErrForbiddenOrigin, "missing Origin on preflight request", nil)
				return
			}
		}

		// 3. Reject browser-flagged cross-site requests unless explicitly allowlisted via Origin.
		if strings.EqualFold(strings.TrimSpace(r.Header.Get("Sec-Fetch-Site")), "cross-site") && !originMatched {
			writeErrorCode(w, domain.ErrForbiddenOrigin, "cross-site request forbidden", nil)
			return
		}

		// 4. API-specific guards: token/cookie auth and request body cap.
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
