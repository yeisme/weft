package httpapi_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/pkg/apitypes"
)

func (m *mockService) RepoDiff(_ context.Context, id, path string, limit int) (domain.DiffResult, error) {
	return domain.DiffResult{Diff: "-/Users/old/file\n+/home/new/file", Files: []domain.DiffFile{{RelPath: "repo/file", Status: " M"}}}, m.forceErr
}

func (m *mockService) RepoHistory(_ context.Context, id, path string, limit int) ([]domain.CommitEntry, error) {
	return []domain.CommitEntry{{Author: "/Users/alice/account", Subject: "moved /home/local/file", Files: []string{"repo/file"}}}, m.forceErr
}

func (m *mockService) RepoCommit(_ context.Context, id string, in domain.RepoCommitInput) (domain.CommitResult, error) {
	return domain.CommitResult{Branch: "main", CommitHash: "abc", CommittedFiles: in.Paths, Validated: in.Validate == nil || *in.Validate}, m.forceErr
}

func m4Request(s http.Handler, method, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, "http://localhost/api/v1/"+path, strings.NewReader(body))
	rec := httptest.NewRecorder()
	s.ServeHTTP(rec, req)
	return rec
}

type readonlyMock struct{ *mockService }

func (m readonlyMock) Recipes() kernel.RecipeService {
	return &stubRecipeService{checks: map[string]domain.RecipeConformance{"demo": {}}}
}

func (m readonlyMock) Health(context.Context) (kernel.HealthInfo, error) {
	return kernel.HealthInfo{Role: "readonly"}, nil
}

func TestSessionAndReadOnlyCompute(t *testing.T) {
	auth := httpapi.NewAuthManager("persistent-test-token")
	srv := httpapi.NewServer(readonlyMock{newMockService()}, httpapi.Options{Auth: auth, MaxBodyBytes: 80})
	ott, err := auth.IssueOneTimeToken()
	if err != nil {
		t.Fatal(err)
	}
	if r := m4Request(srv, "GET", "auth/status", ""); r.Code != 200 || !strings.Contains(r.Body.String(), `"authenticated":false`) || !strings.Contains(r.Body.String(), `"readonly_mode":true`) {
		t.Fatalf("status: %s", r.Body)
	}
	for _, token := range []string{ott, auth.APIToken()} {
		r := m4Request(srv, "POST", "auth/session", fmt.Sprintf(`{"token":%q}`, token))
		cookies := r.Result().Cookies()
		if r.Code != 200 || len(cookies) != 1 || !cookies[0].HttpOnly || cookies[0].SameSite != http.SameSiteStrictMode || cookies[0].Path != "/" || strings.Contains(r.Body.String(), token) {
			t.Fatalf("session response %d %s", r.Code, r.Body)
		}
		req := httptest.NewRequest("GET", "http://localhost/api/v1/auth/status", nil)
		req.AddCookie(cookies[0])
		w := httptest.NewRecorder()
		srv.ServeHTTP(w, req)
		if !strings.Contains(w.Body.String(), `"authenticated":true`) {
			t.Fatalf("cookie rejected: %s", w.Body)
		}
	}
	if r := m4Request(srv, "POST", "auth/session", fmt.Sprintf(`{"token":%q}`, ott)); r.Code != 403 || !strings.Contains(r.Body.String(), "invalid authentication token") {
		t.Fatalf("replayed token: %d %s", r.Code, r.Body)
	}
	for _, path := range []string{"repos/r/preview", "repos/r/recipes/demo:check", "auth/session", "auth/logout"} {
		for _, guard := range []string{"Host", "Origin", "Sec-Fetch-Site", "body", "chunked"} {
			req := httptest.NewRequest("POST", "http://localhost/api/v1/"+path, strings.NewReader("{}"))
			want := 403
			switch guard {
			case "Host":
				req.Host = "example.org"
			case "Origin":
				req.Header.Set(guard, "https://example.org")
			case "Sec-Fetch-Site":
				req.Header.Set(guard, "cross-site")
			case "chunked":
				req.Body = io.NopCloser(strings.NewReader(strings.Repeat("x", 81)))
				req.ContentLength = -1
				want = 413
			case "body":
				req.ContentLength = 81
				want = 413
			}
			w := httptest.NewRecorder()
			srv.ServeHTTP(w, req)
			if w.Code != want {
				t.Errorf("%s %s: %d", path, guard, w.Code)
			}
		}
	}
	if r := m4Request(srv, "POST", "repos/r/preview", `{"package":"image","solution_id":"hero"}`); r.Code != 200 {
		t.Fatalf("preview: %d %s", r.Code, r.Body)
	}
	if r := m4Request(srv, "POST", "repos/official/recipes/demo:check", "{}"); r.Code != 200 {
		t.Fatal("recipe check required token")
	}
	for _, path := range []string{"repos/r/commit", "repos/r/jobs", "vault/assets:batch", "vault/samples:seed", "repos/r/solutions/preview", "repos/r/recipes/:check", "repos/r/preview/extra", "vault/assets:ingest"} {
		if r := m4Request(srv, "POST", path, "{}"); r.Code != 403 {
			t.Errorf("unauthenticated %s: %d", path, r.Code)
		}
	}
	open := httpapi.NewServer(newMockService(), httpapi.Options{})
	if r := m4Request(open, "POST", "auth/session", "{}"); r.Code != 200 || !strings.Contains(r.Body.String(), `"auth_required":false`) || len(r.Result().Cookies()) != 0 {
		t.Fatalf("open session: %s", r.Body)
	}
	for _, path := range []string{"diff", "history"} {
		if r := m4Request(open, "GET", "repos/r/"+path, ""); r.Code != 200 || strings.Contains(r.Body.String(), "/Users/") || strings.Contains(r.Body.String(), "/home/") {
			t.Fatalf("%s: %s", path, r.Body)
		}
	}
}

