package httpapi_test

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/httpapi"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

// stubHub is a minimal in-memory ring-buffered EventHub for SSE testing.
type stubHub struct {
	mu      sync.Mutex
	nextID  uint64
	cap     int
	history []domain.Event
	subs    map[chan domain.Event]struct{}
}

func newStubHub(capacity int) *stubHub {
	return &stubHub{
		cap:  capacity,
		subs: make(map[chan domain.Event]struct{}),
	}
}

func (h *stubHub) Publish(_ context.Context, evType domain.EventType, payload any) (domain.Event, error) {
	raw, err := json.Marshal(payload)
	if err != nil {
		return domain.Event{}, err
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.nextID++
	ev := domain.Event{
		ID:        h.nextID,
		Type:      evType,
		Timestamp: time.Now().UTC(),
		Data:      raw,
	}
	h.history = append(h.history, ev)
	if len(h.history) > h.cap {
		h.history = h.history[len(h.history)-h.cap:]
	}
	for ch := range h.subs {
		select {
		case ch <- ev:
		default:
		}
	}
	return ev, nil
}

func (h *stubHub) Subscribe(ctx context.Context, lastEventID uint64) (kernel.Subscription, error) {
	ch := make(chan domain.Event, 32)
	h.mu.Lock()
	if lastEventID > 0 && len(h.history) > 0 {
		oldest := h.history[0].ID
		latest := h.history[len(h.history)-1].ID
		if lastEventID < oldest-1 {
			resyncData, _ := json.Marshal(domain.ResyncPayload{
				Reason:        "lagged_behind_ring_buffer",
				OldestEventID: oldest,
				LatestEventID: latest,
			})
			ch <- domain.Event{
				ID:        latest,
				Type:      domain.EventResync,
				Timestamp: time.Now().UTC(),
				Data:      resyncData,
			}
		} else {
			for _, ev := range h.history {
				if ev.ID > lastEventID {
					ch <- ev
				}
			}
		}
	}
	h.subs[ch] = struct{}{}
	h.mu.Unlock()

	var once sync.Once
	cancel := func() {
		once.Do(func() {
			h.mu.Lock()
			delete(h.subs, ch)
			h.mu.Unlock()
		})
	}
	go func() {
		<-ctx.Done()
		cancel()
	}()
	return kernel.Subscription{Events: ch, Cancel: cancel}, nil
}

// mockService implements kernel.Service plus optional deleter interfaces purely in memory.
type mockService struct {
	mu           sync.Mutex
	hub          *stubHub
	repos        map[string]domain.RepoSummary
	solutions    map[domain.SolutionKey]domain.Solution
	files        map[string]domain.FileContent // key: repo/pkg/id/rel
	jobs         map[string]domain.Job
	createCalls  int
	forceErr     error
	applyPreview [][]string
}

func newMockService() *mockService {
	key := domain.SolutionKey{Repo: "official", Package: "image", ID: "hero-beta"}
	promptContent := "# Hero Prompt\r\nUse {{subject}} cleanly.  \n"
	sum := sha256.Sum256([]byte(promptContent))
	shaHex := hex.EncodeToString(sum[:])

	sol := domain.Solution{
		Key:      key,
		Version:  "1.0.0-beta.1",
		Category: "image",
		Maturity: "beta",
		Rights:   "internal",
		Tags:     []string{"consumer:eikona", "modality:image"},
		Locales: map[string]domain.LocaleText{
			"en": {Title: "Hero Beta", Summary: "Portrait prompt"},
		},
		Roles: []domain.Role{
			{
				Name: "main",
				Templates: []domain.TemplateVariant{
					{
						Locale:    "en",
						RelPath:   "prompts/main.en.md",
						Media:     []string{"image"},
						Consumers: []string{"eikona"},
					},
				},
			},
		},
		Revision: domain.Revision{
			Value:  "rev:abc123",
			Merkle: "abc123",
			ETag:   `"rev:abc123"`,
		},
	}

	return &mockService{
		hub: newStubHub(4),
		repos: map[string]domain.RepoSummary{
			"official": {
				ID:            "official",
				DisplayLabel:  "Official Templates",
				DefaultLocale: "en",
				GitBranch:     "main",
			},
		},
		solutions: map[domain.SolutionKey]domain.Solution{
			key: sol,
		},
		files: map[string]domain.FileContent{
			"official/image/hero-beta/prompts/main.en.md": {
				RelPath:  "prompts/main.en.md",
				Content:  promptContent,
				SHA256:   shaHex,
				ETag:     fmt.Sprintf(`"sha256:%s"`, shaHex),
				ReadOnly: false,
			},
		},
		jobs: make(map[string]domain.Job),
	}
}

func (m *mockService) Health(_ context.Context) (kernel.HealthInfo, error) {
	if m.forceErr != nil {
		return kernel.HealthInfo{}, m.forceErr
	}
	return kernel.HealthInfo{
		Version:   "0.1.0-test",
		API:       1,
		Role:      "leader",
		Mode:      "rw",
		StartedAt: time.Unix(1700000000, 0).UTC(),
	}, nil
}

func (m *mockService) ListRepos(_ context.Context) ([]domain.RepoSummary, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.forceErr != nil {
		return nil, m.forceErr
	}
	out := make([]domain.RepoSummary, 0, len(m.repos))
	for _, r := range m.repos {
		out = append(out, r)
	}
	return out, nil
}

func (m *mockService) RegisterRepo(_ context.Context, in kernel.RegisterRepoInput) (domain.RepoSummary, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.forceErr != nil {
		return domain.RepoSummary{}, m.forceErr
	}
	id := in.ID
	if id == "" {
		id = "repo-new"
	}
	label := in.DisplayLabel
	if label == "" {
		label = id
	}
	repo := domain.RepoSummary{
		ID:           id,
		DisplayLabel: label,
		Description:  in.Description,
		RemoteHost:   in.RemoteHost,
		CreatedAt:    time.Now().UTC(),
	}
	m.repos[id] = repo
	return repo, nil
}

func (m *mockService) DeleteRepo(_ context.Context, repoID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.repos[repoID]; !ok {
		return domain.NewError(domain.ErrNotFound, "repo not found")
	}
	delete(m.repos, repoID)
	return nil
}

func (m *mockService) RepoStatus(_ context.Context, repoID string) (domain.RepoStatus, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.forceErr != nil {
		return domain.RepoStatus{}, m.forceErr
	}
	r, ok := m.repos[repoID]
	if !ok {
		return domain.RepoStatus{}, domain.NewError(domain.ErrNotFound, "repo not found")
	}
	return domain.RepoStatus{
		RepoID:        r.ID,
		DisplayLabel:  r.DisplayLabel,
		CatalogExists: true,
		SolutionCount: len(m.solutions),
		GitBranch:     "main",
		ValidationOK:  true,
	}, nil
}

func (m *mockService) RepoFacets(_ context.Context, repoID string) (domain.RepoFacets, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.repos[repoID]; !ok {
		return domain.RepoFacets{}, domain.NewError(domain.ErrNotFound, "repo not found")
	}
	return domain.RepoFacets{
		Categories: []domain.FacetBucket{{Value: "image", Count: 1}, {Value: "design", Count: 3}, {Value: "graph", Count: 1}},
		Maturities: []domain.FacetBucket{{Value: "beta", Count: 1}},
	}, nil
}

func (m *mockService) ListSolutions(_ context.Context, repoID string, q kernel.ListSolutionsQuery) (kernel.SolutionPage, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.forceErr != nil {
		return kernel.SolutionPage{}, m.forceErr
	}
	var items []domain.Solution
	for _, s := range m.solutions {
		if s.Key.Repo != repoID {
			continue
		}
		if q.Category != "" && s.Category != q.Category {
			continue
		}
		if q.Maturity != "" && s.Maturity != q.Maturity {
			continue
		}
		items = append(items, s)
	}
	return kernel.SolutionPage{Items: items, Total: len(items)}, nil
}

func (m *mockService) GetSolution(_ context.Context, key domain.SolutionKey) (domain.Solution, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.forceErr != nil {
		return domain.Solution{}, m.forceErr
	}
	s, ok := m.solutions[key]
	if !ok {
		return domain.Solution{}, domain.NewError(domain.ErrNotFound, "solution not found")
	}
	return s, nil
}

func (m *mockService) CreateSolution(_ context.Context, in kernel.CreateSolutionInput) (domain.Solution, *domain.Job, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.createCalls++
	pkg := in.Package
	if pkg == "" {
		pkg = in.Category
	}
	key := domain.SolutionKey{Repo: in.RepoID, Package: pkg, ID: in.ID}
	if _, exists := m.solutions[key]; exists {
		return domain.Solution{}, nil, domain.NewError(domain.ErrSolutionExists, "solution already exists")
	}
	sol := domain.Solution{
		Key:      key,
		Version:  "1.0.0-beta.1",
		Category: pkg,
		Maturity: "exploratory",
		Rights:   "internal",
		Locales:  map[string]domain.LocaleText{"en": {Title: in.Title, Summary: in.Summary}},
		Revision: domain.Revision{Value: "rev:new1", Merkle: "new1", ETag: `"rev:new1"`},
	}
	m.solutions[key] = sol
	return sol, nil, nil
}

func (m *mockService) DeleteSolution(_ context.Context, key domain.SolutionKey, expectedRev string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	sol, ok := m.solutions[key]
	if !ok {
		return domain.NewError(domain.ErrNotFound, "solution not found")
	}
	if expectedRev != sol.Revision.ETag {
		return domain.NewError(domain.ErrRevisionConflict, "solution revision mismatch").
			WithDetails(map[string]any{"current": sol.Revision.ETag})
	}
	delete(m.solutions, key)
	return nil
}

func (m *mockService) ReadFile(_ context.Context, key domain.SolutionKey, relPath string) (domain.FileContent, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.forceErr != nil {
		return domain.FileContent{}, m.forceErr
	}
	fk := fmt.Sprintf("%s/%s/%s/%s", key.Repo, key.Package, key.ID, relPath)
	fc, ok := m.files[fk]
	if !ok {
		return domain.FileContent{}, domain.NewError(domain.ErrNotFound, "file not found")
	}
	return fc, nil
}

func (m *mockService) WriteFile(_ context.Context, key domain.SolutionKey, relPath string, content []byte, expectedETag string) (domain.FileContent, *domain.Job, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !strings.HasPrefix(relPath, "prompts/") && !strings.HasPrefix(relPath, "docs/") {
		return domain.FileContent{}, nil, domain.NewError(domain.ErrMetadataFileReadonly, "metadata files are read-only")
	}
	fk := fmt.Sprintf("%s/%s/%s/%s", key.Repo, key.Package, key.ID, relPath)
	cur, ok := m.files[fk]
	if !ok {
		return domain.FileContent{}, nil, domain.NewError(domain.ErrNotFound, "file not found")
	}
	if expectedETag == "" {
		return domain.FileContent{}, nil, domain.NewError(domain.ErrPreconditionRequired, "If-Match required")
	}
	if expectedETag != cur.ETag {
		return domain.FileContent{}, nil, domain.NewError(domain.ErrRevisionConflict, "file modified concurrently").
			WithDetails(map[string]any{"current": cur.ETag})
	}
	sum := sha256.Sum256(content)
	shaHex := hex.EncodeToString(sum[:])
	updated := domain.FileContent{
		RelPath: relPath,
		Content: string(content),
		SHA256:  shaHex,
		ETag:    fmt.Sprintf(`"sha256:%s"`, shaHex),
	}
	m.files[fk] = updated
	return updated, nil, nil
}

func (m *mockService) ApplyCommands(_ context.Context, key domain.SolutionKey, expectedRev string, cmds []domain.AuthoringCommand, dryRun bool) (kernel.ApplyResult, *domain.Job, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	sol, ok := m.solutions[key]
	if !ok {
		return kernel.ApplyResult{}, nil, domain.NewError(domain.ErrNotFound, "solution not found")
	}
	preview := m.applyPreview
	if preview == nil {
		preview = [][]string{{"template-registry", "contract", "input", "set", "--locale", "en"}}
	}
	if dryRun {
		return kernel.ApplyResult{
			DryRun:      true,
			ArgvPreview: preview,
			Applied:     false,
		}, nil, nil
	}
	if expectedRev != sol.Revision.ETag {
		return kernel.ApplyResult{}, nil, domain.NewError(domain.ErrRevisionConflict, "revision conflict").
			WithDetails(map[string]any{"current": sol.Revision.ETag})
	}
	sol.Revision = domain.Revision{Value: "rev:def456", Merkle: "def456", ETag: `"rev:def456"`}
	m.solutions[key] = sol
	return kernel.ApplyResult{
		DryRun:         false,
		ArgvPreview:    preview,
		Applied:        true,
		RegistryOutput: json.RawMessage(`{"status":"success"}`),
	}, nil, nil
}

func (m *mockService) Preview(_ context.Context, in kernel.PreviewInput) (kernel.PreviewResult, error) {
	return kernel.PreviewResult{
		Rendered:     "Rendered: " + in.PromptOverride,
		Placeholders: []string{"subject"},
		Ready:        true,
	}, nil
}

func (m *mockService) CreateJob(_ context.Context, in kernel.CreateJobInput) (domain.Job, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	j := domain.Job{
		ID:        "job-1",
		Kind:      in.Kind,
		RepoID:    in.RepoID,
		State:     domain.JobQueued,
		CreatedAt: time.Now().UTC(),
	}
	m.jobs[j.ID] = j
	return j, nil
}

func (m *mockService) GetJob(_ context.Context, jobID string) (domain.Job, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	j, ok := m.jobs[jobID]
	if !ok {
		return domain.Job{}, domain.NewError(domain.ErrNotFound, "job not found")
	}
	return j, nil
}

func (m *mockService) CancelJob(_ context.Context, jobID string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	j, ok := m.jobs[jobID]
	if !ok {
		return domain.NewError(domain.ErrNotFound, "job not found")
	}
	j.State = domain.JobCancelled
	m.jobs[jobID] = j
	return nil
}

func (m *mockService) Recipes() kernel.RecipeService  { return nil }
func (m *mockService) Vault() kernel.VaultStore       { return nil }
func (m *mockService) Evidence() kernel.EvidenceStore { return nil }
func (m *mockService) Events() kernel.EventHub        { return m.hub }

func TestNoWildcardCORS(t *testing.T) {
	svc := newMockService()
	h := httpapi.NewHandler(svc, httpapi.Options{
		AllowedOrigins: []string{"*", "http://127.0.0.1:5178"},
	})

	cases := []struct {
		name   string
		method string
		origin string
	}{
		{"no_origin_get", http.MethodGet, ""},
		{"same_origin_get", http.MethodGet, "http://127.0.0.1:18990"},
		{"dev_origin_options", http.MethodOptions, "http://127.0.0.1:5178"},
		{"evil_origin_get", http.MethodGet, "https://evil.example"},
		{"evil_origin_options", http.MethodOptions, "https://evil.example"},
		{"wildcard_origin_header", http.MethodGet, "*"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, "http://127.0.0.1:18990/api/v1/health", nil)
			if tc.origin != "" {
				req.Header.Set("Origin", tc.origin)
			}
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)

			acao := rec.Header().Get("Access-Control-Allow-Origin")
			if acao == "*" {
				t.Fatalf("Access-Control-Allow-Origin must NEVER be wildcard '*', got %q", acao)
			}
			if tc.name == "dev_origin_options" {
				if rec.Code != http.StatusNoContent {
					t.Fatalf("expected 204 for allowed dev preflight, got %d", rec.Code)
				}
				if acao != "http://127.0.0.1:5178" {
					t.Fatalf("expected exact dev origin echo, got %q", acao)
				}
			}
		})
	}
}

