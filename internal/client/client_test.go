package client_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/pkg/apitypes"
)

type roundtripFakeServer struct {
	mu        sync.Mutex
	token     string
	repos     map[string]apitypes.RepoDTO
	solutions map[string]apitypes.SolutionDetailDTO
	files     map[string]apitypes.FileContentDTO
	jobs      map[string]apitypes.JobDTO
}

func newRoundtripFakeServer(token string) *roundtripFakeServer {
	rawPrompt := "# Portrait\nRender {{subject}} with crisp lighting.\n"
	sum := sha256.Sum256([]byte(rawPrompt))
	shaHex := hex.EncodeToString(sum[:])

	solKey := apitypes.SolutionKeyDTO{Repo: "official", Package: "image", ID: "portrait-beta"}
	return &roundtripFakeServer{
		token: token,
		repos: map[string]apitypes.RepoDTO{
			"official": {ID: "official", DisplayLabel: "Official", DefaultLocale: "en", GitBranch: "main"},
		},
		solutions: map[string]apitypes.SolutionDetailDTO{
			"official/image/portrait-beta": {
				Key:      solKey,
				Version:  "1.0.0-beta.1",
				Category: "image",
				Maturity: "beta",
				Rights:   "internal",
				Locales:  map[string]apitypes.LocaleTextDTO{"en": {Title: "Portrait", Summary: "Portrait prompt"}},
				Roles: []apitypes.RoleDTO{
					{
						Name: "main",
						Templates: []apitypes.TemplateVariantDTO{
							{Locale: "en", RelPath: "prompts/main.en.md", Media: []string{"image"}, Consumers: []string{"eikona"}},
						},
					},
				},
				Revision: apitypes.RevisionDTO{Value: "rev:r1", Merkle: "r1", ETag: `"rev:r1"`},
			},
		},
		files: map[string]apitypes.FileContentDTO{
			"official/image/portrait-beta/prompts/main.en.md": {
				RelPath: "prompts/main.en.md",
				Content: rawPrompt,
				SHA256:  shaHex,
				ETag:    fmt.Sprintf(`"sha256:%s"`, shaHex),
			},
		},
		jobs: make(map[string]apitypes.JobDTO),
	}
}

func (s *roundtripFakeServer) writeErr(w http.ResponseWriter, status int, code, msg string, details map[string]any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(apitypes.ErrorEnvelope{
		Error: apitypes.ErrorDetail{Code: code, Message: msg, Details: details},
	})
}

func (s *roundtripFakeServer) requireMutatingToken(w http.ResponseWriter, r *http.Request) bool {
	if r.Method == http.MethodGet || r.Method == http.MethodHead {
		return true
	}
	if s.token != "" && r.Header.Get(client.TokenHeaderName) != s.token {
		s.writeErr(w, http.StatusForbidden, "FORBIDDEN_ORIGIN", "missing or invalid token", nil)
		return false
	}
	return true
}

