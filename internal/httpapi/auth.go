package httpapi

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	identity "github.com/yeisme/weft/internal/auth"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	defaultOneTimeTokenTTL = 10 * time.Minute
	defaultSessionTTL      = 30 * 24 * time.Hour
)

type loginToken struct {
	expires  time.Time
	reusable bool
}

// CompanionAuthenticator validates a companion bearer token against persistent
// non-revoked companion_clients hashes.
type CompanionAuthenticator func(ctx context.Context, rawToken string) (domain.CompanionClient, bool, error)

type AuthManager struct {
	mu            sync.Mutex
	apiToken      string
	loginTokens   map[string]loginToken
	profiles      map[string]identity.Identity
	sessions      map[string]time.Time
	revoked       map[string]time.Time
	companionAuth CompanionAuthenticator
	now           func() time.Time
}

func NewAuthManager(apiToken string) *AuthManager {
	return &AuthManager{
		apiToken: strings.TrimSpace(apiToken), loginTokens: map[string]loginToken{},
		profiles: map[string]identity.Identity{}, sessions: map[string]time.Time{},
		revoked: map[string]time.Time{}, now: time.Now,
	}
}

func GenerateRandomToken() (string, error) {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", fmt.Errorf("generate random token: %w", err)
	}
	return hex.EncodeToString(b[:]), nil
}

func (a *AuthManager) APIToken() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.apiToken
}

func (a *AuthManager) IssueOneTimeToken() (string, error) {
	tok, err := GenerateRandomToken()
	if err != nil {
		return "", err
	}
	a.RegisterOneTimeToken(tok, defaultOneTimeTokenTTL)
	return tok, nil
}

func (a *AuthManager) RegisterOneTimeToken(tok string, ttl time.Duration) {
	a.registerToken(tok, ttl, false)
}
func (a *AuthManager) RegisterReusableToken(tok string, ttl time.Duration) {
	a.registerToken(tok, ttl, true)
}