func TestHostAllowlist(t *testing.T) {
	svc := newMockService()
	h := httpapi.NewHandler(svc, httpapi.Options{})

	allowed := []string{
		"127.0.0.1",
		"127.0.0.1:18990",
		"localhost",
		"localhost:18990",
		"LOCALHOST:8080",
		"[::1]",
		"[::1]:18990",
	}
	for _, host := range allowed {
		req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/health", nil)
		req.Host = host
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Errorf("Host %q should be allowed (200), got %d (%s)", host, rec.Code, rec.Body.String())
		}
	}

	forbidden := []string{
		"",
		"evil.example",
		"evil.example:18990",
		"127.0.0.1.evil.example",
		"localhost.evil.example:18990",
		"0.0.0.0:18990",
		"192.168.1.10:18990",
		"[::1]:99999",
		"[evil.example]",
		"::1",
	}
	for _, host := range forbidden {
		req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/health", nil)
		req.Host = host
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Errorf("Host %q must be rejected with 403, got %d", host, rec.Code)
			continue
		}
		var env apitypes.ErrorEnvelope
		if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil {
			t.Errorf("Host %q expected JSON ErrorEnvelope: %v", host, err)
			continue
		}
		if env.Error.Code != string(domain.ErrForbiddenOrigin) {
			t.Errorf("Host %q error code = %q, want %q", host, env.Error.Code, domain.ErrForbiddenOrigin)
		}
	}
}

