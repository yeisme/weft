package auth

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"github.com/yeisme/weft/internal/agent"
	api "github.com/yeisme/weft/pkg/apitypes"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"
)

type providerTransport func(*http.Request) (*http.Response, error)

func (f providerTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestM15OIDCDiscoverySignatureNonceAndExpiry(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	enc := base64.RawURLEncoding.EncodeToString
	var nonce string
	var badNonce bool
	p := api.OAuthProviderDTO{Provider: "oidc", IssuerURL: "https://id.test", ClientID: "weft", RedirectURI: "https://weft.test/callback", Enabled: true, Scopes: "openid"}
	q := func(v any) string { raw, _ := json.Marshal(v); return enc(raw) }
	transport := providerTransport(func(r *http.Request) (*http.Response, error) {
		var v any
		switch r.URL.Path {
		case "/.well-known/openid-configuration":
			v = map[string]string{"issuer": p.IssuerURL, "authorization_endpoint": p.IssuerURL + "/authorize", "token_endpoint": p.IssuerURL + "/token", "userinfo_endpoint": p.IssuerURL + "/userinfo", "jwks_uri": p.IssuerURL + "/keys"}
		case "/token":
			if badNonce {
				nonce = "unexpected"
			}
			raw := q(map[string]string{"alg": "RS256", "kid": "one"}) + "." + q(map[string]any{"iss": p.IssuerURL, "sub": "42", "aud": p.ClientID, "exp": time.Now().Add(time.Minute).Unix(), "iat": time.Now().Unix(), "nonce": nonce})
			sum := sha256.Sum256([]byte(raw))
			sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, sum[:])
			if err != nil {
				t.Fatal(err)
			}
			v = map[string]string{"id_token": raw + "." + enc(sig), "access_token": "local-test-access"}
		case "/keys":
			v = map[string]any{"keys": []any{map[string]string{"kty": "RSA", "kid": "one", "n": enc(key.N.Bytes()), "e": "AQAB"}}}
		case "/userinfo":
			v = map[string]string{"sub": "42", "name": "Creator"}
		default:
			t.Fatal(r.URL.Path)
		}
		raw, _ := json.Marshal(v)
		return &http.Response{StatusCode: 200, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(string(raw)))}, nil
	})
	o := NewOAuth(&http.Client{Transport: transport}, agent.NewCredentials(t.TempDir()))
	start := func() StartResult {
		t.Helper()
		v, err := o.Start(context.Background(), p, "browser")
		if err != nil {
			t.Fatal(err)
		}
		u, err := url.Parse(v.AuthorizeURL)
		if err != nil {
			t.Fatal(err)
		}
		nonce = u.Query().Get("nonce")
		if nonce == "" {
			t.Fatal("nonce missing")
		}
		return v
	}
	a := start()
	if _, _, err = o.Callback(t.Context(), p, a.State, "wrong", "code"); err == nil {
		t.Fatal("wrong browser accepted")
	}
	user, _, err := o.Callback(t.Context(), p, a.State, "browser", "code")
	if err != nil || user.DisplayName != "Creator" {
		t.Fatal(user, err)
	}
	a = start()
	badNonce = true
	if _, _, err = o.Callback(t.Context(), p, a.State, "browser", "code"); err == nil {
		t.Fatal("wrong ID token nonce accepted")
	}
	a = start()
	o.now = func() time.Time { return time.Now().Add(10 * time.Minute) }
	if _, _, err = o.Callback(t.Context(), p, a.State, "browser", "code"); err == nil {
		t.Fatal("expired state accepted")
	}
}
