package httpapi_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

type stubRecipeService struct {
	recipes map[string]domain.Recipe
	checks  map[string]domain.RecipeConformance
}

func (s *stubRecipeService) ListRecipes(_ context.Context, repoID string) ([]domain.Recipe, error) {
	if repoID != "official" {
		return nil, domain.NewError(domain.ErrNotFound, "repo not found")
	}
	out := make([]domain.Recipe, 0, len(s.recipes))
	for _, r := range s.recipes {
		out = append(out, r)
	}
	return out, nil
}

func (s *stubRecipeService) GetRecipe(_ context.Context, repoID, recipeID string) (domain.Recipe, error) {
	if repoID != "official" {
		return domain.Recipe{}, domain.NewError(domain.ErrNotFound, "repo not found")
	}
	r, ok := s.recipes[recipeID]
	if !ok {
		return domain.Recipe{}, domain.NewError(domain.ErrNotFound, "recipe not found")
	}
	return r, nil
}

func (s *stubRecipeService) CheckRecipe(_ context.Context, repoID, recipeID string) (domain.RecipeConformance, error) {
	if repoID != "official" {
		return domain.RecipeConformance{}, domain.NewError(domain.ErrNotFound, "repo not found")
	}
	c, ok := s.checks[recipeID]
	if !ok {
		return domain.RecipeConformance{}, domain.NewError(domain.ErrNotFound, "recipe not found")
	}
	return c, nil
}

type stubEvidenceStore struct {
	mu            sync.Mutex
	currentDigest string
	records       []domain.RenderEvidence
}

func (e *stubEvidenceStore) RecordEvidence(_ context.Context, ev domain.RenderEvidence, forceStale bool) (domain.RenderEvidence, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.currentDigest != "" && ev.TemplateDigest != e.currentDigest {
		if !forceStale {
			return domain.RenderEvidence{}, domain.NewError(domain.ErrStaleTemplateDigest, "template_digest does not match current template")
		}
		ev.StaleDigest = true
	}
	ev.ID = fmt.Sprintf("ev_%03d", len(e.records)+1)
	ev.CreatedAt = time.Unix(1700000100, 0).UTC()
	e.records = append(e.records, ev)
	return ev, nil
}

func (e *stubEvidenceStore) GetEvidence(_ context.Context, id string) (domain.RenderEvidence, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	for _, r := range e.records {
		if r.ID == id {
			return r, nil
		}
	}
	return domain.RenderEvidence{}, domain.NewError(domain.ErrNotFound, "evidence not found")
}

func (e *stubEvidenceStore) SummarizeEvidence(context.Context, string) ([]domain.SolutionEvidenceSummary, error) {
	return nil, nil
}

func (e *stubEvidenceStore) ListEvidence(_ context.Context, q kernel.ListEvidenceQuery) ([]domain.RenderEvidence, error) {
	e.mu.Lock()
	defer e.mu.Unlock()
	out := make([]domain.RenderEvidence, 0, len(e.records))
	for _, r := range e.records {
		if q.SolutionRef != "" && r.SolutionRef != q.SolutionRef {
			continue
		}
		if q.Role != "" && r.Role != q.Role {
			continue
		}
		if q.Locale != "" && r.Locale != q.Locale {
			continue
		}
		if q.Canonical != nil && r.Canonical != *q.Canonical {
			continue
		}
		out = append(out, r)
		if q.Limit > 0 && len(out) >= q.Limit {
			break
		}
	}
	return out, nil
}

type m3MockService struct {
	*mockService
	recipes  kernel.RecipeService
	evidence kernel.EvidenceStore
}

func (m *m3MockService) Recipes() kernel.RecipeService  { return m.recipes }
func (m *m3MockService) Evidence() kernel.EvidenceStore { return m.evidence }