func TestCrossOriginWriteForbidden(t *testing.T) {
	svc := newMockService()
	h := httpapi.NewHandler(svc, httpapi.Options{
		AllowedOrigins: []string{"http://127.0.0.1:5178"},
	})

	// Cross-origin POST /api/v1/repos MUST return 403 FORBIDDEN_ORIGIN.
	for _, badOrigin := range []string{
		"https://evil.example",
		"http://evil.example:18990",
		"http://127.0.0.1:9999",
		"null",
		"http://localhost:18990/extra",
	} {
		req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos", strings.NewReader(`{"id":"evil"}`))
		req.Header.Set("Origin", badOrigin)
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("Origin %q POST /api/v1/repos = %d, want 403", badOrigin, rec.Code)
		}
		var env apitypes.ErrorEnvelope
		if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil || env.Error.Code != string(domain.ErrForbiddenOrigin) {
			t.Fatalf("Origin %q expected FORBIDDEN_ORIGIN envelope, got %s", badOrigin, rec.Body.String())
		}
	}

	// Browser Sec-Fetch-Site: cross-site without allowlisted Origin must also be 403.
	req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos", strings.NewReader(`{"id":"evil"}`))
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("Sec-Fetch-Site: cross-site POST = %d, want 403", rec.Code)
	}

	// Same-origin POST succeeds.
	sameReq := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos", strings.NewReader(`{"id":"local-ok","display_label":"Local"}`))
	sameReq.Header.Set("Origin", "http://127.0.0.1:18990")
	sameReq.Header.Set("Content-Type", "application/json")
	sameRec := httptest.NewRecorder()
	h.ServeHTTP(sameRec, sameReq)
	if sameRec.Code != http.StatusCreated {
		t.Fatalf("same-origin POST /api/v1/repos = %d (%s), want 201", sameRec.Code, sameRec.Body.String())
	}

	// Configured --dev-origin POST succeeds.
	devReq := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos", strings.NewReader(`{"id":"dev-ok","display_label":"Dev"}`))
	devReq.Header.Set("Origin", "http://127.0.0.1:5178")
	devReq.Header.Set("Content-Type", "application/json")
	devRec := httptest.NewRecorder()
	h.ServeHTTP(devRec, devReq)
	if devRec.Code != http.StatusCreated {
		t.Fatalf("dev-origin POST /api/v1/repos = %d (%s), want 201", devRec.Code, devRec.Body.String())
	}
}

