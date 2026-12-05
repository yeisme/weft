package httpapi

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

const (
	defaultOneTimeTokenTTL = 10 * time.Minute
	defaultSessionTTL      = 24 * time.Hour
)

// AuthManager manages local API tokens, single-use browser login tokens, and
// active HttpOnly session cookies.
type AuthManager struct {
	mu       sync.Mutex
	apiToken string
	oneTime  map[string]time.Time
	sessions map[string]time.Time
	now      func() time.Time
}

// NewAuthManager creates an AuthManager with an optional persistent API token.
func NewAuthManager(apiToken string) *AuthManager {
	return &AuthManager{
		apiToken: strings.TrimSpace(apiToken),
		oneTime:  make(map[string]time.Time),
		sessions: make(map[string]time.Time),
		now:      time.Now,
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
	a.oneTime[tok] = a.now().Add(ttl)
}

// ExchangeOneTimeToken validates and consumes a single-use login token,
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
	for candidate, exp := range a.oneTime {
		if now.After(exp) {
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
	// Consume immediately so the one-time token cannot be replayed.
	delete(a.oneTime, matchedKey)
	a.mu.Unlock()

	sessionID, err := GenerateRandomToken()
	if err != nil {
		return "", false
	}

	a.mu.Lock()
	a.sessions[sessionID] = a.now().Add(defaultSessionTTL)
	a.mu.Unlock()
	return sessionID, true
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
		if now.After(exp) {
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
	for k, exp := range a.oneTime {
		if now.After(exp) {
			delete(a.oneTime, k)
		}
	}
	for k, exp := range a.sessions {
		if now.After(exp) {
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

	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    sessionID,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
		Secure:   r.TLS != nil,
	})
	http.Redirect(w, r, "/", http.StatusSeeOther)
}
