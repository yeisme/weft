package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

var (
	chromeExtensionIDRe = regexp.MustCompile(`^[a-z0-9]{32}$`)
	mozExtensionUUIDRe  = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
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
	if u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Path != "" {
		return "", false
	}
	switch scheme {
	case "http", "https", "mygo":
		if !isAllowedHost(u.Host) {
			return "", false
		}
		return scheme + "://" + strings.ToLower(u.Host), true
	case "chrome-extension":
		if u.Port() != "" {
			return "", false
		}
		host := strings.ToLower(u.Hostname())
		if !chromeExtensionIDRe.MatchString(host) {
			return "", false
		}
		return "chrome-extension://" + host, true
	case "moz-extension":
		if u.Port() != "" {
			return "", false
		}
		host := strings.ToLower(u.Hostname())
		if !mozExtensionUUIDRe.MatchString(host) {
			return "", false
		}
		return "moz-extension://" + host, true
	default:
		return "", false
	}
}

func isExtensionOrigin(norm string) bool {
	return strings.HasPrefix(norm, "chrome-extension://") || strings.HasPrefix(norm, "moz-extension://")
}

func isCompanionPairHandshakePath(path string) bool {
	if path == "/api/v1/companion/pair:start" {
		return true
	}
	if strings.HasPrefix(path, "/api/v1/companion/pair/") {
		rest := strings.TrimPrefix(path, "/api/v1/companion/pair/")
		return rest != "" && !strings.ContainsAny(rest, ":/")
	}
	return false
}

func isCompanionPairStartRoute(method, path string) bool {
	return method == http.MethodPost && path == "/api/v1/companion/pair:start"
}

func isCompanionPublicReadRoute(method, path string) bool {
	if method != http.MethodGet && method != http.MethodHead {
		return false
	}
	return path == "/api/v1/health" || isCompanionPairHandshakePath(path)
}

func (s *Server) hasActiveCompanionOrigin(ctx context.Context, normOrigin string) bool {
	st, err := s.metadataStore()
	if err != nil || st == nil {
		return false
	}
	ok, err := st.HasActiveCompanionOrigin(ctx, normOrigin)
	return err == nil && ok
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

func (s *Server) isOriginAllowed(r *http.Request, rawOrigin string) (string, bool) {
	norm, ok := normalizeOrigin(rawOrigin)
	if !ok {
		return "", false
	}
	if isExtensionOrigin(norm) {
		if r != nil && isCompanionPairHandshakePath(r.URL.Path) {
			return norm, true
		}
		if _, explicit := s.allowedOrigins[norm]; explicit {
			return norm, true
		}
		ctx := context.Background()
		if r != nil {
			ctx = r.Context()
		}
		if s.hasActiveCompanionOrigin(ctx, norm) {
			return norm, true
		}
		return "", false
	}
	reqHost := ""
	if r != nil {
		reqHost = r.Host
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
		requestID := strings.TrimSpace(r.Header.Get("X-Request-ID"))
		if !validRequestID(requestID) {
			requestID = newRequestID()
		}
		w.Header().Set("X-Request-ID", requestID)
		if acceptsStudioV2(r.Header.Get("Accept")) {
			w.Header().Set("X-Weft-Internal-Protocol", "v2")
		}
		if !isAllowedHost(r.Host) {
			writeErrorCode(w, domain.ErrForbiddenOrigin, "disallowed Host header", nil)
			return
		}
		origin, originMatched := r.Header.Get("Origin"), false
		originIsExtension := false
		if origin != "" {
			matched, ok := s.isOriginAllowed(r, origin)
			if !ok {
				writeErrorCode(w, domain.ErrForbiddenOrigin, "cross-origin request forbidden", nil)
				return
			}
			originMatched = true
			originIsExtension = isExtensionOrigin(matched)
			w.Header().Add("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Origin", matched)
			if !originIsExtension {
				w.Header().Set("Access-Control-Allow-Credentials", "true")
			}
			w.Header().Set("Access-Control-Expose-Headers", "ETag, X-Request-ID")
			if r.Method == http.MethodOptions {
				w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
				w.Header().Set("Access-Control-Allow-Headers", "Accept, Authorization, Content-Type, If-Match, Idempotency-Key, X-Request-ID, X-Weft-Token, X-Weft-Share-Passcode, Last-Event-ID")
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
				if s.requireAuth && !(r.Method == "POST" && r.URL.Path == "/api/v1/mcp") && !isReadOnlyComputeRoute(r.Method, r.URL.Path) && !isCompanionPairStartRoute(r.Method, r.URL.Path) && (s.auth == nil || !s.auth.AuthenticateRequest(r)) {
					writeErrorCode(w, domain.ErrForbiddenOrigin, "missing or invalid authentication token", nil)
					return
				}
				limit := s.bodyLimitForRequest(r)
				if r.ContentLength > limit {
					writeErrorCode(w, domain.ErrPayloadTooLarge, "request body exceeds maximum allowed size", nil)
					return
				}
				r.Body = http.MaxBytesReader(w, r.Body, limit)
			} else if s.requireAuth && !isCompanionPublicReadRoute(r.Method, r.URL.Path) {
				tok := extractRequestToken(r)
				if (originIsExtension || strings.HasPrefix(tok, companionTokenPrefix)) && (s.auth == nil || !s.auth.AuthenticateRequest(r)) {
					writeErrorCode(w, domain.ErrForbiddenOrigin, "missing or invalid companion authentication token", nil)
					return
				}
			}
		}
		next.ServeHTTP(w, r)
	})
}

func validRequestID(value string) bool {
	if value == "" || len(value) > 128 {
		return false
	}
	for _, r := range value {
		if (r < 'a' || r > 'z') && (r < 'A' || r > 'Z') && (r < '0' || r > '9') && r != '-' && r != '_' && r != '.' {
			return false
		}
	}
	return true
}

func newRequestID() string {
	var raw [12]byte
	if _, err := rand.Read(raw[:]); err == nil {
		return hex.EncodeToString(raw[:])
	}
	return "weft-request"
}