func TestBodyLimit(t *testing.T) {
	svc := newMockService()
	h := httpapi.NewHandler(svc, httpapi.Options{})

	// Verify NewHTTPServer enforces ReadHeaderTimeout == 5s (S7).
	httpSrv := httpapi.NewHTTPServer("127.0.0.1:0", h)
	if httpSrv.ReadHeaderTimeout != 5*time.Second {
		t.Fatalf("ReadHeaderTimeout = %v, want 5s", httpSrv.ReadHeaderTimeout)
	}

	oversized := bytes.Repeat([]byte("a"), int(httpapi.DefaultMaxBodyBytes)+128)

	// 1. Known Content-Length > 4 MiB.
	req := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos", bytes.NewReader(oversized))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized Content-Length status = %d, want 413", rec.Code)
	}
	var env apitypes.ErrorEnvelope
	if err := json.Unmarshal(rec.Body.Bytes(), &env); err != nil || env.Error.Code != string(domain.ErrPayloadTooLarge) {
		t.Fatalf("expected PAYLOAD_TOO_LARGE envelope, got %s", rec.Body.String())
	}

	// 2. Unknown/chunked ContentLength (-1) enforced via http.MaxBytesReader.
	chunkedReq := httptest.NewRequest(http.MethodPut, "http://127.0.0.1:18990/api/v1/repos/official/solutions/image/hero-beta/files/prompts/main.en.md", bytes.NewReader(oversized))
	chunkedReq.ContentLength = -1
	chunkedReq.Header.Set("If-Match", `"sha256:dummy"`)
	chunkedReq.Header.Set("Content-Type", "text/plain; charset=utf-8")
	chunkedRec := httptest.NewRecorder()
	h.ServeHTTP(chunkedRec, chunkedReq)
	if chunkedRec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("chunked oversized PUT status = %d, want 413 (%s)", chunkedRec.Code, chunkedRec.Body.String())
	}
}