func (s *roundtripFakeServer) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/health", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(apitypes.HealthResponse{
			Version: "0.1.0-m1", API: apitypes.APIVersion, Role: "leader", Mode: "rw", StartedAt: time.Now().UTC(),
		})
	})
	mux.HandleFunc("GET /api/v1/dependencies", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"items": []client.DependencyStatus{
				{Name: "template-registry", Found: true, Version: "v0.7.0", Source: "bundled"},
			},
		})
	})
	mux.HandleFunc("GET /api/v1/repos", func(w http.ResponseWriter, _ *http.Request) {
		s.mu.Lock()
		defer s.mu.Unlock()
		items := make([]apitypes.RepoDTO, 0, len(s.repos))
		for _, r := range s.repos {
			items = append(items, r)
		}
		_ = json.NewEncoder(w).Encode(apitypes.ListReposResponse{Items: items})
	})
	mux.HandleFunc("POST /api/v1/repos", func(w http.ResponseWriter, r *http.Request) {
		if !s.requireMutatingToken(w, r) {
			return
		}
		var req apitypes.RegisterRepoRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			s.writeErr(w, http.StatusBadRequest, "INVALID_ARGUMENT", "bad json", nil)
			return
		}
		s.mu.Lock()
		dto := apitypes.RepoDTO{ID: req.ID, DisplayLabel: req.DisplayLabel}
		s.repos[dto.ID] = dto
		s.mu.Unlock()
		w.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(w).Encode(dto)
	})
	mux.HandleFunc("DELETE /api/v1/repos/{r}", func(w http.ResponseWriter, r *http.Request) {
		if !s.requireMutatingToken(w, r) {
			return
		}
		id := r.PathValue("r")
		s.mu.Lock()
		defer s.mu.Unlock()
		if _, ok := s.repos[id]; !ok {
			s.writeErr(w, http.StatusNotFound, "NOT_FOUND", "repo not found", nil)
			return
		}
		delete(s.repos, id)
		_ = json.NewEncoder(w).Encode(map[string]any{"deleted": id})
	})
	mux.HandleFunc("GET /api/v1/repos/{r}/status", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("r")
		s.mu.Lock()
		defer s.mu.Unlock()
		repo, ok := s.repos[id]
		if !ok {
			s.writeErr(w, http.StatusNotFound, "NOT_FOUND", "repo not found", nil)
			return
		}
		_ = json.NewEncoder(w).Encode(apitypes.RepoStatusDTO{
			RepoID: repo.ID, DisplayLabel: repo.DisplayLabel, CatalogExists: true,
			SolutionCount: len(s.solutions), ValidationOK: true,
		})
	})
	mux.HandleFunc("GET /api/v1/repos/{r}/facets", func(w http.ResponseWriter, _ *http.Request) {
		_ = json.NewEncoder(w).Encode(apitypes.RepoFacetsDTO{
			Categories: []apitypes.FacetBucketDTO{{Value: "image", Count: 1}},
		})
	})
	mux.HandleFunc("GET /api/v1/repos/{r}/solutions", func(w http.ResponseWriter, r *http.Request) {
		repoID := r.PathValue("r")
		s.mu.Lock()
		defer s.mu.Unlock()
		var items []apitypes.SolutionSummaryDTO
		for _, sol := range s.solutions {
			if sol.Key.Repo == repoID {
				items = append(items, apitypes.SolutionSummaryDTO{
					Key: sol.Key, Version: sol.Version, Category: sol.Category,
					Maturity: sol.Maturity, Rights: sol.Rights, Locales: sol.Locales,
					RoleCount: len(sol.Roles), Revision: sol.Revision,
				})
			}
		}
		_ = json.NewEncoder(w).Encode(apitypes.ListSolutionsResponse{Items: items, Total: len(items)})
	})
	mux.HandleFunc("POST /api/v1/repos/{r}/solutions", func(w http.ResponseWriter, r *http.Request) {
		if !s.requireMutatingToken(w, r) {
			return
		}
		repoID := r.PathValue("r")
		var req apitypes.CreateSolutionRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			s.writeErr(w, http.StatusBadRequest, "INVALID_ARGUMENT", "bad json", nil)
			return
		}
		k := fmt.Sprintf("%s/%s/%s", repoID, req.Package, req.ID)
		s.mu.Lock()
		defer s.mu.Unlock()
		if _, exists := s.solutions[k]; exists {
			s.writeErr(w, http.StatusConflict, "SOLUTION_EXISTS", "solution exists", nil)
			return
		}
		sol := apitypes.SolutionDetailDTO{
			Key:      apitypes.SolutionKeyDTO{Repo: repoID, Package: req.Package, ID: req.ID},
			Version:  "1.0.0-beta.1",
			Category: req.Package,
			Maturity: "exploratory",
			Rights:   "internal",
			Locales:  map[string]apitypes.LocaleTextDTO{"en": {Title: req.Title, Summary: req.Summary}},
			Revision: apitypes.RevisionDTO{Value: "rev:new", Merkle: "new", ETag: `"rev:new"`},
		}
		s.solutions[k] = sol
		w.Header().Set("ETag", sol.Revision.ETag)
		w.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(w).Encode(apitypes.CreateSolutionResponse{Solution: sol})
	})
	mux.HandleFunc("GET /api/v1/repos/{r}/solutions/{pkg}/{id}", func(w http.ResponseWriter, r *http.Request) {
		k := fmt.Sprintf("%s/%s/%s", r.PathValue("r"), r.PathValue("pkg"), r.PathValue("id"))
		s.mu.Lock()
		sol, ok := s.solutions[k]
		s.mu.Unlock()
		if !ok {
			s.writeErr(w, http.StatusNotFound, "NOT_FOUND", "solution not found", nil)
			return
		}
		w.Header().Set("ETag", sol.Revision.ETag)
		_ = json.NewEncoder(w).Encode(sol)
	})
	mux.HandleFunc("DELETE /api/v1/repos/{r}/solutions/{pkg}/{id}", func(w http.ResponseWriter, r *http.Request) {
		if !s.requireMutatingToken(w, r) {
			return
		}
		k := fmt.Sprintf("%s/%s/%s", r.PathValue("r"), r.PathValue("pkg"), r.PathValue("id"))
		s.mu.Lock()
		defer s.mu.Unlock()
		sol, ok := s.solutions[k]
		if !ok {
			s.writeErr(w, http.StatusNotFound, "NOT_FOUND", "solution not found", nil)
			return
		}
		if r.Header.Get("If-Match") != sol.Revision.ETag {
			s.writeErr(w, http.StatusPreconditionFailed, "REVISION_CONFLICT", "mismatch", map[string]any{"current": sol.Revision.ETag})
			return
		}
		delete(s.solutions, k)
		_ = json.NewEncoder(w).Encode(map[string]any{"deleted": sol.Key.ID})
	})
	mux.HandleFunc("POST /api/v1/repos/{r}/solutions/{pkg}/{id}", func(w http.ResponseWriter, r *http.Request) {
		if !s.requireMutatingToken(w, r) {
			return
		}
		rawID := r.PathValue("id")
		if !strings.HasSuffix(rawID, ":apply") {
			s.writeErr(w, http.StatusNotFound, "NOT_FOUND", "unknown action", nil)
			return
		}
		var req apitypes.ApplyCommandsRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			s.writeErr(w, http.StatusBadRequest, "INVALID_ARGUMENT", "bad json", nil)
			return
		}
		preview := [][]string{{"template-registry", "contract", "input", "set", "--locale", "en"}}
		_ = json.NewEncoder(w).Encode(apitypes.ApplyCommandsResponse{
			DryRun:      req.DryRun,
			Applied:     !req.DryRun,
			ArgvPreview: preview,
		})
	})
	mux.HandleFunc("GET /api/v1/repos/{r}/solutions/{pkg}/{id}/files/{rel...}", func(w http.ResponseWriter, r *http.Request) {
		fk := fmt.Sprintf("%s/%s/%s/%s", r.PathValue("r"), r.PathValue("pkg"), r.PathValue("id"), r.PathValue("rel"))
		s.mu.Lock()
		fc, ok := s.files[fk]
		s.mu.Unlock()
		if !ok {
			s.writeErr(w, http.StatusNotFound, "NOT_FOUND", "file not found", nil)
			return
		}
		w.Header().Set("ETag", fc.ETag)
		if strings.Contains(r.Header.Get("Accept"), "text/plain") {
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			_, _ = w.Write([]byte(fc.Content))
			return
		}
		_ = json.NewEncoder(w).Encode(fc)
	})
	mux.HandleFunc("PUT /api/v1/repos/{r}/solutions/{pkg}/{id}/files/{rel...}", func(w http.ResponseWriter, r *http.Request) {
		if !s.requireMutatingToken(w, r) {
			return
		}
		fk := fmt.Sprintf("%s/%s/%s/%s", r.PathValue("r"), r.PathValue("pkg"), r.PathValue("id"), r.PathValue("rel"))
		raw, _ := io.ReadAll(r.Body)
		s.mu.Lock()
		defer s.mu.Unlock()
		cur, ok := s.files[fk]
		if !ok {
			s.writeErr(w, http.StatusNotFound, "NOT_FOUND", "file not found", nil)
			return
		}
		if r.Header.Get("If-Match") != cur.ETag {
			s.writeErr(w, http.StatusPreconditionFailed, "REVISION_CONFLICT", "etag mismatch", map[string]any{"current": cur.ETag})
			return
		}
		sum := sha256.Sum256(raw)
		shaHex := hex.EncodeToString(sum[:])
		updated := apitypes.FileContentDTO{
			RelPath: cur.RelPath,
			Content: string(raw),
			SHA256:  shaHex,
			ETag:    fmt.Sprintf(`"sha256:%s"`, shaHex),
		}
		s.files[fk] = updated
		w.Header().Set("ETag", updated.ETag)
		_ = json.NewEncoder(w).Encode(apitypes.PutFileResponse{File: updated})
	})
	mux.HandleFunc("POST /api/v1/repos/{r}/preview", func(w http.ResponseWriter, r *http.Request) {
		if !s.requireMutatingToken(w, r) {
			return
		}
		var req apitypes.PreviewRequest
		_ = json.NewDecoder(r.Body).Decode(&req)
		_ = json.NewEncoder(w).Encode(apitypes.PreviewResponse{
			Rendered: "preview:" + req.PromptOverride,
			Ready:    true,
		})
	})
	mux.HandleFunc("POST /api/v1/repos/{r}/jobs", func(w http.ResponseWriter, r *http.Request) {
		if !s.requireMutatingToken(w, r) {
			return
		}
		var req apitypes.CreateJobRequest
		_ = json.NewDecoder(r.Body).Decode(&req)
		j := apitypes.JobDTO{
			ID:        "job-check-1",
			Kind:      req.Kind,
			RepoID:    r.PathValue("r"),
			State:     "queued",
			CreatedAt: time.Now().UTC(),
		}
		s.mu.Lock()
		s.jobs[j.ID] = j
		s.mu.Unlock()
		w.WriteHeader(http.StatusAccepted)
		_ = json.NewEncoder(w).Encode(j)
	})
	mux.HandleFunc("GET /api/v1/jobs/{id}", func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		j, ok := s.jobs[r.PathValue("id")]
		s.mu.Unlock()
		if !ok {
			s.writeErr(w, http.StatusNotFound, "NOT_FOUND", "job not found", nil)
			return
		}
		_ = json.NewEncoder(w).Encode(j)
	})
	mux.HandleFunc("DELETE /api/v1/jobs/{id}", func(w http.ResponseWriter, r *http.Request) {
		if !s.requireMutatingToken(w, r) {
			return
		}
		id := r.PathValue("id")
		s.mu.Lock()
		defer s.mu.Unlock()
		j, ok := s.jobs[id]
		if !ok {
			s.writeErr(w, http.StatusNotFound, "NOT_FOUND", "job not found", nil)
			return
		}
		j.State = "cancelled"
		s.jobs[id] = j
		w.WriteHeader(http.StatusNoContent)
	})
	return mux
}

