package auth

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	api "github.com/yeisme/weft/pkg/apitypes"
)

func invalid(msg string) error { return domain.NewError(domain.ErrInvalidArgument, msg) }
func randomString() string {
	var b [32]byte
	rand.Read(b[:])
	return base64.RawURLEncoding.EncodeToString(b[:])
}

type pending struct {
	provider                       api.OAuthProviderDTO
	verifier, browser, nonce, jwks string
	basic                          bool
	expires                        time.Time
}
type OAuth struct {
	client *http.Client
	creds  *agent.Credentials
	mu     sync.Mutex
	states map[string]pending
	now    func() time.Time
}

func NewOAuth(client *http.Client, creds *agent.Credentials) *OAuth {
	c := http.Client{Timeout: 15 * time.Second}
	if client != nil {
		c = *client
	}
	c.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &OAuth{client: &c, creds: creds, states: make(map[string]pending), now: time.Now}
}

// TLS is required except for loopback development callbacks and providers.
func SafeURL(raw string) bool {
	u, e := url.Parse(raw)
	if e != nil || u.Hostname() == "" || u.User != nil || u.Fragment != "" {
		return false
	}
	return u.Scheme == "https" || u.Scheme == "http" && (u.Hostname() == "localhost" || net.ParseIP(u.Hostname()).IsLoopback())
}
func (o *OAuth) request(ctx context.Context, method, endpoint string, form url.Values, token string, out any, basic ...string) error {
	if !SafeURL(endpoint) {
		return invalid("OAuth endpoint requires HTTPS or loopback HTTP")
	}
	var body io.Reader
	if form != nil {
		body = strings.NewReader(form.Encode())
	}
	req, err := http.NewRequestWithContext(ctx, method, endpoint, body)
	if err != nil {
		return invalid("invalid OAuth request")
	}
	req.Header.Set("Accept", "application/json")
	if form != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	if len(basic) == 2 {
		req.SetBasicAuth(url.QueryEscape(basic[0]), url.QueryEscape(basic[1]))
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := o.client.Do(req)
	if err != nil {
		return invalid("OAuth provider unavailable")
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		return invalid("OAuth provider rejected request")
	}
	if json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(out) != nil {
		return invalid("invalid OAuth provider response")
	}
	return nil
}

type discoveryDoc struct {
	Issuer   string
	Auth     string   `json:"authorization_endpoint"`
	Token    string   `json:"token_endpoint"`
	Userinfo string   `json:"userinfo_endpoint"`
	JWKS     string   `json:"jwks_uri"`
	Methods  []string `json:"token_endpoint_auth_methods_supported"`
}

func (o *OAuth) Discover(ctx context.Context, issuer string) (d discoveryDoc, err error) {
	issuer = strings.TrimRight(issuer, "/")
	err = o.request(ctx, "GET", issuer+"/.well-known/openid-configuration", nil, "", &d)
	if err != nil {
		return
	}
	if d.Issuer != issuer || !SafeURL(d.Auth) || !SafeURL(d.Token) || !SafeURL(d.Userinfo) || !SafeURL(d.JWKS) {
		err = invalid("invalid OIDC discovery metadata")
	}
	return
}

type StartResult struct {
	Provider     string `json:"provider"`
	State        string `json:"state"`
	AuthorizeURL string `json:"authorize_url"`
	Method       string `json:"code_challenge_method"`
}

func (o *OAuth) Start(ctx context.Context, p api.OAuthProviderDTO, browser string) (StartResult, error) {
	var result StartResult
	if !p.Enabled || p.ClientID == "" || !SafeURL(p.RedirectURI) {
		return result, invalid("provider is disabled or incomplete")
	}
	var jwks, nonce string
	var basic bool
	if p.Provider == "oidc" {
		doc, err := o.Discover(ctx, p.IssuerURL)
		if err != nil {
			return result, err
		}
		p.AuthURL, p.TokenURL, p.UserinfoURL, jwks, nonce = doc.Auth, doc.Token, doc.Userinfo, doc.JWKS, randomString()
		basic = len(doc.Methods) == 0 || slices.Contains(doc.Methods, "client_secret_basic")
	}
	if !SafeURL(p.AuthURL) || !SafeURL(p.TokenURL) || !SafeURL(p.UserinfoURL) {
		return result, invalid("invalid provider endpoints")
	}
	state, verifier := randomString(), randomString()
	hash := sha256.Sum256([]byte(verifier))
	u, _ := url.Parse(p.AuthURL)
	q := u.Query()
	q.Set("client_id", p.ClientID)
	q.Set("redirect_uri", p.RedirectURI)
	q.Set("response_type", "code")
	q.Set("scope", p.Scopes)
	q.Set("state", state)
	if nonce != "" {
		q.Set("nonce", nonce)
	}
	q.Set("code_challenge", base64.RawURLEncoding.EncodeToString(hash[:]))
	q.Set("code_challenge_method", "S256")
	u.RawQuery = q.Encode()
	o.mu.Lock()
	defer o.mu.Unlock()
	now := o.now()
	for k, v := range o.states {
		if !now.Before(v.expires) {
			delete(o.states, k)
		}
	}
	o.states[state] = pending{provider: p, verifier: verifier, browser: browser, nonce: nonce, jwks: jwks, basic: basic, expires: now.Add(10 * time.Minute)}
	return StartResult{p.Provider, state, u.String(), "S256"}, nil
}

type Tokens struct {
	Access  string `json:"access_token"`
	Refresh string `json:"refresh_token"`
}

func (o *OAuth) Callback(ctx context.Context, current api.OAuthProviderDTO, state, browser, code string) (api.UserDTO, Tokens, error) {
	var user api.UserDTO
	var tokens Tokens
	o.mu.Lock()
	v, ok := o.states[state]
	ok = ok && v.provider.Provider == current.Provider && v.provider.UpdatedAt == current.UpdatedAt && browser != "" && v.browser == browser && o.now().Before(v.expires)
	if ok {
		delete(o.states, state)
	}
	o.mu.Unlock()
	if !ok || code == "" {
		return user, tokens, invalid("invalid or expired authorization state")
	}
	p := v.provider
	provider := p.Provider
	secret, err := o.creds.GetToken("oauth-secret-" + provider)
	if err != nil {
		return user, tokens, err
	}
	form := url.Values{"grant_type": {"authorization_code"}, "code": {code}, "client_id": {p.ClientID}, "redirect_uri": {p.RedirectURI}, "code_verifier": {v.verifier}}
	var basic []string
	if secret != "" && v.basic {
		basic = []string{p.ClientID, secret}
	} else if secret != "" {
		form.Set("client_secret", secret)
	}
	var response struct {
		Tokens
		IDToken string `json:"id_token"`
	}
	if err = o.request(ctx, "POST", p.TokenURL, form, "", &response, basic...); err != nil || response.Access == "" {
		return user, Tokens{}, invalid("OAuth token exchange failed")
	}
	tokens = response.Tokens
	var oidcSubject string
	if provider == "oidc" {
		oidcSubject, err = o.verifyID(ctx, v, response.IDToken)
		if err != nil {
			return user, Tokens{}, err
		}
	}
	var profile map[string]json.RawMessage
	if err = o.request(ctx, "GET", p.UserinfoURL, nil, tokens.Access, &profile); err != nil {
		return user, Tokens{}, err
	}
	if provider == "feishu" {
		var data map[string]json.RawMessage
		if json.Unmarshal(profile["data"], &data) == nil && data != nil {
			profile = data
		}
	}
	field := func(names ...string) string {
		for _, name := range names {
			var value string
			if json.Unmarshal(profile[name], &value) == nil && value != "" {
				return value
			}
		}
		return ""
	}
	sub := field("sub")
	switch provider {
	case "oidc":
		if oidcSubject != sub {
			return user, Tokens{}, invalid("OIDC subject mismatch")
		}
		issuerHash := sha256.Sum256([]byte(p.IssuerURL))
		sub = fmt.Sprintf("%x:%s", issuerHash[:16], sub)
	case "github":
		sub = field("id")
		if sub == "" {
			var n json.Number
			if json.Unmarshal(profile["id"], &n) == nil {
				sub = n.String()
			}
		}
	case "feishu":
		sub = field("open_id", "union_id")
	}
	if sub == "" {
		return user, Tokens{}, invalid("OAuth profile has no subject")
	}
	handle := field("login", "preferred_username", "name")
	if handle == "" {
		handle = fmt.Sprintf("%s-%s", provider, sub)
	}
	name := field("name")
	if name == "" {
		name = handle
	}
	user = api.UserDTO{Handle: handle, DisplayName: name, Email: field("email"), AvatarURL: field("avatar_url", "picture"), AuthKind: provider, ExternalSub: sub, Role: "member"}
	return user, tokens, nil
}
func (o *OAuth) StoreTokens(userID string, tokens Tokens) error {
	raw, err := json.Marshal(tokens)
	if err != nil {
		return err
	}
	return o.creds.SetToken("oauth-tokens-"+userID, string(raw))
}

// RS256 is the mandatory signing algorithm for OpenID Connect providers.
// Only keys obtained from this issuer's discovered JWKS may validate its token.
func (o *OAuth) verifyID(ctx context.Context, v pending, token string) (string, error) {
	reject := invalid("invalid OIDC ID token")
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return "", reject
	}
	decode := base64.RawURLEncoding.DecodeString
	hdr, e := decode(parts[0])
	var header struct{ Alg, Kid string }
	if e != nil || json.Unmarshal(hdr, &header) != nil || header.Alg != "RS256" {
		return "", reject
	}
	data, e := decode(parts[1])
	var c struct {
		Iss, Sub, Nonce, Azp string
		Aud                  json.RawMessage
		Exp, Iat             int64
	}
	if e != nil || json.Unmarshal(data, &c) != nil {
		return "", reject
	}
	var audiences []string
	if json.Unmarshal(c.Aud, &audiences) != nil {
		var single string
		if json.Unmarshal(c.Aud, &single) != nil {
			return "", reject
		}
		audiences = []string{single}
	}
	now := o.now().Unix()
	if c.Iss != strings.TrimRight(v.provider.IssuerURL, "/") || c.Sub == "" || c.Nonce != v.nonce || !slices.Contains(audiences, v.provider.ClientID) || c.Exp <= now || c.Iat <= 0 || c.Iat > now+60 || (len(audiences) > 1 || c.Azp != "") && c.Azp != v.provider.ClientID {
		return "", reject
	}
	sig, e := decode(parts[2])
	if e != nil {
		return "", reject
	}
	var set struct {
		Keys []struct{ Kty, Kid, N, E, Use, Alg string }
	}
	if err := o.request(ctx, "GET", v.jwks, nil, "", &set); err != nil {
		return "", err
	}
	digest := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	for _, j := range set.Keys {
		if j.Kty != "RSA" || header.Kid != "" && j.Kid != header.Kid || j.Use != "" && j.Use != "sig" || j.Alg != "" && j.Alg != "RS256" {
			continue
		}
		n, e := decode(j.N)
		if e != nil || len(n) < 256 || len(n) > 1024 {
			continue
		}
		eb, e := decode(j.E)
		if e != nil || len(eb) > 4 {
			continue
		}
		key := rsa.PublicKey{N: new(big.Int).SetBytes(n), E: int(new(big.Int).SetBytes(eb).Uint64())}
		if rsa.VerifyPKCS1v15(&key, crypto.SHA256, digest[:], sig) == nil {
			return c.Sub, nil
		}
	}
	return "", reject
}