func TestNoAbsolutePathInResponses(t *testing.T) {
	svc := newMockService()
	h := httpapi.NewHandler(svc, httpapi.Options{
		DependencyChecker: func(_ context.Context) []httpapi.DependencyStatus {
			return []httpapi.DependencyStatus{
				{
					Name:    "template-registry",
					Found:   true,
					Version: "v0.7.0 (/Users/alice/bin/template-registry)",
					Source:  "bundled",
					Detail:  "loaded from /private/var/folders/xx/bin",
				},
			}
		},
	})

	// 1. Raw OS path error from service must never leak path or raw OS string.
	svc.forceErr = &os.PathError{Op: "open", Path: "/Users/alice/secret/repo/solution.json", Err: os.ErrPermission}
	req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/repos", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	assertNoAbsolutePath(t, rec)
	if strings.Contains(rec.Body.String(), "alice") {
		t.Fatalf("raw OS PathError leaked username/path: %s", rec.Body.String())
	}

	// 2. Domain APIError with host path in message and details (including forbidden
	// metadata_path, typed structs, and map[string]string values).
	type leakyStruct struct {
		MetadataPath string `json:"metadata_path"`
		Note         string `json:"note"`
		Count        int    `json:"count"`
	}
	svc.forceErr = domain.NewError(domain.ErrRegistryFailed, "failed reading /Users/bob/templates/solution.json and C:\\Users\\bob\\repo").
		WithDetails(map[string]any{
			"metadata_path": "/Users/bob/templates/solutions/image/hero/solution.json",
			"registry": map[string]any{
				"error": "open /private/tmp/weft-123/foo: no such file",
			},
			"string_map": map[string]string{
				"root_path": "/Users/bob/templates",
				"summary":   "failed in /home/bob/work/repo",
			},
			"typed_struct": leakyStruct{
				MetadataPath: "/Users/bob/templates/solutions/image/hero/solution.json",
				Note:         "see /var/folders/xx/log.txt",
				Count:        3,
			},
		})
	req2 := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/repos/official/status", nil)
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, req2)
	assertNoAbsolutePath(t, rec2)
	body2 := rec2.Body.String()
	for _, forbidden := range []string{"metadata_path", "root_path", "/Users/bob", "/private/tmp", "/home/bob", "/var/folders"} {
		if strings.Contains(body2, forbidden) {
			t.Fatalf("sanitized APIError still leaked %q: %s", forbidden, body2)
		}
	}
	if !strings.Contains(body2, `"count":3`) {
		t.Fatalf("expected non-path struct fields preserved, got: %s", body2)
	}

	// 3. Dependencies endpoint strips any accidental host path.
	svc.forceErr = nil
	req3 := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/dependencies", nil)
	rec3 := httptest.NewRecorder()
	h.ServeHTTP(rec3, req3)
	if rec3.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/dependencies = %d, want 200", rec3.Code)
	}
	assertNoAbsolutePath(t, rec3)

	// 4. RegisterRepo rejects absolute rel_subdir with PATH_DENIED.
	req4 := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos", strings.NewReader(`{"rel_subdir":"/Users/alice/evil"}`))
	req4.Header.Set("Content-Type", "application/json")
	rec4 := httptest.NewRecorder()
	h.ServeHTTP(rec4, req4)
	if rec4.Code != http.StatusForbidden {
		t.Fatalf("absolute rel_subdir status = %d, want 403", rec4.Code)
	}
	assertNoAbsolutePath(t, rec4)

	// 5. Real DefaultDependencyCheck also emits zero host absolute paths.
	hDefault := httpapi.NewHandler(svc, httpapi.Options{})
	req5 := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/dependencies", nil)
	rec5 := httptest.NewRecorder()
	hDefault.ServeHTTP(rec5, req5)
	if rec5.Code != http.StatusOK {
		t.Fatalf("default GET /api/v1/dependencies = %d, want 200", rec5.Code)
	}
	assertNoAbsolutePath(t, rec5)
}

func assertNoAbsolutePath(t *testing.T, rec *httptest.ResponseRecorder) {
	t.Helper()
	if httpapi.ContainsHostAbsolutePath(rec.Body.String()) {
		t.Fatalf("response body leaked host absolute path: %s", rec.Body.String())
	}
	for k, vals := range rec.Header() {
		for _, v := range vals {
			if httpapi.ContainsHostAbsolutePath(v) {
				t.Fatalf("response header %s leaked host absolute path: %q", k, v)
			}
		}
	}
}

