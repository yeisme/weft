package client_test

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/client"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

type roundtripService struct {
	mu        sync.Mutex
	repos     map[string]domain.RepoSummary
	solutions map[domain.SolutionKey]domain.Solution
	files     map[string]domain.FileContent
	jobs      map[string]domain.Job
}

func newRoundtripService() *roundtripService {
	key := domain.SolutionKey{Repo: "official", Package: "image", ID: "portrait-beta"}
	rawPrompt := "# Portrait\nRender {{subject}} with crisp lighting.\n"
	sum := sha256.Sum256([]byte(rawPrompt))
	shaHex := hex.EncodeToString(sum[:])

	return &roundtripService{
		repos: map[string]domain.RepoSummary{
			"official": {ID: "official", DisplayLabel: "Official", DefaultLocale: "en", GitBranch: "main"},
		},
		solutions: map[domain.SolutionKey]domain.Solution{
			key: {
				Key:      key,
				Version:  "1.0.0-beta.1",
				Category: "image",
				Maturity: "beta",
				Rights:   "internal",
				Locales:  map[string]domain.LocaleText{"en": {Title: "Portrait", Summary: "Portrait prompt"}},
				Roles: []domain.Role{
					{
						Name: "main",
						Templates: []domain.TemplateVariant{
							{Locale: "en", RelPath: "prompts/main.en.md", Media: []string{"image"}, Consumers: []string{"eikona"}},
						},
					},
				},
				Revision: domain.Revision{Value: "rev:r1", Merkle: "r1", ETag: `"rev:r1"`},
			},
		},
		files: map[string]domain.FileContent{
			"official/image/portrait-beta/prompts/main.en.md": {
				RelPath: "prompts/main.en.md",
				Content: rawPrompt,
				SHA256:  shaHex,
				ETag:    fmt.Sprintf(`"sha256:%s"`, shaHex),
			},
		},
		jobs: make(map[string]domain.Job),
	}
}

func (s *roundtripService) Health(_ context.Context) (kernel.HealthInfo, error) {
	return kernel.HealthInfo{Version: "0.1.0-m1", API: 1, Role: "leader", Mode: "rw", StartedAt: time.Now().UTC()}, nil
}

func (s *roundtripService) ListRepos(_ context.Context) ([]domain.RepoSummary, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]domain.RepoSummary, 0, len(s.repos))
	for _, r := range s.repos {
		out = append(out, r)
	}
	return out, nil
}

func (s *roundtripService) RegisterRepo(_ context.Context, in kernel.RegisterRepoInput) (domain.RepoSummary, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	r := domain.RepoSummary{ID: in.ID, DisplayLabel: in.DisplayLabel}
	s.repos[r.ID] = r
	return r, nil
}

func (s *roundtripService) DeleteRepo(_ context.Context, repoID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, ok := s.repos[repoID]; !ok {
		return domain.NewError(domain.ErrNotFound, "repo not found")
	}
	delete(s.repos, repoID)
	return nil
}

func (s *roundtripService) RepoStatus(_ context.Context, repoID string) (domain.RepoStatus, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	r, ok := s.repos[repoID]
	if !ok {
		return domain.RepoStatus{}, domain.NewError(domain.ErrNotFound, "repo not found")
	}
	return domain.RepoStatus{RepoID: r.ID, DisplayLabel: r.DisplayLabel, CatalogExists: true, SolutionCount: len(s.solutions), ValidationOK: true}, nil
}

func (s *roundtripService) RepoFacets(_ context.Context, repoID string) (domain.RepoFacets, error) {
	return domain.RepoFacets{Categories: []domain.FacetBucket{{Value: "image", Count: 1}}}, nil
}

func (s *roundtripService) ListSolutions(_ context.Context, repoID string, _ kernel.ListSolutionsQuery) (kernel.SolutionPage, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var items []domain.Solution
	for _, sol := range s.solutions {
		if sol.Key.Repo == repoID {
			items = append(items, sol)
		}
	}
	return kernel.SolutionPage{Items: items, Total: len(items)}, nil
}

func (s *roundtripService) GetSolution(_ context.Context, key domain.SolutionKey) (domain.Solution, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sol, ok := s.solutions[key]
	if !ok {
		return domain.Solution{}, domain.NewError(domain.ErrNotFound, "solution not found")
	}
	return sol, nil
}

func (s *roundtripService) CreateSolution(_ context.Context, in kernel.CreateSolutionInput) (domain.Solution, *domain.Job, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	key := domain.SolutionKey{Repo: in.RepoID, Package: in.Package, ID: in.ID}
	if _, exists := s.solutions[key]; exists {
		return domain.Solution{}, nil, domain.NewError(domain.ErrSolutionExists, "solution exists")
	}
	sol := domain.Solution{
		Key:      key,
		Version:  "1.0.0-beta.1",
		Category: in.Package,
		Maturity: "exploratory",
		Rights:   "internal",
		Locales:  map[string]domain.LocaleText{"en": {Title: in.Title, Summary: in.Summary}},
		Revision: domain.Revision{Value: "rev:new", Merkle: "new", ETag: `"rev:new"`},
	}
	s.solutions[key] = sol
	return sol, nil, nil
}

func (s *roundtripService) DeleteSolution(_ context.Context, key domain.SolutionKey, expectedRev string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	sol, ok := s.solutions[key]
	if !ok {
		return domain.NewError(domain.ErrNotFound, "solution not found")
	}
	if expectedRev != sol.Revision.ETag {
		return domain.NewError(domain.ErrRevisionConflict, "mismatch").WithDetails(map[string]any{"current": sol.Revision.ETag})
	}
	delete(s.solutions, key)
	return nil
}

