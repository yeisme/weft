package httpapi_test

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/vault/ingest"
	api "github.com/yeisme/weft/pkg/apitypes"
)

type routeTransport func(*http.Request) (*http.Response, error)

func (rt routeTransport) RoundTrip(r *http.Request) (*http.Response, error) { return rt(r) }

type syncFixture struct {
	s     *httpapi.Server
	vault *ingest.Service
	dir   string
}

func fixture(t *testing.T, name string, tr http.RoundTripper) syncFixture {
	t.Helper()
	dir := t.TempDir()
	v, err := ingest.NewService(t.Context(), ingest.Config{VaultDir: filepath.Join(dir, "vault")})
	if err != nil {
		t.Fatal(err)
	}
	s := httpapi.NewServer(nil, httpapi.Options{VaultService: v, DataDir: dir, APIToken: "admin", AgentHTTPClient: &http.Client{Transport: tr}}, httpapi.RuntimeOptions{Mode: "headless", PublicURL: "https://" + name})
	t.Cleanup(func() { s.Close(); v.Close() })
	return syncFixture{s, v, dir}
}
func checkBody[T any](t *testing.T, r *httptest.ResponseRecorder, status int) T {
	t.Helper()
	if r.Code != status {
		t.Fatalf("HTTP %d, want %d: %s", r.Code, status, r.Body.String())
	}
	var out T
	if err := json.Unmarshal(r.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out
}
func (f syncFixture) call(t *testing.T, method, path string, body any) *httptest.ResponseRecorder {
	t.Helper()
	return doJSONReq(t, f.s, method, "/api/v1/"+path, "admin", body)
}
func TestM15PairedVaultExchangeMergeResolveRevoke(t *testing.T) {
	routes := map[string]http.Handler{}
	tr := routeTransport(func(r *http.Request) (*http.Response, error) {
		s := routes[r.URL.Host]
		if s == nil {
			return nil, fmt.Errorf("unknown peer")
		}
		rec := httptest.NewRecorder()
		s.ServeHTTP(rec, r)
		return rec.Result(), nil
	})
	a, b := fixture(t, "a.test", tr), fixture(t, "b.test", tr)
	routes["a.test"], routes["b.test"] = a.s, b.s
	cfg := checkBody[api.RuntimeInfoDTO](t, a.call(t, "PUT", "runtime/sync-config", map[string]any{"device_name": "Vault A", "lan_sync_enabled": false}), 200)
	if cfg.LANSyncEnabled || cfg.DeviceName != "Vault A" || cfg.LANPort != 18999 {
		t.Fatal(cfg)
	}
	offer := checkBody[api.PairingDTO](t, b.call(t, "POST", "sync/pairing:create", nil), 201)
	pair := checkBody[struct{ Peer api.SyncDeviceDTO }](t, a.call(t, "POST", "sync/pairing:claim", map[string]string{"endpoint_url": "https://b.test", "pair_code": offer.PairCode}), 201).Peer
	if !pair.HasKey || pair.DeviceID != offer.DeviceID {
		t.Fatal(pair)
	}
	key, err := agent.NewCredentials(a.dir).GetToken("sync-hmac-" + pair.DeviceID)
	if err != nil || key == "" {
		t.Fatal("pair key missing")
	}
	if r := a.call(t, "GET", "sync/peers", nil); bytes.Contains(r.Body.Bytes(), []byte(key)) {
		t.Fatal("key in response")
	}
	// Exercise the regular capture and store writers, including normalized tags.
	asset := checkBody[struct{ Asset api.AssetDTO }](t, a.call(t, "POST", "capture/snippet", map[string]any{"title": "sample", "content": "hello sync", "mime": "text/plain", "tags": []string{"example"}}), 201).Asset
	db := a.vault.Store().DB()
	if _, err = db.Exec("INSERT INTO topics(id,slug,name,created_at,updated_at) VALUES ('top-fixture','fixture','Example',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP); INSERT INTO creator_projects(id,slug,title,created_at,updated_at) VALUES('prj-fixture','demo','Demo',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP); INSERT INTO creator_tasks(id,title,topic_id,project_id,created_at,updated_at) VALUES('tsk-fixture','Original','top-fixture','prj-fixture',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP); INSERT INTO canvas_nodes(id,kind,title,created_at,updated_at) VALUES('node-fixture','note','Note',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)"); err != nil {
		t.Fatal(err)
	}
	syncNow := func() api.SyncResultDTO {
		t.Helper()
		return checkBody[api.SyncResultDTO](t, a.call(t, "POST", "sync/peers/"+pair.ID+":sync", nil), 200)
	}
	first := syncNow()
	if first.Pushed < 5 || first.BlobsTransferred != 1 {
		t.Fatalf("transfer: %+v", first)
	}
	if asset.ID == "" {
		t.Fatal("capture response lacks asset")
	}
	stored, err := b.vault.Store().GetAsset(t.Context(), asset.ID)
	if err != nil || stored.Title != "sample" || len(stored.Tags) == 0 {
		t.Fatalf("remote asset %+v %v", stored, err)
	}
	f, err := b.vault.CAS().OpenObject(stored.BlobSHA256)
	if err != nil {
		t.Fatal(err)
	}
	data, err := io.ReadAll(f)
	f.Close()
	if err != nil || string(data) != "hello sync" {
		t.Fatalf("wrong blob %q %v", data, err)
	}
	run := func(f syncFixture, sql string) {
		t.Helper()
		if _, err := f.vault.Store().DB().Exec(sql); err != nil {
			t.Fatal(err)
		}
	}
	run(a, "UPDATE creator_tasks SET title='Mine' WHERE id='tsk-fixture'")
	run(b, "UPDATE creator_tasks SET priority='p0' WHERE id='tsk-fixture'")
	merged := syncNow()
	if merged.AutoMerged == 0 || merged.ConflictsCreated != 0 {
		t.Fatalf("disjoint edits: %+v", merged)
	}
	for _, f := range []syncFixture{a, b} {
		v, err := f.vault.Store().GetTask(t.Context(), "tsk-fixture")
		if err != nil || v.Title != "Mine" || v.Priority != "p0" {
			t.Fatalf("unexpected merged task %+v %v", v, err)
		}
	}
	run(a, "UPDATE creator_tasks SET title='A' WHERE id='tsk-fixture'")
	run(b, "UPDATE creator_tasks SET title='B' WHERE id='tsk-fixture'")
	clashed := syncNow()
	if clashed.ConflictsCreated == 0 {
		t.Fatal("missing concurrent edit conflict")
	}
	cs := checkBody[struct{ Conflicts []api.SyncConflictDTO }](t, a.call(t, "GET", "sync/conflicts?status=open", nil), 200)
	if len(cs.Conflicts) == 0 {
		t.Fatal("missing local conflict")
	}
	c := cs.Conflicts[0]
	if c.LocalSnapshot["title"] != "A" || c.RemoteSnapshot["title"] != "B" || c.BaseSnapshot["title"] != "Mine" {
		t.Fatalf("conflict snapshots: %+v", c)
	}
	res := checkBody[struct {
		CopyID   string `json:"created_copy_id"`
		Conflict api.SyncConflictDTO
	}](t, a.call(t, "POST", "sync/conflicts/"+c.ID+":resolve", map[string]string{"strategy": "keep_both"}), 200)
	if res.CopyID == "" || res.Conflict.Status != "resolved_both" {
		t.Fatal(res)
	}
	run(a, "DELETE FROM canvas_nodes WHERE id='node-fixture'")
	syncNow()
	if _, err = b.vault.Store().GetCanvasNode(t.Context(), "node-fixture"); err == nil {
		t.Fatal("remote delete missing")
	}
	replay := syncNow()
	if replay.Pulled != 0 || replay.Pushed != 0 || replay.ConflictsCreated != 0 {
		t.Fatalf("non-idempotent sync %+v", replay)
	}
	if r := a.call(t, "DELETE", "sync/peers/"+pair.ID, nil); r.Code != 200 {
		t.Fatal(r.Body.String())
	}
	if r := a.call(t, "POST", "sync/peers/"+pair.ID+":sync", nil); r.Code == 200 {
		t.Fatal("revoked peer accepted")
	}
}
func TestM15OAuthCookieAndPKCE(t *testing.T) {
	const secret = "only-in-test-credential-store"
	const access = "access-test-value"
	const refresh = "refresh-test-value"
	var challenge string
	tr := routeTransport(func(r *http.Request) (*http.Response, error) {
		var response any
		switch r.URL.Path {
		case "/token":
			if err := r.ParseForm(); err != nil {
				t.Fatal(err)
			}
			hash := sha256.Sum256([]byte(r.Form.Get("code_verifier")))
			if base64.RawURLEncoding.EncodeToString(hash[:]) != challenge || r.Form.Get("client_secret") != secret {
				t.Fatal("invalid PKCE exchange")
			}
			response = map[string]string{"access_token": access, "refresh_token": refresh}
		case "/profile":
			if r.Header.Get("Authorization") != "Bearer "+access {
				t.Fatal("missing access token")
			}
			response = map[string]any{"id": 42, "name": "Test Creator", "login": "creator"}
		default:
			t.Fatalf("unexpected provider URL %v", r.URL)
		}
		raw, _ := json.Marshal(response)
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(raw)), Header: http.Header{}}, nil
	})
	f := fixture(t, "hub.test", tr)
	p := f.call(t, "PUT", "auth/oauth/providers/github", map[string]any{"enabled": true, "client_id": "test-client", "client_secret": secret, "auth_url": "https://identity.test/authorize", "token_url": "https://identity.test/token", "userinfo_url": "https://identity.test/profile", "redirect_uri": "https://hub.test/api/v1/auth/oauth/github/callback"})
	provider := checkBody[struct{ Provider api.OAuthProviderDTO }](t, p, 200)
	if !provider.Provider.HasSecret || strings.Contains(p.Body.String(), secret) {
		t.Fatal("invalid provider credential response")
	}
	s := f.call(t, "POST", "auth/oauth/github:start", nil)
	start := checkBody[struct {
		State string
		URL   string `json:"authorize_url"`
	}](t, s, 200)
	u, err := url.Parse(start.URL)
	if err != nil {
		t.Fatal(err)
	}
	challenge = u.Query().Get("code_challenge")
	if challenge == "" || u.Query().Get("code_challenge_method") != "S256" {
		t.Fatal("missing PKCE challenge")
	}
	callback := func() *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", "https://hub.test/api/v1/auth/oauth/github/callback?code=test&state="+start.State, nil)
		for _, c := range s.Result().Cookies() {
			req.AddCookie(c)
		}
		req.Header.Set("Sec-Fetch-Site", "cross-site")
		r := httptest.NewRecorder()
		f.s.ServeHTTP(r, req)
		return r
	}
	finish := callback()
	out := checkBody[struct {
		User   api.UserDTO
		Issued bool `json:"session_issued"`
	}](t, finish, 200)
	if !out.Issued || out.User.ExternalSub != "42" {
		t.Fatal(out)
	}
	if replay := callback(); replay.Code == 200 {
		t.Fatal("OAuth state replay succeeded")
	}
	var cookie *http.Cookie
	for _, c := range finish.Result().Cookies() {
		if c.Name == httpapi.SessionCookieName {
			cookie = c
		}
	}
	if cookie == nil || !cookie.HttpOnly {
		t.Fatal("missing HttpOnly session")
	}
	req := httptest.NewRequest("GET", "https://hub.test/api/v1/auth/me", nil)
	req.AddCookie(cookie)
	r := httptest.NewRecorder()
	f.s.ServeHTTP(r, req)
	me := checkBody[struct{ User api.UserDTO }](t, r, 200)
	if me.User.ID != out.User.ID {
		t.Fatal(me)
	}
	for _, file := range []string{"weft.db", "weft.db-wal"} {
		raw, err := os.ReadFile(filepath.Join(f.dir, "vault", file))
		if err != nil && (file == "weft.db" || !os.IsNotExist(err)) {
			t.Fatal(err)
		}
		for _, value := range []string{secret, access, refresh} {
			if bytes.Contains(raw, []byte(value)) {
				t.Fatal("secret in SQLite")
			}
		}
	}
	info, err := os.Stat(filepath.Join(f.dir, "provider_credentials.json"))
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatal("unsafe credential permissions")
	}
}