func TestIfMatchPreconditionAndConflict(t *testing.T) {
	svc := newMockService()
	h := httpapi.NewHandler(svc, httpapi.Options{})

	fileURL := "http://127.0.0.1:18990/api/v1/repos/official/solutions/image/hero-beta/files/prompts/main.en.md"

	// GET raw text returns exact bytes + ETag.
	getRawReq := httptest.NewRequest(http.MethodGet, fileURL, nil)
	getRawReq.Header.Set("Accept", "text/plain")
	getRawRec := httptest.NewRecorder()
	h.ServeHTTP(getRawRec, getRawReq)
	if getRawRec.Code != http.StatusOK {
		t.Fatalf("GET raw file = %d, want 200", getRawRec.Code)
	}
	etag := getRawRec.Header().Get("ETag")
	if !strings.HasPrefix(etag, `"sha256:`) {
		t.Fatalf("expected sha256 ETag, got %q", etag)
	}
	if ct := getRawRec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "text/plain") {
		t.Fatalf("expected text/plain Content-Type, got %q", ct)
	}
	originalBytes := getRawRec.Body.String()

	// PUT without If-Match -> 428 PRECONDITION_REQUIRED.
	noIfMatch := httptest.NewRequest(http.MethodPut, fileURL, strings.NewReader(originalBytes))
	noIfMatch.Header.Set("Content-Type", "text/plain; charset=utf-8")
	rec428 := httptest.NewRecorder()
	h.ServeHTTP(rec428, noIfMatch)
	if rec428.Code != http.StatusPreconditionRequired {
		t.Fatalf("PUT without If-Match = %d, want 428", rec428.Code)
	}

	// PUT with mismatched If-Match -> 412 REVISION_CONFLICT + details.current.
	badIfMatch := httptest.NewRequest(http.MethodPut, fileURL, strings.NewReader("updated"))
	badIfMatch.Header.Set("Content-Type", "text/plain; charset=utf-8")
	badIfMatch.Header.Set("If-Match", `"sha256:stale"`)
	rec412 := httptest.NewRecorder()
	h.ServeHTTP(rec412, badIfMatch)
	if rec412.Code != http.StatusPreconditionFailed {
		t.Fatalf("PUT with stale If-Match = %d, want 412", rec412.Code)
	}
	var conflictEnv apitypes.ErrorEnvelope
	if err := json.Unmarshal(rec412.Body.Bytes(), &conflictEnv); err != nil {
		t.Fatalf("decode 412 envelope: %v", err)
	}
	if conflictEnv.Error.Code != string(domain.ErrRevisionConflict) || conflictEnv.Error.Details["current"] != etag {
		t.Fatalf("unexpected 412 envelope: %+v", conflictEnv)
	}

	// PUT with exact raw bytes and matching If-Match preserves exact bytes (\r\n + trailing spaces).
	exactText := "# Line 1 <tag> & keep  \r\n{{subject}}\r\n"
	putRaw := httptest.NewRequest(http.MethodPut, fileURL, strings.NewReader(exactText))
	putRaw.Header.Set("Content-Type", "text/plain; charset=utf-8")
	putRaw.Header.Set("If-Match", etag)
	recOK := httptest.NewRecorder()
	h.ServeHTTP(recOK, putRaw)
	if recOK.Code != http.StatusOK {
		t.Fatalf("PUT raw with matching If-Match = %d (%s), want 200", recOK.Code, recOK.Body.String())
	}
	newETag := recOK.Header().Get("ETag")
	if newETag == "" || newETag == etag {
		t.Fatalf("expected updated ETag after write, got %q (old %q)", newETag, etag)
	}

	// PUT with JSON PutFileRequest preserves exact bytes too.
	jsonPayload, _ := json.Marshal(apitypes.PutFileRequest{Content: originalBytes})
	putJSON := httptest.NewRequest(http.MethodPut, fileURL, bytes.NewReader(jsonPayload))
	putJSON.Header.Set("Content-Type", "application/json")
	putJSON.Header.Set("If-Match", newETag)
	recJSON := httptest.NewRecorder()
	h.ServeHTTP(recJSON, putJSON)
	if recJSON.Code != http.StatusOK {
		t.Fatalf("PUT JSON with matching If-Match = %d (%s), want 200", recJSON.Code, recJSON.Body.String())
	}
	if recJSON.Header().Get("ETag") != etag {
		t.Fatalf("roundtrip ETag mismatch: got %q, want original %q", recJSON.Header().Get("ETag"), etag)
	}

	// :apply dry_run=true does NOT require If-Match; dry_run=false requires If-Match.
	applyURL := "http://127.0.0.1:18990/api/v1/repos/official/solutions/image/hero-beta:apply"
	dryBody := `{"dry_run":true,"commands":[{"op":"contract.input.set","args":{"name":"subject"}}]}`
	dryReq := httptest.NewRequest(http.MethodPost, applyURL, strings.NewReader(dryBody))
	dryReq.Header.Set("Content-Type", "application/json")
	dryRec := httptest.NewRecorder()
	h.ServeHTTP(dryRec, dryReq)
	if dryRec.Code != http.StatusOK {
		t.Fatalf("apply dry_run = %d (%s), want 200", dryRec.Code, dryRec.Body.String())
	}

	liveBody := `{"dry_run":false,"commands":[{"op":"contract.input.set","args":{"name":"subject"}}]}`
	liveNoMatch := httptest.NewRequest(http.MethodPost, applyURL, strings.NewReader(liveBody))
	liveNoMatch.Header.Set("Content-Type", "application/json")
	liveRec428 := httptest.NewRecorder()
	h.ServeHTTP(liveRec428, liveNoMatch)
	if liveRec428.Code != http.StatusPreconditionRequired {
		t.Fatalf("apply without If-Match = %d, want 428", liveRec428.Code)
	}

	// DELETE solution requires If-Match -> 428, mismatch -> 412, match -> 200.
	solURL := "http://127.0.0.1:18990/api/v1/repos/official/solutions/image/hero-beta"
	del428 := httptest.NewRecorder()
	h.ServeHTTP(del428, httptest.NewRequest(http.MethodDelete, solURL, nil))
	if del428.Code != http.StatusPreconditionRequired {
		t.Fatalf("DELETE solution without If-Match = %d, want 428", del428.Code)
	}
	delReq412 := httptest.NewRequest(http.MethodDelete, solURL, nil)
	delReq412.Header.Set("If-Match", `"rev:wrong"`)
	del412 := httptest.NewRecorder()
	h.ServeHTTP(del412, delReq412)
	if del412.Code != http.StatusPreconditionFailed {
		t.Fatalf("DELETE solution stale If-Match = %d, want 412", del412.Code)
	}
	delReqOK := httptest.NewRequest(http.MethodDelete, solURL, nil)
	delReqOK.Header.Set("If-Match", `"rev:abc123"`)
	delOK := httptest.NewRecorder()
	h.ServeHTTP(delOK, delReqOK)
	if delOK.Code != http.StatusOK {
		t.Fatalf("DELETE solution valid If-Match = %d, want 200", delOK.Code)
	}
}