func newM3TestServer() (*httpapi.Server, *stubEvidenceStore) {
	rs := &stubRecipeService{
		recipes: map[string]domain.Recipe{
			"frontend-taste-v1": {
				ID:            "frontend-taste-v1",
				SchemaVersion: "promptrepo.recipe.v0.1",
				RelPath:       "recipes/frontend-taste-v1.json",
				Steps: []domain.RecipeStep{
					{ID: "extract", Ref: "promptrepo://official/design/taste-extract-beta@1.0.0-beta.1?locale=en", Role: "main", Locale: "en", Layer: 0},
					{
						ID:     "brief",
						Ref:    "promptrepo://official/design/frontend-taste-brief-beta@1.0.0-beta.1?locale=en",
						Role:   "main",
						Locale: "en",
						Bindings: []domain.RecipeBinding{
							{Input: "taste_context", SourceKind: "step_output", FromStep: "extract", FromField: "output"},
						},
						Layer: 1,
					},
				},
				Edges: []domain.RecipeEdge{
					{From: "extract", To: "brief", Kind: domain.RecipeEdgeImplicit, Field: "taste_context"},
				},
				Layers:   [][]string{{"extract"}, {"brief"}},
				HasCycle: false,
			},
		},
		checks: map[string]domain.RecipeConformance{
			"frontend-taste-v1": {
				SchemaVersion: "promptrepo.recipe-conformance.v1",
				Conformant:    true,
				Valid:         true,
				Order:         []string{"extract", "brief"},
				Findings: []domain.RecipeFinding{
					{Code: "REQUIRED_INPUT_UNBOUND", Severity: "warning", Step: "extract", Field: "url", Message: "runtime input required"},
				},
			},
		},
	}

	es := &stubEvidenceStore{
		currentDigest: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
		records: []domain.RenderEvidence{
			{
				ID:                    "ev_seed_1",
				OutputAssetID:         "ast_out_1",
				SolutionRef:           "promptrepo://official/image/hero-beta@1.0.0-beta.1",
				Role:                  "main",
				Locale:                "en",
				TemplateDigest:        "sha256:1111111111111111111111111111111111111111111111111111111111111111",
				VariablesRedactedJSON: json.RawMessage(`{"subject":"portrait"}`),
				VariablesDigest:       "sha256:aaaa",
				Canonical:             true,
				QAStatus:              domain.QAApproved,
				CreatedAt:             time.Unix(1700000000, 0).UTC(),
			},
			{
				ID:                    "ev_seed_2",
				OutputAssetID:         "ast_out_2",
				SolutionRef:           "promptrepo://official/image/hero-beta@1.0.0-beta.1",
				Role:                  "preview",
				Locale:                "en",
				TemplateDigest:        "sha256:1111111111111111111111111111111111111111111111111111111111111111",
				VariablesRedactedJSON: json.RawMessage(`{"subject":"draft"}`),
				VariablesDigest:       "sha256:bbbb",
				Canonical:             false,
				QAStatus:              domain.QARejected,
				FailureTags:           []string{"plastic_skin"},
				CreatedAt:             time.Unix(1700000050, 0).UTC(),
			},
		},
	}

	svc := &m3MockService{
		mockService: newMockService(),
		recipes:     rs,
		evidence:    es,
	}
	srv := httpapi.NewServer(svc, httpapi.Options{
		APIToken: "test-token",
	})
	return srv, es
}

func TestRecipesRoutes(t *testing.T) {
	srv, _ := newM3TestServer()

	// 1. GET /api/v1/repos/{r}/recipes
	req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/repos/official/recipes", nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /recipes status=%d body=%s", rec.Code, rec.Body.String())
	}
	var listResp apitypes.ListRecipesResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &listResp); err != nil {
		t.Fatalf("decode list recipes: %v", err)
	}
	if len(listResp.Items) != 1 || listResp.Items[0].ID != "frontend-taste-v1" || listResp.Items[0].StepCount != 2 || listResp.Items[0].EdgeCount != 1 {
		t.Fatalf("unexpected list recipes response: %+v", listResp)
	}

	// 2. GET /api/v1/repos/{r}/recipes/{id}
	req = httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/repos/official/recipes/frontend-taste-v1", nil)
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /recipes/{id} status=%d body=%s", rec.Code, rec.Body.String())
	}
	var detail apitypes.RecipeDetailDTO
	if err := json.Unmarshal(rec.Body.Bytes(), &detail); err != nil {
		t.Fatalf("decode recipe detail: %v", err)
	}
	if len(detail.Edges) != 1 || detail.Edges[0].Kind != "implicit" || len(detail.Layers) != 2 {
		t.Fatalf("unexpected recipe detail: %+v", detail)
	}

	// 3. POST /api/v1/repos/{r}/recipes/{id}:check
	req = httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos/official/recipes/frontend-taste-v1:check", nil)
	req.Header.Set(httpapi.TokenHeaderName, "test-token")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /recipes/{id}:check status=%d body=%s", rec.Code, rec.Body.String())
	}
	var checkResp apitypes.CheckRecipeResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &checkResp); err != nil {
		t.Fatalf("decode check response: %v", err)
	}
	if checkResp.RecipeID != "frontend-taste-v1" || !checkResp.Conformance.Conformant || !checkResp.Conformance.Valid || len(checkResp.Conformance.Order) != 2 {
		t.Fatalf("unexpected check response: %+v", checkResp)
	}

	// 4. Unknown action suffix returns 404 NOT_FOUND.
	req = httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos/official/recipes/frontend-taste-v1:run", nil)
	req.Header.Set(httpapi.TokenHeaderName, "test-token")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("POST unknown recipe action status=%d want 404", rec.Code)
	}

	// 5. Unavailable RecipeService / EvidenceStore returns 503 DAEMON_REQUIRED.
	unavailSrv := httpapi.NewServer(newMockService(), httpapi.Options{APIToken: "test-token"})
	for _, path := range []string{"/api/v1/repos/official/recipes", "/api/v1/vault/evidence"} {
		req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990"+path, nil)
		rec := httptest.NewRecorder()
		unavailSrv.ServeHTTP(rec, req)
		if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), string(domain.ErrDaemonRequired)) {
			t.Fatalf("GET %s without service status=%d body=%s, want 503 DAEMON_REQUIRED", path, rec.Code, rec.Body.String())
		}
	}
}