func (s *roundtripService) ReadFile(_ context.Context, key domain.SolutionKey, relPath string) (domain.FileContent, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	fk := fmt.Sprintf("%s/%s/%s/%s", key.Repo, key.Package, key.ID, relPath)
	fc, ok := s.files[fk]
	if !ok {
		return domain.FileContent{}, domain.NewError(domain.ErrNotFound, "file not found")
	}
	return fc, nil
}

func (s *roundtripService) WriteFile(_ context.Context, key domain.SolutionKey, relPath string, content []byte, expectedETag string) (domain.FileContent, *domain.Job, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	fk := fmt.Sprintf("%s/%s/%s/%s", key.Repo, key.Package, key.ID, relPath)
	cur, ok := s.files[fk]
	if !ok {
		return domain.FileContent{}, nil, domain.NewError(domain.ErrNotFound, "file not found")
	}
	if expectedETag != cur.ETag {
		return domain.FileContent{}, nil, domain.NewError(domain.ErrRevisionConflict, "etag mismatch").WithDetails(map[string]any{"current": cur.ETag})
	}
	sum := sha256.Sum256(content)
	shaHex := hex.EncodeToString(sum[:])
	updated := domain.FileContent{
		RelPath: relPath,
		Content: string(content),
		SHA256:  shaHex,
		ETag:    fmt.Sprintf(`"sha256:%s"`, shaHex),
	}
	s.files[fk] = updated
	return updated, nil, nil
}

func (s *roundtripService) ApplyCommands(_ context.Context, key domain.SolutionKey, expectedRev string, cmds []domain.AuthoringCommand, dryRun bool) (kernel.ApplyResult, *domain.Job, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sol, ok := s.solutions[key]
	if !ok {
		return kernel.ApplyResult{}, nil, domain.NewError(domain.ErrNotFound, "solution not found")
	}
	preview := [][]string{{"template-registry", "contract", "input", "set", "--locale", "en"}}
	if dryRun {
		return kernel.ApplyResult{DryRun: true, ArgvPreview: preview}, nil, nil
	}
	if expectedRev != sol.Revision.ETag {
		return kernel.ApplyResult{}, nil, domain.NewError(domain.ErrRevisionConflict, "mismatch")
	}
	return kernel.ApplyResult{DryRun: false, Applied: true, ArgvPreview: preview, RegistryOutput: json.RawMessage(`{"status":"success"}`)}, nil, nil
}

func (s *roundtripService) Preview(_ context.Context, in kernel.PreviewInput) (kernel.PreviewResult, error) {
	return kernel.PreviewResult{Rendered: "preview:" + in.PromptOverride, Ready: true}, nil
}

func (s *roundtripService) CreateJob(_ context.Context, in kernel.CreateJobInput) (domain.Job, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	j := domain.Job{ID: "job-check-1", Kind: in.Kind, RepoID: in.RepoID, State: domain.JobQueued, CreatedAt: time.Now().UTC()}
	s.jobs[j.ID] = j
	return j, nil
}

func (s *roundtripService) GetJob(_ context.Context, jobID string) (domain.Job, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	j, ok := s.jobs[jobID]
	if !ok {
		return domain.Job{}, domain.NewError(domain.ErrNotFound, "job not found")
	}
	return j, nil
}

func (s *roundtripService) CancelJob(_ context.Context, jobID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	j, ok := s.jobs[jobID]
	if !ok {
		return domain.NewError(domain.ErrNotFound, "job not found")
	}
	j.State = domain.JobCancelled
	s.jobs[jobID] = j
	return nil
}

func (s *roundtripService) Recipes() kernel.RecipeService  { return nil }
func (s *roundtripService) Vault() kernel.VaultStore       { return nil }
func (s *roundtripService) Evidence() kernel.EvidenceStore { return nil }
func (s *roundtripService) Events() kernel.EventHub        { return nil }

func TestClientRoundtripAgainstTestServer(t *testing.T) {
	svc := newRoundtripService()
	const token = "roundtrip-test-token"

	h := httpapi.NewHandler(svc, httpapi.Options{
		RequireToken: true,
		APIToken:     token,
		DependencyChecker: func(_ context.Context) []httpapi.DependencyStatus {
			return []httpapi.DependencyStatus{{Name: "template-registry", Found: true, Version: "v0.7.0", Source: "bundled"}}
		},
	})
	ts := httptest.NewServer(h)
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
	if _, err := c.PutFile(ctx, "official", "image", "portrait-beta", "prompts/main.en.md", []byte("changed"), `"sha256:stale"`); !client.IsCode(err, string(domain.ErrRevisionConflict)) {
		t.Fatalf("expected REVISION_CONFLICT, got %v", err)
	}

	// Apply dry-run & live.
	dryRes, err := c.ApplyCommands(ctx, "official", "image", "portrait-beta", "", apitypes.ApplyCommandsRequest{
		DryRun:   true,
		Commands: []apitypes.AuthoringCommandDTO{{Op: domain.OpContractInputSet, Args: map[string]any{"name": "subject"}}},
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
	if _, err := unauthClient.Check(ctx, "official"); !client.IsCode(err, string(domain.ErrForbiddenOrigin)) {
		t.Fatalf("expected FORBIDDEN_ORIGIN for missing token, got %v", err)
	}
}
