package httpapi_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/httpapi"
)

func TestAuthSessionSurvivesRestartAndHonorsRevocation(t *testing.T) {
	const stableToken = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

	mgr1 := httpapi.NewAuthManager(stableToken)
	cookieVal, err := mgr1.IssueSession()
	if err != nil {
		t.Fatalf("IssueSession: %v", err)
	}
	if !mgr1.ValidateSession(cookieVal) {
		t.Fatalf("expected session valid on issuing manager")
	}

	// Simulate full daemon restart with the same persisted local_auth_token.
	mgr2 := httpapi.NewAuthManager(stableToken)
	if !mgr2.ValidateSession(cookieVal) {
		t.Fatalf("expected HMAC-signed session cookie to survive restart")
	}

	// Different server token must reject.
	mgrOther := httpapi.NewAuthManager("fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210")
	if mgrOther.ValidateSession(cookieVal) {
		t.Fatalf("expected session cookie signed by another token to be rejected")
	}

	// Tampered cookie must reject.
	if mgr2.ValidateSession(cookieVal + "0") {
		t.Fatalf("expected tampered session cookie to be rejected")
	}

	// Explicit logout revokes immediately.
	mgr2.RevokeSession(cookieVal)
	if mgr2.ValidateSession(cookieVal) {
		t.Fatalf("expected revoked session cookie to be rejected")
	}
}

func TestAuthSessionCookieHasPersistentMaxAge(t *testing.T) {
	srv, _ := newTestServer(t)
	req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:17788/api/v1/auth/session", strings.NewReader(`{"token":"test-token"}`))
	req.Host = "127.0.0.1:17788"
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("auth session = %d: %s", rec.Code, rec.Body.String())
	}
	var found bool
	for _, c := range rec.Result().Cookies() {
		if c.Name == httpapi.SessionCookieName {
			found = true
			if c.MaxAge < 7*86400 {
				t.Fatalf("expected persistent cookie MaxAge (>= 7d), got %d", c.MaxAge)
			}
		}
	}
	if !found {
		t.Fatalf("expected %s cookie to be set", httpapi.SessionCookieName)
	}
}