func TestEvidenceRoutesAndImmutability(t *testing.T) {
	srv, _ := newM3TestServer()

	// 1. GET /api/v1/vault/evidence with query filters (?asset_id=&solution_ref=&role=&qa=)
	req := httptest.NewRequest(http.MethodGet,
		"http://127.0.0.1:18990/api/v1/vault/evidence?asset_id=ast_out_1&solution_ref=promptrepo://official/image/hero-beta@1.0.0-beta.1&role=main&qa=approved",
		nil)
	rec := httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /vault/evidence status=%d body=%s", rec.Code, rec.Body.String())
	}
	var listResp apitypes.ListEvidenceResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &listResp); err != nil {
		t.Fatalf("decode list evidence: %v", err)
	}
	if len(listResp.Items) != 1 || listResp.Items[0].ID != "ev_seed_1" {
		t.Fatalf("unexpected filtered evidence: %+v", listResp.Items)
	}

	// 2. POST /api/v1/vault/evidence -> 201 Created
	goodBody := `{
		"output_asset_id": "ast_out_3",
		"solution_ref": "promptrepo://official/image/hero-beta@1.0.0-beta.1",
		"role": "main",
		"locale": "en",
		"template_digest": "sha256:1111111111111111111111111111111111111111111111111111111111111111",
		"variables": {"subject": "studio portrait"},
		"provider": "eikona",
		"model": "flux-pro",
		"canonical": true,
		"qa_status": "approved"
	}`
	req = httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/vault/evidence", bytes.NewBufferString(goodBody))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(httpapi.TokenHeaderName, "test-token")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("POST /vault/evidence status=%d want 201 body=%s", rec.Code, rec.Body.String())
	}
	var created apitypes.RenderEvidenceDTO
	if err := json.Unmarshal(rec.Body.Bytes(), &created); err != nil {
		t.Fatalf("decode created evidence: %v", err)
	}
	if created.ID == "" || created.OutputAssetID != "ast_out_3" || created.StaleDigest {
		t.Fatalf("unexpected created evidence: %+v", created)
	}

	// 2b. GET /api/v1/vault/evidence/{id} retrieves the recorded item and returns 404 for unknown IDs.
	req = httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/evidence/"+created.ID, nil)
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || httpapi.ContainsHostAbsolutePath(rec.Body.String()) {
		t.Fatalf("GET /vault/evidence/{id} status=%d body=%s", rec.Code, rec.Body.String())
	}
	req = httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/vault/evidence/ev_missing", nil)
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("GET /vault/evidence/ev_missing status=%d want 404", rec.Code)
	}

	// 3. POST /api/v1/vault/evidence with stale digest and force=false -> 409 STALE_TEMPLATE_DIGEST
	staleBody := `{
		"output_asset_id": "ast_out_4",
		"solution_ref": "promptrepo://official/image/hero-beta@1.0.0-beta.1",
		"role": "main",
		"locale": "en",
		"template_digest": "sha256:9999999999999999999999999999999999999999999999999999999999999999",
		"variables": {"subject": "stale"}
	}`
	req = httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/vault/evidence", bytes.NewBufferString(staleBody))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(httpapi.TokenHeaderName, "test-token")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), string(domain.ErrStaleTemplateDigest)) {
		t.Fatalf("stale POST status=%d body=%s, want 409 STALE_TEMPLATE_DIGEST", rec.Code, rec.Body.String())
	}

	// 4. POST /api/v1/vault/evidence with stale digest and force=true -> 201 Created with stale_digest=true
	forcedStaleBody := `{
		"output_asset_id": "ast_out_4",
		"solution_ref": "promptrepo://official/image/hero-beta@1.0.0-beta.1",
		"role": "main",
		"locale": "en",
		"template_digest": "sha256:9999999999999999999999999999999999999999999999999999999999999999",
		"variables": {"subject": "stale-forced"},
		"force": true
	}`
	req = httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/vault/evidence", bytes.NewBufferString(forcedStaleBody))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set(httpapi.TokenHeaderName, "test-token")
	rec = httptest.NewRecorder()
	srv.ServeHTTP(rec, req)
	if rec.Code != http.StatusCreated {
		t.Fatalf("forced stale POST status=%d body=%s, want 201", rec.Code, rec.Body.String())
	}
	var forcedDTO apitypes.RenderEvidenceDTO
	if err := json.Unmarshal(rec.Body.Bytes(), &forcedDTO); err != nil || !forcedDTO.StaleDigest {
		t.Fatalf("expected stale_digest=true, got %+v (err=%v)", forcedDTO, err)
	}

	// 5. POST with forbidden provider_payload or API key/credentials -> 400 INVALID_ARGUMENT
	for name, badPayload := range map[string]string{
		"top_level_provider_payload": `{
			"output_asset_id": "ast_out_5",
			"solution_ref": "promptrepo://official/image/hero-beta@1.0.0-beta.1",
			"role": "main",
			"locale": "en",
			"template_digest": "sha256:1111111111111111111111111111111111111111111111111111111111111111",
			"provider_payload": {"raw": "secret"}
		}`,
		"variables_api_key": `{
			"output_asset_id": "ast_out_5",
			"solution_ref": "promptrepo://official/image/hero-beta@1.0.0-beta.1",
			"role": "main",
			"locale": "en",
			"template_digest": "sha256:1111111111111111111111111111111111111111111111111111111111111111",
			"variables": {"api_key": "live-key"}
		}`,
		"variables_bearer_token": `{
			"output_asset_id": "ast_out_5",
			"solution_ref": "promptrepo://official/image/hero-beta@1.0.0-beta.1",
			"role": "main",
			"locale": "en",
			"template_digest": "sha256:1111111111111111111111111111111111111111111111111111111111111111",
			"variables": {"note": "Bearer eyJhbGciOiJIUzI1NiJ9"}
		}`,
		"variables_sk_secret": `{
			"output_asset_id": "ast_out_5",
			"solution_ref": "promptrepo://official/image/hero-beta@1.0.0-beta.1",
			"role": "main",
			"locale": "en",
			"template_digest": "sha256:1111111111111111111111111111111111111111111111111111111111111111",
			"variables": {"token_val": "sk-test-123456"}
		}`,
	} {
		t.Run("forbidden_"+name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/vault/evidence", bytes.NewBufferString(badPayload))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set(httpapi.TokenHeaderName, "test-token")
			rec := httptest.NewRecorder()
			srv.ServeHTTP(rec, req)
			if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), string(domain.ErrInvalidArgument)) {
				t.Fatalf("%s status=%d body=%s, want 400 INVALID_ARGUMENT", name, rec.Code, rec.Body.String())
			}
		})
	}

	// 6. PUT / PATCH / DELETE on /api/v1/vault/evidence/{id} MUST strictly return 409 EVIDENCE_IMMUTABLE.
	for _, method := range []string{http.MethodPut, http.MethodPatch, http.MethodDelete} {
		t.Run("immutable_"+method, func(t *testing.T) {
			req := httptest.NewRequest(method, "http://127.0.0.1:18990/api/v1/vault/evidence/ev_seed_1", bytes.NewBufferString(`{"qa_status":"rejected"}`))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set(httpapi.TokenHeaderName, "test-token")
			rec := httptest.NewRecorder()
			srv.ServeHTTP(rec, req)
			if rec.Code != http.StatusConflict {
				t.Fatalf("%s /vault/evidence/{id} status=%d want 409 body=%s", method, rec.Code, rec.Body.String())
			}
			var env apitypes.ErrorEnvelope
			if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
				t.Fatalf("decode error envelope: %v", err)
			}
			if env.Error.Code != string(domain.ErrEvidenceImmutable) {
				t.Fatalf("%s error code=%q want %q", method, env.Error.Code, domain.ErrEvidenceImmutable)
			}
		})
	}
}
