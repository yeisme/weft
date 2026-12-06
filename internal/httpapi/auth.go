package httpapi

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	defaultOneTimeTokenTTL = 10 * time.Minute
	defaultSessionTTL      = 24 * time.Hour
)

type loginToken struct {
	expires  time.Time
	reusable bool
}

// AuthManager manages local API tokens, single-use browser login tokens, and
// active HttpOnly session cookies.
type AuthManager struct {
	mu          sync.Mutex
	apiToken    string
	loginTokens map[string]loginToken
	sessions    map[string]time.Time
	now         func() time.Time
}

// NewAuthManager creates an AuthManager with an optional persistent API token.
func NewAuthManager(apiToken string) *AuthManager {
	return &AuthManager{
		apiToken:    strings.TrimSpace(apiToken),
		loginTokens: make(map[string]loginToken),
		sessions:    make(map[string]time.Time),
		now:         time.Now,
	}
}

// GenerateRandomToken returns a cryptographically random 32-byte hex token.
func GenerateRandomToken() (string, error) {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", fmt.Errorf("generate random token: %w", err)
	}
	return hex.EncodeToString(b[:]), nil
}

// APIToken returns the configured persistent API token.
func (a *AuthManager) APIToken() string {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.apiToken
}

// IssueOneTimeToken generates and registers a single-use browser login token.
func (a *AuthManager) IssueOneTimeToken() (string, error) {
	tok, err := GenerateRandomToken()
	if err != nil {
		return "", err
	}
	a.RegisterOneTimeToken(tok, defaultOneTimeTokenTTL)
	return tok, nil
}

// RegisterOneTimeToken registers a caller-provided one-time login token.
func (a *AuthManager) RegisterOneTimeToken(tok string, ttl time.Duration) {
	a.registerToken(tok, ttl, false)
}

// RegisterReusableToken registers a development login token with a fixed expiry.
func (a *AuthManager) RegisterReusableToken(tok string, ttl time.Duration) {
	a.registerToken(tok, ttl, true)
}

func (a *AuthManager) registerToken(tok string, ttl time.Duration, reusable bool) {
	tok = strings.TrimSpace(tok)
	if tok == "" {
		return
	}
	if ttl <= 0 {
		ttl = defaultOneTimeTokenTTL
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	a.pruneLocked(a.now())
	a.loginTokens[tok] = loginToken{expires: a.now().Add(ttl), reusable: reusable}
}

// ExchangeOneTimeToken exchanges a login token, consuming single-use tokens,
// returning a newly minted session identifier.
func (a *AuthManager) ExchangeOneTimeToken(tok string) (string, bool) {
	tok = strings.TrimSpace(tok)
	if tok == "" {
		return "", false
	}

	a.mu.Lock()
	now := a.now()
	a.pruneLocked(now)

	matchedKey := ""
	for candidate, token := range a.loginTokens {
		if !now.Before(token.expires) {
			continue
		}
		if subtle.ConstantTimeCompare([]byte(candidate), []byte(tok)) == 1 {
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

// IssueSession registers a random session valid for 24 hours.
func (a *AuthManager) IssueSession() (string, error) {
	id, err := GenerateRandomToken()
	if err != nil {
		return "", err
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	now := a.now()
	a.pruneLocked(now)
	a.sessions[id] = now.Add(defaultSessionTTL)
	return id, nil
}

// ValidateAPIToken checks candidate against the configured persistent API token
// in constant time.
func (a *AuthManager) ValidateAPIToken(candidate string) bool {
	candidate = strings.TrimSpace(candidate)
	if candidate == "" {
		return false
	}
	a.mu.Lock()
	expected := a.apiToken
	a.mu.Unlock()
	if expected == "" {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(expected), []byte(candidate)) == 1
}

// RevokeSession invalidates a single browser session.
func (a *AuthManager) RevokeSession(sessionID string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	delete(a.sessions, sessionID)
}

// ValidateSession checks whether sessionID corresponds to an active, unexpired session.
func (a *AuthManager) ValidateSession(sessionID string) bool {
	sessionID = strings.TrimSpace(sessionID)
	if sessionID == "" {
		return false
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	now := a.now()
	a.pruneLocked(now)

	matched := false
	for candidate, exp := range a.sessions {
		if !now.Before(exp) {
			continue
		}
		if subtle.ConstantTimeCompare([]byte(candidate), []byte(sessionID)) == 1 {
			matched = true
		}
	}
	return matched
}

// AuthenticateRequest verifies either X-Weft-Token or the HttpOnly session cookie.
func (a *AuthManager) AuthenticateRequest(r *http.Request) bool {
	if a == nil {
		return true
	}
	if tok := r.Header.Get(TokenHeaderName); tok != "" && a.ValidateAPIToken(tok) {
		return true
	}
	if c, err := r.Cookie(SessionCookieName); err == nil && c != nil && a.ValidateSession(c.Value) {
		return true
	}
	return false
}

func (a *AuthManager) pruneLocked(now time.Time) {
	for k, token := range a.loginTokens {
		if !now.Before(token.expires) {
			delete(a.loginTokens, k)
		}
	}
	for k, exp := range a.sessions {
		if !now.Before(exp) {
			delete(a.sessions, k)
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

	tok := r.URL.Query().Get("token")
	sessionID, ok := s.auth.ExchangeOneTimeToken(tok)
	if !ok {
		writeErrorCode(w, domain.ErrForbiddenOrigin, "invalid or expired login token", nil)
		return
	}

	setSessionCookie(w, r, sessionID)
	http.Redirect(w, r, "/", http.StatusSeeOther)
}

func setSessionCookie(w http.ResponseWriter, r *http.Request, sessionID string) {
	maxAge := 0
	if sessionID == "" {
		maxAge = -1
	}
	http.SetCookie(w, &http.Cookie{
		MaxAge:   maxAge,
		Name:     SessionCookieName,
		Value:    sessionID,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
		Secure:   r.TLS != nil,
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
	if err := decodeJSONBody(r, &req); err != nil {
		WriteError(w, err)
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
			id, err = s.auth.IssueSession()
			if err != nil {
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
	s.handleAuthStatus(w, r)
}