func TestSSEStreamAndLastEventID(t *testing.T) {
	svc := newMockService()
	h := httpapi.NewHandler(svc, httpapi.Options{
		SSEHeartbeatInterval: 40 * time.Millisecond,
	})
	ts := httptest.NewServer(h)
	defer ts.Close()

	// Seed event #1 and #2 before subscribing with Last-Event-ID: 1.
	_, _ = svc.hub.Publish(context.Background(), domain.EventSolutionChanged, domain.SolutionChangedPayload{
		Repo:     "official",
		Key:      domain.SolutionKey{Repo: "official", Package: "image", ID: "hero-beta"},
		Revision: "rev:1",
		Origin:   domain.OriginWeft,
	})
	_, _ = svc.hub.Publish(context.Background(), domain.EventSolutionChanged, domain.SolutionChangedPayload{
		Repo:     "official",
		Key:      domain.SolutionKey{Repo: "official", Package: "image", ID: "hero-beta"},
		Revision: "rev:2",
		Origin:   domain.OriginExternal,
	})

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, ts.URL+"/api/v1/events", nil)
	if err != nil {
		t.Fatalf("new sse request: %v", err)
	}
	req.Header.Set("Last-Event-ID", "1")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("do sse request: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("SSE status = %d, want 200", resp.StatusCode)
	}
	if ct := resp.Header.Get("Content-Type"); !strings.HasPrefix(ct, "text/event-stream") {
		t.Fatalf("SSE Content-Type = %q, want text/event-stream", ct)
	}

	// Publish live event #3 while connected.
	go func() {
		time.Sleep(25 * time.Millisecond)
		_, _ = svc.hub.Publish(context.Background(), domain.EventJobDone, domain.JobDonePayload{
			JobID: "job-99",
			Kind:  domain.JobValidate,
			OK:    true,
		})
	}()

	reader := bufio.NewReader(resp.Body)
	var sawConnected, sawReplayed2, sawLive3, sawPing bool
	for !(sawConnected && sawReplayed2 && sawLive3 && sawPing) {
		line, err := reader.ReadString('\n')
		if err != nil {
			t.Fatalf("read SSE line failed (connected=%v replayed2=%v live3=%v ping=%v): %v",
				sawConnected, sawReplayed2, sawLive3, sawPing, err)
		}
		line = strings.TrimSpace(line)
		switch {
		case line == ": connected":
			sawConnected = true
		case line == ": ping":
			sawPing = true
		case line == "id: 2":
			sawReplayed2 = true
		case line == "id: 3":
			sawLive3 = true
		}
	}

	// Overflow ring buffer (cap=4) and verify Last-Event-ID=1 yields a resync event.
	for i := 0; i < 6; i++ {
		_, _ = svc.hub.Publish(context.Background(), domain.EventRepoStatus, domain.RepoStatusPayload{
			RepoID:        "official",
			SolutionCount: i + 1,
		})
	}
	ctx2, cancel2 := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel2()
	req2, err := http.NewRequestWithContext(ctx2, http.MethodGet, ts.URL+"/api/v1/events", nil)
	if err != nil {
		t.Fatalf("new sse resync request: %v", err)
	}
	req2.Header.Set("Last-Event-ID", "1")
	resp2, err := http.DefaultClient.Do(req2)
	if err != nil {
		t.Fatalf("do sse resync request: %v", err)
	}
	defer resp2.Body.Close()
	r2 := bufio.NewReader(resp2.Body)
	for {
		line, err := r2.ReadString('\n')
		if err != nil {
			t.Fatalf("did not receive resync event: %v", err)
		}
		if strings.TrimSpace(line) == "event: resync" {
			break
		}
	}
}

