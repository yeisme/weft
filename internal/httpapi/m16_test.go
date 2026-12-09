package httpapi_test

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/license"
	"github.com/yeisme/weft/pkg/apitypes"
)

func TestM16LicenseStatusTrialAndBrandingGate(t *testing.T) {
	srv, _ := newTestServer(t)
	t.Setenv("WEFT_ENTITLEMENT_MODE", "enforced")
	rec := doJSONReq(t, srv, http.MethodGet, "/api/v1/license/status", "", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("status: %d %s", rec.Code, rec.Body.String())
	}
	var status apitypes.EntitlementsDTO
	if err := json.Unmarshal(rec.Body.Bytes(), &status); err != nil {
		t.Fatal(err)
	}
	if status.Tier != "free" || status.Limits.MaxWorkspaces != 1 {
		t.Fatalf("status=%+v", status)
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/auth/workspaces", "test-token", map[string]string{"name": "Second", "slug": "second"})
	if rec.Code != http.StatusPaymentRequired || !strings.Contains(rec.Body.String(), `"feature":"max_workspaces"`) {
		t.Fatalf("workspace gate: %d %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/acp/remote/nodes", "test-token", map[string]string{"name": "remote"})
	if rec.Code != http.StatusPaymentRequired || !strings.Contains(rec.Body.String(), `"feature":"remote_acp"`) {
		t.Fatalf("remote ACP gate: %d %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/projects", "test-token", map[string]string{"title": "M16 pack"})
	if rec.Code != http.StatusCreated {
		t.Fatalf("project create: %d %s", rec.Code, rec.Body.String())
	}
	var project apitypes.CreatorProjectDTO
	if err := json.Unmarshal(rec.Body.Bytes(), &project); err != nil {
		t.Fatal(err)
	}
	rec = doJSONReq(t, srv, http.MethodPatch, "/api/v1/projects/"+project.ID, "test-token", apitypes.PatchProjectRequest{HideBranding: boolPtr(true)})
	if rec.Code != http.StatusPaymentRequired || !strings.Contains(rec.Body.String(), `"feature":"white_label_branding"`) {
		t.Fatalf("branding gate: %d %s", rec.Code, rec.Body.String())
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/license/trial:start", "test-token", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("trial: %d %s", rec.Code, rec.Body.String())
	}
	var trial apitypes.EntitlementsDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &trial)
	if !trial.TrialActive || !trial.ProActive {
		t.Fatalf("trial=%+v", trial)
	}
	rec = doJSONReq(t, srv, http.MethodPatch, "/api/v1/projects/missing", "test-token", apitypes.PatchProjectRequest{HideBranding: boolPtr(true)})
	if rec.Code != http.StatusNotFound {
		t.Fatalf("pro branding missing project: %d %s", rec.Code, rec.Body.String())
	}
}

func TestM16LicenseKeyActivation(t *testing.T) {
	srv, _ := newTestServer(t)
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	t.Setenv("WEFT_LICENSE_PUBKEY", hex.EncodeToString(pub))
	key, err := license.Issue(priv, license.Payload{Plan: "pro", Holder: "M16", IssuedAt: time.Now().UTC().Format(time.RFC3339)})
	if err != nil {
		t.Fatal(err)
	}
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/license/activate", "test-token", map[string]string{"license_key": key})
	if rec.Code != http.StatusOK {
		t.Fatalf("activate: %d %s", rec.Code, rec.Body.String())
	}
}

func TestM16LocalClaimIsIdempotent(t *testing.T) {
	srv, _ := newTestServer(t)
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/auth/users", "test-token", map[string]string{"handle": "claim-user", "display_name": "Claim User"})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create user: %d %s", rec.Code, rec.Body.String())
	}
	var created struct {
		User apitypes.UserDTO `json:"user"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/auth/users/switch", "test-token", map[string]string{"user_id": created.User.ID})
	if rec.Code != http.StatusOK {
		t.Fatalf("switch user: %d %s", rec.Code, rec.Body.String())
	}
	cookies := rec.Result().Cookies()
	if len(cookies) == 0 {
		t.Fatalf("switch did not issue identity session")
	}
	for i := 0; i < 2; i++ {
		req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1/api/v1/auth/claim-local", nil)
		req.Header.Set(httpapi.TokenHeaderName, "test-token")
		req.AddCookie(cookies[0])
		claimRec := httptest.NewRecorder()
		srv.ServeHTTP(claimRec, req)
		if claimRec.Code != http.StatusOK || !strings.Contains(claimRec.Body.String(), `"claimed":true`) {
			t.Fatalf("claim %d: %d %s", i, claimRec.Code, claimRec.Body.String())
		}
	}
}

func boolPtr(v bool) *bool { return &v }