func TestSeedVisualFiltersAndBatch(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	v, err := ingest.NewService(ctx, ingest.Config{VaultDir: t.TempDir(), Workers: 2})
	if err != nil {
		t.Fatal(err)
	}
	defer v.Close()
	srv := httpapi.NewServer(&vaultMockService{mockService: newMockService(), vault: v}, httpapi.Options{})
	call := func(method, path, body string, status int, out any) {
		t.Helper()
		r := m4Request(srv, method, path, body)
		if r.Code != status {
			t.Fatalf("%s: %d %s", path, r.Code, r.Body)
		}
		if out != nil {
			if err := json.NewDecoder(r.Body).Decode(out); err != nil {
				t.Fatal(err)
			}
		}
	}
	var seed, retry apitypes.SeedSamplesResponse
	call("POST", "vault/samples:seed", "", 200, &seed)
	if len(seed.CreatedAssets) != 8 || seed.ReusedCount != 0 || seed.Collection == nil || len(seed.Collection.Items) != 4 {
		t.Fatalf("bad seed: %+v", seed)
	}
	call("POST", "vault/samples:seed", "", 200, &retry)
	if len(retry.CreatedAssets) != 0 || retry.ReusedCount != 8 || retry.Collection.ID != seed.Collection.ID {
		t.Fatalf("bad retry: %+v", retry)
	}
	if err := v.WaitIdle(ctx); err != nil {
		t.Fatal(err)
	}
	var cols apitypes.ListCollectionsResponse
	call("GET", "vault/collections", "", 200, &cols)
	if len(cols.Items) != 1 || len(cols.Items[0].Items) != 4 || cols.Items[0].Items[3].BindingRole != "environment_source" {
		t.Fatalf("covers: %+v", cols)
	}
	for query, total := range map[string]int{"aspect=portrait&alpha=true": 2, "aspect=wide&alpha=false&slot=environment_ref": 1, "aspect=square&alpha=true": 3, "collection_id=" + seed.Collection.ID: 4, "collection_id=missing": 0, "alpha=fake": 0, "color=%23C96b4B&color_dist=442": 8} {
		var page apitypes.ListAssetsResponse
		call("GET", "vault/assets?limit=1&"+query, "", 200, &page)
		if page.Total != total || len(page.Items) != min(1, total) || page.Items == nil {
			t.Errorf("%s: total %d items %d", query, page.Total, len(page.Items))
		}
		if total > 1 {
			if page.NextCursor != "1" {
				t.Fatalf("cursor %q", page.NextCursor)
			}
			var next apitypes.ListAssetsResponse
			call("GET", "vault/assets?limit=1&cursor=1&"+query, "", 200, &next)
			if next.Total != total || len(next.Items) != 1 || next.Items[0].ID == page.Items[0].ID {
				t.Fatal("invalid next page")
			}
		}
	}
	for _, query := range []string{"color=abc", "color_dist=0", "color_dist=443", "alpha=yes", "aspect=unknown"} {
		call("GET", "vault/assets?"+query, "", 400, nil)
	}
	id := seed.CreatedAssets[3].ID
	body := fmt.Sprintf(`{"asset_ids":["missing",%q],"qa_status":"approved","remove_tags":[{"ns":"style","value":"editorial"}],"add_tags":[{"ns":"prop","value":"hero"},{"ns":"prop","value":"hero"}],"add_to_collection_id":%q}`, id, seed.Collection.ID)
	var batch apitypes.BatchAssetsResponse
	call("POST", "vault/assets:batch", body, 200, &batch)
	if len(batch.UpdatedIDs) != 1 || len(batch.Failed) != 1 || batch.Failed[0].Code != "NOT_FOUND" || batch.DeletedIDs == nil {
		t.Fatalf("batch: %+v", batch)
	}
	a, err := v.GetAsset(ctx, id)
	if err != nil || len(a.Tags) != 2 || a.Tags[0].NS != "prop" || a.QAStatus != domain.QAApproved {
		t.Fatalf("asset after batch: %+v %v", a, err)
	}
	col, err := v.GetCollection(ctx, seed.Collection.ID)
	if err != nil || len(col.Items) != 5 {
		t.Fatalf("batch collection: %+v %v", col, err)
	}
	for _, body := range []string{`{"asset_ids":[]}`, `{"asset_ids":["a"],"qa_status":"bad"}`, `{"asset_ids":["a"],"remove_tags":[{"ns":"bad tag","value":"test"}]}`} {
		call("POST", "vault/assets:batch", body, 400, nil)
	}
	call("POST", "vault/assets:batch", fmt.Sprintf(`{"asset_ids":[%q],"delete":true}`, id), 200, &batch)
	if len(batch.DeletedIDs) != 1 || batch.UpdatedIDs == nil || batch.Failed == nil {
		t.Fatalf("delete results: %+v", batch)
	}
}