func TestClientRoundtripAgainstTestServer(t *testing.T) {
	const token = "roundtrip-test-token"
	fake := newRoundtripFakeServer(token)
	ts := httptest.NewServer(fake.handler())
	defer ts.Close()

	ctx := context.Background()
	c, err := client.New(client.Options{
		Endpoint: ts.URL,
		Token:    token,
		Timeout:  5 * time.Second,
	})
	if err != nil {
		t.Fatalf("client.New: %v", err)
	}

	// 1. Health & Dependencies.
	health, err := c.Health(ctx)
	if err != nil || health.API != 1 || health.Role != "leader" {
		t.Fatalf("Health = (%+v, %v)", health, err)
	}
	deps, err := c.Dependencies(ctx)
	if err != nil || len(deps) != 1 || !deps[0].Found {
		t.Fatalf("Dependencies = (%+v, %v)", deps, err)
	}

	// 2. Repos list / register / status / facets / delete.
	repos, err := c.ListRepos(ctx)
	if err != nil || len(repos) != 1 {
		t.Fatalf("ListRepos = (%+v, %v)", repos, err)
	}
	createdRepo, err := c.RegisterRepo(ctx, apitypes.RegisterRepoRequest{ID: "sandbox", DisplayLabel: "Sandbox"})
	if err != nil || createdRepo.ID != "sandbox" {
		t.Fatalf("RegisterRepo = (%+v, %v)", createdRepo, err)
	}
	if err := c.DeleteRepo(ctx, "sandbox"); err != nil {
		t.Fatalf("DeleteRepo: %v", err)
	}
	st, err := c.RepoStatus(ctx, "official")
	if err != nil || !st.ValidationOK {
		t.Fatalf("RepoStatus = (%+v, %v)", st, err)
	}
	facets, err := c.RepoFacets(ctx, "official")
	if err != nil || len(facets.Categories) != 1 {
		t.Fatalf("RepoFacets = (%+v, %v)", facets, err)
	}

	// 3. Solutions list / get / create / apply / preview.
	list, err := c.ListSolutions(ctx, "official", client.ListSolutionsOptions{Consumer: "eikona", Modality: "image"})
	if err != nil || list.Total != 1 {
		t.Fatalf("ListSolutions = (%+v, %v)", list, err)
	}
	detail, solETag, err := c.GetSolution(ctx, "official", "image", "portrait-beta")
	if err != nil || detail.Key.ID != "portrait-beta" || solETag != `"rev:r1"` {
		t.Fatalf("GetSolution = (%+v, %q, %v)", detail, solETag, err)
	}

	// 4. Lossless file GET -> unmodified PUT -> exact byte check + conflict detection.
	rawBytes, fileETag, err := c.GetFileRaw(ctx, "official", "image", "portrait-beta", "prompts/main.en.md")
	if err != nil || fileETag == "" {
		t.Fatalf("GetFileRaw = (%q, %q, %v)", string(rawBytes), fileETag, err)
	}
	putResp, err := c.PutFile(ctx, "official", "image", "portrait-beta", "prompts/main.en.md", rawBytes, fileETag)
	if err != nil {
		t.Fatalf("PutFile unmodified: %v", err)
	}
	if putResp.File.ETag != fileETag || putResp.File.Content != string(rawBytes) {
		t.Fatalf("PutFile roundtrip altered content or ETag: got (%q, %q), want (%q, %q)",
			putResp.File.ETag, putResp.File.Content, fileETag, string(rawBytes))
	}

	// Stale If-Match returns structured REVISION_CONFLICT error.
	if _, err := c.PutFile(ctx, "official", "image", "portrait-beta", "prompts/main.en.md", []byte("changed"), `"sha256:stale"`); !client.IsCode(err, "REVISION_CONFLICT") {
		t.Fatalf("expected REVISION_CONFLICT, got %v", err)
	}

	// Apply dry-run & live.
	dryRes, err := c.ApplyCommands(ctx, "official", "image", "portrait-beta", "", apitypes.ApplyCommandsRequest{
		DryRun:   true,
		Commands: []apitypes.AuthoringCommandDTO{{Op: "contract.input.set", Args: map[string]any{"name": "subject"}}},
	})
	if err != nil || !dryRes.DryRun || len(dryRes.ArgvPreview) == 0 {
		t.Fatalf("ApplyCommands dry_run = (%+v, %v)", dryRes, err)
	}

	// Preview.
	prevRes, err := c.Preview(ctx, "official", apitypes.PreviewRequest{
		Package: "image", SolutionID: "portrait-beta", Role: "main", Locale: "en", PromptOverride: "hello",
	})
	if err != nil || prevRes.Rendered != "preview:hello" {
		t.Fatalf("Preview = (%+v, %v)", prevRes, err)
	}

	// 5. CreateSolution + DeleteSolution.
	createdSol, err := c.CreateSolution(ctx, "official", apitypes.CreateSolutionRequest{
		Package: "image", ID: "new-beta", Title: "New", Summary: "Desc",
	}, "idem-client-1")
	if err != nil || createdSol.Solution.Key.ID != "new-beta" {
		t.Fatalf("CreateSolution = (%+v, %v)", createdSol, err)
	}
	if err := c.DeleteSolution(ctx, "official", "image", "new-beta", createdSol.Solution.Revision.ETag); err != nil {
		t.Fatalf("DeleteSolution: %v", err)
	}

	// 6. Check / Jobs lifecycle.
	job, err := c.Check(ctx, "official")
	if err != nil || job.Kind != "validate" {
		t.Fatalf("Check = (%+v, %v)", job, err)
	}
	fetchedJob, err := c.GetJob(ctx, job.ID)
	if err != nil || fetchedJob.ID != job.ID {
		t.Fatalf("GetJob = (%+v, %v)", fetchedJob, err)
	}
	if err := c.CancelJob(ctx, job.ID); err != nil {
		t.Fatalf("CancelJob: %v", err)
	}

	// 7. Missing token client is rejected on mutating requests.
	unauthClient, err := client.New(client.Options{Endpoint: ts.URL})
	if err != nil {
		t.Fatalf("client.New unauth: %v", err)
	}
	if _, err := unauthClient.Check(ctx, "official"); !client.IsCode(err, "FORBIDDEN_ORIGIN") {
		t.Fatalf("expected FORBIDDEN_ORIGIN for missing token, got %v", err)
	}
}