func TestAuthCookieFlow(t *testing.T) {
	svc := newMockService()
	auth := httpapi.NewAuthManager("static-cli-token-secret")
	oneTime, err := auth.IssueOneTimeToken()
	if err != nil {
		t.Fatalf("IssueOneTimeToken: %v", err)
	}

	h := httpapi.NewHandler(svc, httpapi.Options{
		RequireToken: true,
		Auth:         auth,
	})

	// 1. Health check remains accessible without token.
	healthRec := httptest.NewRecorder()
	h.ServeHTTP(healthRec, httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/health", nil))
	if healthRec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/health = %d, want 200", healthRec.Code)
	}

	// 2. Unauthenticated non-GET /api/v1/* must be rejected.
	unauthReq := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos", strings.NewReader(`{"id":"r1"}`))
	unauthReq.Header.Set("Content-Type", "application/json")
	unauthRec := httptest.NewRecorder()
	h.ServeHTTP(unauthRec, unauthReq)
	if unauthRec.Code != http.StatusForbidden {
		t.Fatalf("unauthenticated POST /api/v1/repos = %d, want 403", unauthRec.Code)
	}

	// 3. Invalid login token is rejected.
	badLoginRec := httptest.NewRecorder()
	h.ServeHTTP(badLoginRec, httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/auth/login?token=bogus", nil))
	if badLoginRec.Code != http.StatusForbidden {
		t.Fatalf("invalid login token = %d, want 403", badLoginRec.Code)
	}

	// 4. Valid one-time login sets HttpOnly SameSite=Strict cookie and redirects to "/".
	loginReq := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/auth/login?token="+oneTime, nil)
	loginRec := httptest.NewRecorder()
	h.ServeHTTP(loginRec, loginReq)
	if loginRec.Code != http.StatusSeeOther {
		t.Fatalf("valid /auth/login status = %d, want 303", loginRec.Code)
	}
	if loc := loginRec.Header().Get("Location"); loc != "/" {
		t.Fatalf("valid /auth/login Location = %q, want /", loc)
	}
	cookies := loginRec.Result().Cookies()
	var sessionCookie *http.Cookie
	for _, c := range cookies {
		if c.Name == httpapi.SessionCookieName {
			sessionCookie = c
		}
	}
	if sessionCookie == nil {
		t.Fatalf("missing %s cookie in login response", httpapi.SessionCookieName)
	}
	if !sessionCookie.HttpOnly {
		t.Fatal("session cookie MUST be HttpOnly")
	}
	if sessionCookie.SameSite != http.SameSiteStrictMode {
		t.Fatalf("session cookie SameSite = %v, want Strict", sessionCookie.SameSite)
	}

	// 5. Replaying the one-time token MUST fail.
	replayRec := httptest.NewRecorder()
	h.ServeHTTP(replayRec, httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/auth/login?token="+oneTime, nil))
	if replayRec.Code != http.StatusForbidden {
		t.Fatalf("replayed one-time token status = %d, want 403", replayRec.Code)
	}

	// 6. Mutating request with session cookie succeeds.
	cookieReq := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos", strings.NewReader(`{"id":"via-cookie"}`))
	cookieReq.Header.Set("Content-Type", "application/json")
	cookieReq.AddCookie(sessionCookie)
	cookieRec := httptest.NewRecorder()
	h.ServeHTTP(cookieRec, cookieReq)
	if cookieRec.Code != http.StatusCreated {
		t.Fatalf("POST with session cookie = %d (%s), want 201", cookieRec.Code, cookieRec.Body.String())
	}

	// 7. Mutating request with X-Weft-Token succeeds.
	tokReq := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos", strings.NewReader(`{"id":"via-token"}`))
	tokReq.Header.Set("Content-Type", "application/json")
	tokReq.Header.Set(httpapi.TokenHeaderName, "static-cli-token-secret")
	tokRec := httptest.NewRecorder()
	h.ServeHTTP(tokRec, tokReq)
	if tokRec.Code != http.StatusCreated {
		t.Fatalf("POST with X-Weft-Token = %d (%s), want 201", tokRec.Code, tokRec.Body.String())
	}
}

func TestIdempotencyFiltersAndJobs(t *testing.T) {
	svc := newMockService()
	h := httpapi.NewHandler(svc, httpapi.Options{})

	// 1. Idempotency-Key deduplicates retried POST /solutions.
	createBody := `{"package":"image","id":"portrait-beta","title":"Portrait","summary":"Test"}`
	req1 := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos/official/solutions", strings.NewReader(createBody))
	req1.Header.Set("Content-Type", "application/json")
	req1.Header.Set(httpapi.IdempotencyHeaderName, "idem-1")
	rec1 := httptest.NewRecorder()
	h.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusCreated {
		t.Fatalf("first create = %d (%s), want 201", rec1.Code, rec1.Body.String())
	}

	req2 := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos/official/solutions", strings.NewReader(createBody))
	req2.Header.Set("Content-Type", "application/json")
	req2.Header.Set(httpapi.IdempotencyHeaderName, "idem-1")
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusCreated {
		t.Fatalf("idempotent retry = %d, want 201", rec2.Code)
	}
	if svc.createCalls != 1 {
		t.Fatalf("expected CreateSolution called once, got %d", svc.createCalls)
	}

	// Duplicate without Idempotency-Key returns 409 SOLUTION_EXISTS.
	reqDup := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos/official/solutions", strings.NewReader(createBody))
	reqDup.Header.Set("Content-Type", "application/json")
	recDup := httptest.NewRecorder()
	h.ServeHTTP(recDup, reqDup)
	if recDup.Code != http.StatusConflict {
		t.Fatalf("duplicate create without key = %d, want 409", recDup.Code)
	}

	// 2. Consumer/modality filtering on GET /solutions.
	filterRec := httptest.NewRecorder()
	h.ServeHTTP(filterRec, httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/repos/official/solutions?consumer=eikona&modality=image", nil))
	if filterRec.Code != http.StatusOK {
		t.Fatalf("filtered list = %d, want 200", filterRec.Code)
	}
	var listResp apitypes.ListSolutionsResponse
	if err := json.Unmarshal(filterRec.Body.Bytes(), &listResp); err != nil {
		t.Fatalf("decode list response: %v", err)
	}
	if listResp.Total != 1 || len(listResp.Items) != 1 || listResp.Items[0].Key.ID != "hero-beta" {
		t.Fatalf("unexpected filtered solutions: %+v", listResp)
	}

	// 3. Jobs lifecycle: POST -> 202, GET -> 200, DELETE -> 200.
	jobReq := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos/official/jobs", strings.NewReader(`{"kind":"validate"}`))
	jobReq.Header.Set("Content-Type", "application/json")
	jobRec := httptest.NewRecorder()
	h.ServeHTTP(jobRec, jobReq)
	if jobRec.Code != http.StatusAccepted {
		t.Fatalf("POST /jobs = %d, want 202", jobRec.Code)
	}
	var jobDTO apitypes.JobDTO
	if err := json.Unmarshal(jobRec.Body.Bytes(), &jobDTO); err != nil || jobDTO.ID == "" {
		t.Fatalf("decode job DTO: %v (%s)", err, jobRec.Body.String())
	}

	getJobRec := httptest.NewRecorder()
	h.ServeHTTP(getJobRec, httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/jobs/"+jobDTO.ID, nil))
	if getJobRec.Code != http.StatusOK {
		t.Fatalf("GET /jobs/{id} = %d, want 200", getJobRec.Code)
	}

	delJobRec := httptest.NewRecorder()
	h.ServeHTTP(delJobRec, httptest.NewRequest(http.MethodDelete, "http://127.0.0.1:18990/api/v1/jobs/"+jobDTO.ID, nil))
	if delJobRec.Code != http.StatusOK {
		t.Fatalf("DELETE /jobs/{id} = %d, want 200", delJobRec.Code)
	}

	// 4. Preview & path traversal rejection.
	prevReq := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:18990/api/v1/repos/official/preview", strings.NewReader(`{"package":"image","solution_id":"hero-beta","role":"main","locale":"en","prompt_override":"hi"}`))
	prevReq.Header.Set("Content-Type", "application/json")
	prevRec := httptest.NewRecorder()
	h.ServeHTTP(prevRec, prevReq)
	if prevRec.Code != http.StatusOK {
		t.Fatalf("POST /preview = %d, want 200", prevRec.Code)
	}

	travRec := httptest.NewRecorder()
	h.ServeHTTP(travRec, httptest.NewRequest(http.MethodGet, "http://127.0.0.1:18990/api/v1/repos/official/solutions/image/hero-beta/files/..%2f..%2fetc/passwd", nil))
	if travRec.Code != http.StatusForbidden {
		t.Fatalf("API path traversal = %d, want 403", travRec.Code)
	}
}