func (a *AuthManager) registerToken(tok string, ttl time.Duration, reusable bool) {
	if tok = strings.TrimSpace(tok); tok == "" {
		return
	}
	if ttl <= 0 {
		ttl = defaultOneTimeTokenTTL
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	now := a.now()
	a.pruneLocked(now)
	a.loginTokens[tok] = loginToken{expires: now.Add(ttl), reusable: reusable}
}

func (a *AuthManager) ExchangeOneTimeToken(tok string) (string, bool) {
	if tok = strings.TrimSpace(tok); tok == "" {
		return "", false
	}
	a.mu.Lock()
	now := a.now()
	a.pruneLocked(now)
	matchedKey := ""
	for candidate, token := range a.loginTokens {
		if now.Before(token.expires) && subtle.ConstantTimeCompare([]byte(candidate), []byte(tok)) == 1 {
			matchedKey = candidate
		}
	}
	if matchedKey == "" {
		a.mu.Unlock()
		return "", false
	}
	if !a.loginTokens[matchedKey].reusable {
		delete(a.loginTokens, matchedKey)
	}
	a.mu.Unlock()
	sessionID, err := a.IssueSession()
	return sessionID, err == nil
}

func (a *AuthManager) signSessionLocked(nonce string, expUnix int64) string {
	mac := hmac.New(sha256.New, []byte("weft-session-v1:"+a.apiToken))
	_, _ = fmt.Fprintf(mac, "%s.%d", nonce, expUnix)
	return hex.EncodeToString(mac.Sum(nil))
}

func (a *AuthManager) IssueSession() (string, error) {
	nonce, err := GenerateRandomToken()
	if err != nil {
		return "", err
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	now := a.now()
	a.pruneLocked(now)
	exp := now.Add(defaultSessionTTL)
	id := nonce
	if a.apiToken != "" {
		expUnix := exp.Unix()
		sig := a.signSessionLocked(nonce, expUnix)
		id = fmt.Sprintf("%s.%d.%s", nonce, expUnix, sig)
	}
	a.sessions[id] = exp
	return id, nil
}

func (a *AuthManager) ValidateAPIToken(candidate string) bool {
	if candidate = strings.TrimSpace(candidate); candidate == "" {
		return false
	}
	a.mu.Lock()
	expected := a.apiToken
	a.mu.Unlock()
	return expected != "" && subtle.ConstantTimeCompare([]byte(expected), []byte(candidate)) == 1
}

func (a *AuthManager) RevokeSession(sessionID string) {
	a.mu.Lock()
	delete(a.sessions, sessionID)
	delete(a.profiles, sessionID)
	if sessionID != "" {
		a.revoked[sessionID] = a.now().Add(defaultSessionTTL)
	}
	a.mu.Unlock()
}

func (a *AuthManager) ValidateSession(sessionID string) bool {
	if sessionID = strings.TrimSpace(sessionID); sessionID == "" {
		return false
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	now := a.now()
	a.pruneLocked(now)
	if exp, isRevoked := a.revoked[sessionID]; isRevoked && now.Before(exp) {
		return false
	}
	matched := false
	for candidate, exp := range a.sessions {
		if now.Before(exp) && subtle.ConstantTimeCompare([]byte(candidate), []byte(sessionID)) == 1 {
			matched = true
		}
	}
	if matched {
		return true
	}
	// Stateless HMAC-signed session cookie survives local daemon restarts cleanly.
	if a.apiToken != "" {
		parts := strings.Split(sessionID, ".")
		if len(parts) == 3 && len(parts[0]) >= 32 {
			expUnix, err := strconv.ParseInt(parts[1], 10, 64)
			if err == nil && now.Unix() < expUnix {
				expectedSig := a.signSessionLocked(parts[0], expUnix)
				if subtle.ConstantTimeCompare([]byte(expectedSig), []byte(parts[2])) == 1 {
					return true
				}
			}
		}
	}
	return false
}

func (a *AuthManager) SetCompanionAuthenticator(fn CompanionAuthenticator) {
	if a == nil {
		return
	}
	a.mu.Lock()
	a.companionAuth = fn
	a.mu.Unlock()
}

func extractRequestToken(r *http.Request) string {
	if r == nil {
		return ""
	}
	if tok := strings.TrimSpace(r.Header.Get(TokenHeaderName)); tok != "" {
		return tok
	}
	authz := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(authz) > 7 && strings.EqualFold(authz[:7], "Bearer ") {
		return strings.TrimSpace(authz[7:])
	}
	return ""
}

// AuthenticatePrimaryRequest checks only main Studio/daemon credentials
// (API token, HttpOnly session cookie, or verified peer protocol auth).
// Companion client tokens are never accepted here.
func (a *AuthManager) AuthenticatePrimaryRequest(r *http.Request) bool {
	if a == nil {
		return true
	}
	if r.Context().Value(protocolAuthKey{}) == true {
		return true
	}
	if tok := extractRequestToken(r); tok != "" && a.ValidateAPIToken(tok) {
		return true
	}
	// Never allow browser extension origins to piggyback on the Studio HttpOnly
	// session cookie to escalate past companion scopes or reach primary-only APIs.
	if rawOrigin := strings.TrimSpace(r.Header.Get("Origin")); rawOrigin != "" {
		if norm, ok := normalizeOrigin(rawOrigin); ok && isExtensionOrigin(norm) {
			return false
		}
	}
	c, err := r.Cookie(SessionCookieName)
	return err == nil && c != nil && a.ValidateSession(c.Value)
}

// AuthenticateCompanionRequest resolves an active non-revoked companion client
// from X-Weft-Token or Authorization: Bearer and verifies origin binding.
func (a *AuthManager) AuthenticateCompanionRequest(r *http.Request) (domain.CompanionClient, bool) {
	if a == nil || r == nil {
		return domain.CompanionClient{}, false
	}
	tok := extractRequestToken(r)
	if tok == "" {
		return domain.CompanionClient{}, false
	}
	a.mu.Lock()
	fn := a.companionAuth
	a.mu.Unlock()
	if fn == nil {
		return domain.CompanionClient{}, false
	}
	client, ok, err := fn(r.Context(), tok)
	if err != nil || !ok {
		return domain.CompanionClient{}, false
	}
	if client.AllowedOrigin != "" {
		if rawOrigin := strings.TrimSpace(r.Header.Get("Origin")); rawOrigin != "" {
			normOrigin, valid := normalizeOrigin(rawOrigin)
			if !valid || !strings.EqualFold(normOrigin, client.AllowedOrigin) {
				return domain.CompanionClient{}, false
			}
		}
	}
	return client, true
}

func (a *AuthManager) AuthenticateRequest(r *http.Request) bool {
	if a == nil {
		return true
	}
	if a.AuthenticatePrimaryRequest(r) {
		return true
	}
	client, ok := a.AuthenticateCompanionRequest(r)
	if !ok {
		return false
	}
	requiredScopes, allowed := requiredCompanionScopes(r.Method, r.URL.Path)
	if !allowed {
		return false
	}
	for _, sc := range requiredScopes {
		if client.HasScope(sc) {
			return true
		}
	}
	return false
}

// requiredCompanionScopes maps an HTTP method + path to the companion scopes
// authorized to invoke it (any scope in the returned slice, or "full", grants access).
// Returns (_, false) for sensitive primary-only routes.
func requiredCompanionScopes(method, path string) ([]domain.CompanionScope, bool) {
	if strings.HasPrefix(path, "/api/v1/companion/") ||
		strings.HasPrefix(path, "/api/v1/watch/") ||
		strings.HasPrefix(path, "/api/v1/auth/") ||
		strings.HasPrefix(path, "/api/v1/admin/") ||
		strings.HasPrefix(path, "/api/v1/sync/") ||
		strings.HasPrefix(path, "/api/v1/runtime/") ||
		strings.HasPrefix(path, "/api/v1/mcp/clients") {
		return nil, false
	}
	if method == http.MethodGet || method == http.MethodHead || method == http.MethodOptions {
		return []domain.CompanionScope{domain.ScopeRead}, true
	}
	if method == http.MethodPost && path == "/api/v1/changes:preview" {
		return []domain.CompanionScope{domain.ScopeRead}, true
	}
	if method == http.MethodPost && (path == "/api/v1/vault/assets:ingest" ||
		strings.HasPrefix(path, "/api/v1/capture/") ||
		path == "/api/v1/vault/import" ||
		path == "/api/v1/design-systems" ||
		path == "/api/v1/design-systems:extract") {
		return []domain.CompanionScope{domain.ScopeCapture}, true
	}
	if strings.HasPrefix(path, "/api/v1/vault/assets/") && strings.Contains(path, "/regions") {
		if method == http.MethodPost {
			return []domain.CompanionScope{domain.ScopeCapture, domain.ScopeTag}, true
		}
		if method == http.MethodPatch || method == http.MethodDelete {
			return []domain.CompanionScope{domain.ScopeTag}, true
		}
	}
	if (method == http.MethodPatch && strings.HasPrefix(path, "/api/v1/vault/assets/")) ||
		(method == http.MethodPost && path == "/api/v1/vault/assets:batch") ||
		(method == http.MethodPost && strings.HasPrefix(path, "/api/v1/vault/assets/") && strings.Contains(path, ":")) ||
		(strings.HasPrefix(path, "/api/v1/tags") && method != http.MethodDelete) ||
		(method == http.MethodPost && path == "/api/v1/tag-groups") ||
		(strings.HasPrefix(path, "/api/v1/vault/collections") && (method == http.MethodPost || method == http.MethodPut || method == http.MethodPatch || (method == http.MethodDelete && strings.Contains(path, "/items/")))) {
		return []domain.CompanionScope{domain.ScopeTag}, true
	}
	return []domain.CompanionScope{domain.ScopeFull}, true
}

func (a *AuthManager) pruneLocked(now time.Time) {
	for k, t := range a.loginTokens {
		if !now.Before(t.expires) {
			delete(a.loginTokens, k)
		}
	}
	for k, exp := range a.sessions {
		if !now.Before(exp) {
			delete(a.sessions, k)
			delete(a.profiles, k)
		}
	}
	for k, exp := range a.revoked {
		if !now.Before(exp) {
			delete(a.revoked, k)
		}
	}
}

func (s *Server) handleAuthLogin(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if s.auth == nil {
		writeErrorCode(w, domain.ErrForbiddenOrigin, "token login is not enabled", nil)
		return
	}
	sessionID, ok := s.auth.ExchangeOneTimeToken(r.URL.Query().Get("token"))
	if !ok {
		writeErrorCode(w, domain.ErrForbiddenOrigin, "invalid or expired login token", nil)
		return
	}
	setSessionCookie(w, r, sessionID)
	http.Redirect(w, r, "/", http.StatusSeeOther)
}

func setSessionCookie(w http.ResponseWriter, r *http.Request, sessionID string) {
	maxAge := int(defaultSessionTTL.Seconds())
	if sessionID == "" {
		maxAge = -1
	}
	http.SetCookie(w, &http.Cookie{
		MaxAge: maxAge, Name: SessionCookieName, Value: sessionID, Path: "/",
		HttpOnly: true, SameSite: http.SameSiteStrictMode, Secure: r.TLS != nil,
	})
}

func (s *Server) authStatus(w http.ResponseWriter, r *http.Request) (apitypes.AuthStatusResponse, bool) {
	if !s.ensureService(w) {
		return apitypes.AuthStatusResponse{}, false
	}
	health, err := s.svc.Health(r.Context())
	if err != nil {
		WriteError(w, err)
		return apitypes.AuthStatusResponse{}, false
	}
	return apitypes.AuthStatusResponse{
		AuthRequired:  s.requireAuth && s.auth != nil,
		Authenticated: !s.requireAuth || s.auth.AuthenticateRequest(r),
		ReadonlyMode:  health.Mode == "ro" || health.Role == "readonly",
	}, true
}

func (s *Server) handleAuthStatus(w http.ResponseWriter, r *http.Request) {
	if status, ok := s.authStatus(w, r); ok {
		WriteJSON(w, http.StatusOK, status)
	}
}

func (s *Server) handleAuthSession(w http.ResponseWriter, r *http.Request) {
	var req apitypes.AuthSessionRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	status, ok := s.authStatus(w, r)
	if !ok {
		return
	}
	if status.AuthRequired {
		id, ok := s.auth.ExchangeOneTimeToken(req.Token)
		if !ok {
			if !s.auth.ValidateAPIToken(req.Token) {
				writeErrorCode(w, domain.ErrForbiddenOrigin, "invalid authentication token", nil)
				return
			}
			var err error
			if id, err = s.auth.IssueSession(); err != nil {
				WriteError(w, err)
				return
			}
		}
		setSessionCookie(w, r, id)
	}
	status.Authenticated = true
	WriteJSON(w, http.StatusOK, status)
}

func (s *Server) handleAuthLogout(w http.ResponseWriter, r *http.Request) {
	if r.Body != nil {
		if _, err := io.Copy(io.Discard, r.Body); err != nil {
			WriteError(w, err)
			return
		}
	}
	if cookie, err := r.Cookie(SessionCookieName); err == nil && s.auth != nil {
		s.auth.RevokeSession(cookie.Value)
	}
	setSessionCookie(w, r, "")
	status, ok := s.authStatus(w, r)
	if !ok {
		return
	}
	var user apitypes.UserDTO
	if s.vaultSvc != nil {
		var err error
		user, err = s.vaultSvc.Store().User(r.Context(), identity.LocalOwner)
		if err != nil {
			WriteError(w, err)
			return
		}
	}
	WriteJSON(w, 200, struct {
		apitypes.AuthStatusResponse
		OK   bool             `json:"ok"`
		User apitypes.UserDTO `json:"user"`
	}{status, true, user})
}
