package kernel

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/fsx"
	"github.com/yeisme/weft/internal/gitx"
	"github.com/yeisme/weft/internal/jobs"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/internal/registry"
	"github.com/yeisme/weft/internal/repo"
	"github.com/yeisme/weft/internal/watch"
)

// Compile-time check that *CoreService implements Service.
var _ Service = (*CoreService)(nil)

// JobTutorialValidate is an additive M1 job kind for native tutorial case validation.
const JobTutorialValidate domain.JobKind = "tutorial_validate"

var safeSolIdentRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]*$`)

// DependencyItem reports sanitized status of a required external binary without
// ever exposing its host filesystem path.
type DependencyItem struct {
	Name    string `json:"name"`
	Found   bool   `json:"found"`
	Source  string `json:"source,omitempty"`
	Version string `json:"version,omitempty"`
}

// DependencyStatus summarizes external tool availability for GET /api/v1/dependencies.
type DependencyStatus struct {
	OK    bool             `json:"ok"`
	Items []DependencyItem `json:"items"`
}

// ServiceConfig configures the concrete M1 kernel service.
type ServiceConfig struct {
	Version       string
	Role          string // "leader" | "client" | "readonly" (default: "leader")
	Mode          string // "rw" | "ro" (default: "rw")
	DataDir       string // optional override; defaults to platform.DataDir()
	AllowedRoots  map[string]string
	GrantResolver repo.GrantResolver
	RegistryOpts  registry.LookupOptions
	WatchInterval time.Duration
	DisableWatch  bool

	// Optional overrides for testing or M2/M3 extensions.
	Store    *repo.Store
	Registry *registry.Adapter
	Events   *events.Hub
	Vault    VaultStore
	Evidence EvidenceStore
	Recipes  RecipeService
}

// CoreService is the concrete M1 implementation of kernel.Service uniting
// fsx, gitx, registry, repo, events, watch, and jobs behind a single facade.
type CoreService struct {
	version      string
	role         string
	mode         string
	startedAt    time.Time
	disableWatch bool

	store  *repo.Store
	reader *repo.Reader
	reg    *registry.Adapter
	fs     *fsx.Writer
	hub    *events.Hub
	hubIfc EventHub
	poller *watch.Poller
	jobs   *jobs.Runner

	vault    VaultStore
	evidence EvidenceStore
	recipes  RecipeService

	opMu      sync.Mutex
	repoLocks map[string]*sync.Mutex
}

// NewService constructs a concrete *CoreService wired with all M1 core packages.
func NewService(cfg ServiceConfig) (*CoreService, error) {
	dataDir := strings.TrimSpace(cfg.DataDir)
	if dataDir == "" {
		var err error
		dataDir, err = platform.DataDir()
		if err != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to resolve weft data directory", err)
		}
	}

	version := strings.TrimSpace(cfg.Version)
	if version == "" {
		version = "0.1.0-dev"
	}
	role := strings.TrimSpace(cfg.Role)
	if role == "" {
		role = "leader"
	}
	mode := strings.TrimSpace(cfg.Mode)
	if mode == "" {
		if role == "readonly" {
			mode = "ro"
		} else {
			mode = "rw"
		}
	}

	reg := cfg.Registry
	if reg == nil {
		reg = registry.NewAdapter(cfg.RegistryOpts)
	}

	store := cfg.Store
	if store == nil {
		var err error
		store, err = repo.NewStore(repo.StoreConfig{
			DataDir:       dataDir,
			AllowedRoots:  cfg.AllowedRoots,
			GrantResolver: cfg.GrantResolver,
			Registry:      reg,
		})
		if err != nil {
			return nil, err
		}
	}

	reader := repo.NewReader(store, reg)
	fsWriter := fsx.NewWriter(filepath.Join(filepath.Clean(dataDir), "trash"))
	hub := cfg.Events
	if hub == nil {
		hub = events.NewHub(events.DefaultBufferSize)
	}
	poller := watch.NewPoller(hub, cfg.WatchInterval)
	runner := jobs.NewRunner(hub)

	// Register existing persisted repos with the watcher immediately.
	for _, rec := range store.ListRecords() {
		_ = poller.WatchRepo(context.Background(), rec.ID, rec.RootPath)
	}

	svc := &CoreService{
		version:      version,
		role:         role,
		mode:         mode,
		startedAt:    time.Now().UTC(),
		disableWatch: cfg.DisableWatch,
		store:        store,
		reader:       reader,
		reg:          reg,
		fs:           fsWriter,
		hub:          hub,
		hubIfc:       eventHubAdapter{hub: hub},
		poller:       poller,
		jobs:         runner,
		vault:        cfg.Vault,
		evidence:     cfg.Evidence,
		recipes:      cfg.Recipes,
		repoLocks:    make(map[string]*sync.Mutex),
	}
	return svc, nil
}

// Start starts background watchers (no-op if disabled).
func (s *CoreService) Start(ctx context.Context) error {
	if s.disableWatch || s.poller == nil {
		return nil
	}
	return s.poller.Start(ctx)
}

// Close stops background watchers and cancels active jobs cleanly.
func (s *CoreService) Close() error {
	var err error
	if s.poller != nil {
		err = s.poller.Stop()
	}
	if s.jobs != nil {
		s.jobs.Close()
	}
	return err
}

// Store returns the underlying repository store (for trusted local CLI/server setup).
func (s *CoreService) Store() *repo.Store { return s.store }

// Registry returns the underlying template-registry adapter.
func (s *CoreService) Registry() *registry.Adapter { return s.reg }

// Watcher returns the underlying stat-walk poller.
func (s *CoreService) Watcher() *watch.Poller { return s.poller }

// WaitJob waits for an async job to reach a terminal state.
func (s *CoreService) WaitJob(ctx context.Context, jobID string) (domain.Job, error) {
	return s.jobs.Wait(ctx, jobID)
}

// ActiveJobs returns the count of currently queued or running jobs.
func (s *CoreService) ActiveJobs() int {
	if s.jobs == nil {
		return 0
	}
	return s.jobs.ActiveCount()
}

// Health returns control-plane readiness and operating mode.
func (s *CoreService) Health(_ context.Context) (HealthInfo, error) {
	return HealthInfo{
		Version:    s.version,
		API:        1,
		Role:       s.role,
		Mode:       s.mode,
		ActiveJobs: s.ActiveJobs(),
		StartedAt:  s.startedAt,
	}, nil
}

// Dependencies checks external tools without exposing host absolute binary paths.
func (s *CoreService) Dependencies(ctx context.Context) DependencyStatus {
	regFound, regSource := s.reg.CheckAvailability()
	gitFound := false
	gitVer := ""
	if _, err := exec.LookPath("git"); err == nil {
		gitFound = true
		if out, _, err := gitx.ExecBounded(ctx, 5*time.Second, "", "git", "--version"); err == nil {
			gitVer = strings.TrimSpace(string(out))
		}
	}

	items := []DependencyItem{
		{
			Name:   "template-registry",
			Found:  regFound,
			Source: regSource,
		},
		{
			Name:    "git",
			Found:   gitFound,
			Version: gitVer,
		},
	}
	return DependencyStatus{
		OK:    regFound && gitFound,
		Items: items,
	}
}

// ListRepos returns all registered repositories (path-free summaries).
func (s *CoreService) ListRepos(ctx context.Context) ([]domain.RepoSummary, error) {
	recs := s.store.ListRecords()
	out := make([]domain.RepoSummary, 0, len(recs))
	for _, rec := range recs {
		branch := ""
		if st, err := gitx.Status(ctx, rec.RootPath); err == nil {
			branch = st.Branch
		}
		out = append(out, rec.Summary(branch))
	}
	return out, nil
}

// RegisterRepo registers a repository via an authorized grant or allowlisted workspace root.
func (s *CoreService) RegisterRepo(ctx context.Context, in RegisterRepoInput) (domain.RepoSummary, error) {
	if err := s.requireWritable(); err != nil {
		return domain.RepoSummary{}, err
	}
	summary, err := s.store.Register(ctx, repo.RegisterInput{
		ID:           in.ID,
		DisplayLabel: in.DisplayLabel,
		Description:  in.Description,
		GrantID:      in.GrantID,
		RootAlias:    in.RootAlias,
		RelSubdir:    in.RelSubdir,
		RemoteHost:   in.RemoteHost,
		RemoteRef:    in.RemoteRef,
		Scaffold:     in.Scaffold,
		InitGit:      in.InitGit,
	})
	if err != nil {
		return domain.RepoSummary{}, err
	}
	if rec, getErr := s.store.Get(summary.ID); getErr == nil {
		_ = s.poller.WatchRepo(ctx, rec.ID, rec.RootPath)
	}
	_, _ = s.hub.Publish(ctx, domain.EventRepoStatus, domain.RepoStatusPayload{
		RepoID: summary.ID,
	})
	return summary, nil
}

// RegisterTrustedLocalRepo registers a local repo directory directly (for CLI / startup / tests / trusted UDS admin).
func (s *CoreService) RegisterTrustedLocalRepo(ctx context.Context, absRoot string, in RegisterRepoInput) (domain.RepoSummary, error) {
	if err := s.requireWritable(); err != nil {
		return domain.RepoSummary{}, err
	}
	summary, err := s.store.RegisterTrustedLocal(ctx, absRoot, repo.RegisterInput{
		ID:           in.ID,
		DisplayLabel: in.DisplayLabel,
		Description:  in.Description,
		RemoteHost:   in.RemoteHost,
		RemoteRef:    in.RemoteRef,
		Scaffold:     in.Scaffold,
		InitGit:      in.InitGit,
	})
	if err != nil {
		return domain.RepoSummary{}, err
	}
	if rec, getErr := s.store.Get(summary.ID); getErr == nil {
		_ = s.poller.WatchRepo(ctx, rec.ID, rec.RootPath)
	}
	_, _ = s.hub.Publish(ctx, domain.EventRepoStatus, domain.RepoStatusPayload{
		RepoID: summary.ID,
	})
	return summary, nil
}

// DeleteRepo unregisters repoID from repos.json without deleting files on disk.
func (s *CoreService) DeleteRepo(_ context.Context, repoID string) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	if err := s.store.Delete(repoID); err != nil {
		return err
	}
	s.poller.UnwatchRepo(repoID)
	return nil
}

// RepoStatus returns git and catalog validation status for repoID.
func (s *CoreService) RepoStatus(ctx context.Context, repoID string) (domain.RepoStatus, error) {
	return s.reader.RepoStatus(ctx, repoID)
}

// RepoFacets returns dynamic catalog facets aggregated directly from promptrepo.
func (s *CoreService) RepoFacets(ctx context.Context, repoID string) (domain.RepoFacets, error) {
	return s.reader.Facets(ctx, repoID)
}

// CheckRepo runs both template-registry catalog validate and strict promptrepo consumer decode.
func (s *CoreService) CheckRepo(ctx context.Context, repoID string) (repo.CheckResult, error) {
	return s.reader.CheckRepo(ctx, repoID)
}

// ListSolutions lists filtered, paginated solutions from repoID.
func (s *CoreService) ListSolutions(ctx context.Context, repoID string, q ListSolutionsQuery) (SolutionPage, error) {
	return s.ListSolutionsFiltered(ctx, repoID, repo.ListQuery{
		Query:    q.Query,
		Category: q.Category,
		Tag:      q.Tag,
		Maturity: q.Maturity,
		Cursor:   q.Cursor,
		Limit:    q.Limit,
	})
}

// ListSolutionsFiltered lists solutions with extended filters (including Consumer and Modality).
func (s *CoreService) ListSolutionsFiltered(ctx context.Context, repoID string, q repo.ListQuery) (SolutionPage, error) {
	page, err := s.reader.ListSolutions(ctx, repoID, q)
	if err != nil {
		return SolutionPage{}, err
	}
	return SolutionPage{
		Items:      page.Items,
		Total:      page.Total,
		NextCursor: page.NextCursor,
	}, nil
}

// GetSolution returns the fully hydrated solution read model.
func (s *CoreService) GetSolution(ctx context.Context, key domain.SolutionKey) (domain.Solution, error) {
	return s.reader.GetSolution(ctx, key)
}

// CreateSolution creates a new policy-compliant solution:
//  1. Acquires per-repo operation lock.
//  2. Checks solutions/<pkg>/<id>/solution.json existence FIRST -> returns 409 SOLUTION_EXISTS!
//  3. Enforces default en + -beta / 1.0.0-beta.1 policy conventions.
//  4. Writes initial starter prompt file and runs:
//     solution add -> optional solution locale describe -> contract init -> catalog build -> catalog validate.
func (s *CoreService) CreateSolution(ctx context.Context, in CreateSolutionInput) (domain.Solution, *domain.Job, error) {
	return s.CreateSolutionWithLocales(ctx, in, nil)
}

// CreateSolutionWithLocales creates a new solution and optionally attaches non-canonical
// display-only locale metadata via `template-registry solution locale describe`.
func (s *CoreService) CreateSolutionWithLocales(ctx context.Context, in CreateSolutionInput, extraLocales map[string]domain.LocaleText) (domain.Solution, *domain.Job, error) {
	if err := s.requireWritable(); err != nil {
		return domain.Solution{}, nil, err
	}

	pkg := strings.TrimSpace(in.Package)
	id := strings.TrimSpace(in.ID)
	title := strings.TrimSpace(in.Title)
	summary := strings.TrimSpace(in.Summary)
	if in.RepoID == "" || pkg == "" || id == "" || title == "" || summary == "" {
		return domain.Solution{}, nil, domain.NewError(domain.ErrInvalidArgument, "repo_id, package, id, title, and summary are required")
	}
	if !safeSolIdentRe.MatchString(pkg) || !safeSolIdentRe.MatchString(id) {
		return domain.Solution{}, nil, domain.NewError(domain.ErrInvalidArgument, "package and id must be safe identifiers")
	}

	rec, err := s.store.Get(in.RepoID)
	if err != nil {
		return domain.Solution{}, nil, err
	}

	unlock := s.lockRepoOp(rec.ID)
	defer unlock()

	// CRITICAL (board #5): `solution add` is UPSERT. Check solution.json existence
	// under the per-repo lock BEFORE invoking template-registry, returning 409 SOLUTION_EXISTS.
	solRelDir := "solutions/" + pkg + "/" + id
	solMetaRel := solRelDir + "/solution.json"
	solMetaAbs, err := fsx.ResolveInRoot(rec.RootPath, solMetaRel)
	if err != nil {
		return domain.Solution{}, nil, err
	}
	if _, statErr := os.Stat(solMetaAbs); statErr == nil {
		return domain.Solution{}, nil, domain.NewError(domain.ErrSolutionExists, "solution already exists")
	} else if !errors.Is(statErr, os.ErrNotExist) {
		return domain.Solution{}, nil, domain.WrapError(domain.ErrInternal, "failed to check solution existence", statErr)
	}

	// Enforce repository policy defaults (en locale, -beta / 1.0.0-beta.1 conventions).
	locale := strings.TrimSpace(in.Locale)
	if locale == "" {
		locale = "en"
	}
	if locale == "zh-CN" {
		return domain.Solution{}, nil, domain.NewError(
			domain.ErrInvalidArgument,
			"new solutions must register an English ('en') canonical template; put zh-CN display text in solution.locale.describe",
		)
	}
	role := strings.TrimSpace(in.Role)
	if role == "" {
		role = "main"
	}
	if !safeSolIdentRe.MatchString(role) {
		return domain.Solution{}, nil, domain.NewError(domain.ErrInvalidArgument, "role must be a safe identifier")
	}
	category := strings.TrimSpace(in.Category)
	if category == "" {
		category = pkg
	}
	maturity := strings.TrimSpace(in.Maturity)
	if maturity == "" {
		maturity = "exploratory"
	}
	rights := strings.TrimSpace(in.Rights)
	if rights == "" {
		rights = "unknown"
	}
	version := strings.TrimSpace(in.Version)
	if version == "" {
		version = "1.0.0-beta.1"
	}
	if (maturity == "exploratory" || maturity == "beta") && !strings.Contains(version, "-") {
		return domain.Solution{}, nil, domain.NewError(
			domain.ErrInvalidArgument,
			"exploratory/beta solutions must use a prerelease version such as 1.0.0-beta.1",
		)
	}
	if (maturity == "exploratory" || maturity == "beta") && !strings.HasSuffix(id, "-beta") && !strings.Contains(id, "-alpha") && !strings.Contains(id, "-beta") {
		return domain.Solution{}, nil, domain.NewError(
			domain.ErrInvalidArgument,
			"new exploratory/beta solution id must include a -beta (or -alpha) suffix",
		)
	}

	// Create starter prompt file atomically before invoking `solution add` (which hashes it).
	promptRepoRel := fmt.Sprintf("%s/prompts/%s.%s.md", solRelDir, role, locale)
	promptAbs, err := fsx.ResolveInRoot(rec.RootPath, promptRepoRel)
	if err != nil {
		return domain.Solution{}, nil, err
	}
	solAbsDir, err := fsx.ResolveInRoot(rec.RootPath, solRelDir)
	if err != nil {
		return domain.Solution{}, nil, err
	}
	createdDir := false
	if _, statErr := os.Stat(solAbsDir); errors.Is(statErr, os.ErrNotExist) {
		createdDir = true
	}
	if err := os.MkdirAll(filepath.Dir(promptAbs), 0o755); err != nil {
		return domain.Solution{}, nil, domain.WrapError(domain.ErrInternal, "failed to create prompts directory", err)
	}
	// Re-check root jail after MkdirAll.
	if _, err := fsx.ResolveInRoot(rec.RootPath, promptRepoRel); err != nil {
		return domain.Solution{}, nil, err
	}
	if _, statErr := os.Stat(promptAbs); errors.Is(statErr, os.ErrNotExist) {
		starter := fmt.Sprintf("# %s\n\n%s\n", title, summary)
		if err := fsx.WriteAtomic(promptAbs, []byte(starter), 0o644); err != nil {
			return domain.Solution{}, nil, err
		}
	}

	rollback := func() {
		if createdDir {
			_ = os.RemoveAll(solAbsDir)
		}
	}

	key := domain.SolutionKey{Repo: rec.ID, Package: pkg, ID: id}
	s.poller.MarkSelfWrite(rec.ID, pkg, id, nil)

	// 1. solution add
	addArgs := map[string]any{
		"package":      pkg,
		"id":           id,
		"version":      version,
		"category":     category,
		"maturity":     maturity,
		"rights":       rights,
		"locale":       locale,
		"role":         role,
		"prompt_path":  promptRepoRel,
		"title":        title,
		"summary":      summary,
		"usage":        strings.TrimSpace(in.Usage),
		"tags":         in.Tags,
		"capabilities": in.Capabilities,
	}
	if _, err := s.reg.RunCommand(ctx, rec.RootPath, key, domain.AuthoringCommand{
		Op:   "solution.add",
		Args: addArgs,
	}); err != nil {
		rollback()
		return domain.Solution{}, nil, err
	}

	// 1b. optional solution locale describe (e.g. zh-CN display metadata without registering a template)
	for locCode, locText := range extraLocales {
		locCode = strings.TrimSpace(locCode)
		if locCode == "" || locCode == locale {
			continue
		}
		if strings.TrimSpace(locText.Title) == "" || strings.TrimSpace(locText.Summary) == "" {
			continue
		}
		if _, err := s.reg.RunCommand(ctx, rec.RootPath, key, domain.AuthoringCommand{
			Op: domain.OpSolutionLocaleDescribe,
			Args: map[string]any{
				"locale":  locCode,
				"title":   strings.TrimSpace(locText.Title),
				"summary": strings.TrimSpace(locText.Summary),
				"usage":   strings.TrimSpace(locText.Usage),
				"aliases": locText.Aliases,
			},
		}); err != nil {
			rollback()
			return domain.Solution{}, nil, err
		}
	}

	// 2. contract init
	if _, err := s.reg.RunCommand(ctx, rec.RootPath, key, domain.AuthoringCommand{
		Op: "contract.init",
		Args: map[string]any{
			"role":    role,
			"locale":  locale,
			"license": "internal",
		},
	}); err != nil {
		rollback()
		return domain.Solution{}, nil, err
	}

	// 3. catalog build
	if _, err := s.reg.BuildCatalog(ctx, rec.RootPath); err != nil {
		return domain.Solution{}, nil, err
	}

	// 4. catalog validate
	if _, err := s.reg.ValidateCatalog(ctx, rec.RootPath); err != nil {
		return domain.Solution{}, nil, err
	}

	sol, err := s.reader.GetSolution(ctx, key)
	if err != nil {
		return domain.Solution{}, nil, err
	}

	_, _ = s.hub.Publish(ctx, domain.EventSolutionChanged, domain.SolutionChangedPayload{
		Repo:     rec.ID,
		Key:      key,
		Revision: sol.Revision.Value,
		RelPaths: []string{"solution.json", fmt.Sprintf("prompts/%s.%s.md", role, locale), fmt.Sprintf("contracts/%s.%s.json", role, locale)},
		Origin:   domain.OriginWeft,
	})
	return sol, nil, nil
}

// ReadFile reads a bounded, root-jailed file inside a solution directory.
func (s *CoreService) ReadFile(ctx context.Context, key domain.SolutionKey, relPath string) (domain.FileContent, error) {
	return s.reader.ReadFile(ctx, key, relPath)
}

// WriteFile validates If-Match, writes a whitelisted human file (prompts/*.md or docs/*.md)
// atomically and byte-for-byte losslessly, and when a prompt changes bytes, enqueues a
// serialized contract refresh (--locale <locale>) + catalog build + catalog validate job.
func (s *CoreService) WriteFile(ctx context.Context, key domain.SolutionKey, relPath string, content []byte, expectedETag string) (domain.FileContent, *domain.Job, error) {
	if err := s.requireWritable(); err != nil {
		return domain.FileContent{}, nil, err
	}
	rec, err := s.store.Get(key.Repo)
	if err != nil {
		return domain.FileContent{}, nil, err
	}

	solRelDir := "solutions/" + key.Package + "/" + key.ID

	// Capture previous file hash (if present) so an identical no-op PUT causes zero
	// unnecessary contract/catalog churn while still enforcing If-Match and allowlist.
	var prevSHA string
	if existing, readErr := s.fs.ReadHumanFile(ctx, rec.RootPath, solRelDir, relPath); readErr == nil {
		prevSHA = existing.SHA256
	}

	s.poller.MarkSelfWrite(rec.ID, key.Package, key.ID, []string{relPath})
	fc, err := s.fs.WriteHumanFile(ctx, rec.RootPath, solRelDir, relPath, content, expectedETag)
	if err != nil {
		return domain.FileContent{}, nil, err
	}

	// No-op save (byte-for-byte identical): guarantee zero diff across repository.
	if prevSHA != "" && prevSHA == fc.SHA256 {
		return fc, nil, nil
	}

	rev, _ := s.reader.Revision(ctx, key)
	_, _ = s.hub.Publish(ctx, domain.EventSolutionChanged, domain.SolutionChangedPayload{
		Repo:     rec.ID,
		Key:      key,
		Revision: rev.Value,
		RelPaths: []string{fc.RelPath},
		Origin:   domain.OriginWeft,
	})

	// If a prompt file changed, refresh its companion contract (when present) and rebuild/validate catalog.
	if role, locale, isPrompt := parsePromptRelPath(fc.RelPath); isPrompt {
		contractRepoRel := fmt.Sprintf("%s/contracts/%s.%s.json", solRelDir, role, locale)
		hasContract := false
		if contractAbs, rErr := fsx.ResolveInRoot(rec.RootPath, contractRepoRel); rErr == nil {
			if info, stErr := os.Stat(contractAbs); stErr == nil && info.Mode().IsRegular() {
				hasContract = true
			}
		}

		job, jobErr := s.jobs.Submit(ctx, rec.ID, domain.JobContractRefresh, func(jobCtx context.Context, report jobs.ProgressFunc) (map[string]any, error) {
			s.poller.MarkSelfWrite(rec.ID, key.Package, key.ID, nil)
			res := map[string]any{
				"role":   role,
				"locale": locale,
			}
			if hasContract {
				report(0.25, "refreshing contract digest")
				refOut, err := s.reg.RefreshContract(jobCtx, rec.RootPath, key, role, locale)
				if err != nil {
					return res, err
				}
				res["contract_refresh"] = refOut.Envelope
			}
			report(0.65, "rebuilding catalog")
			buildOut, err := s.reg.BuildCatalog(jobCtx, rec.RootPath)
			if err != nil {
				return res, err
			}
			res["catalog_build"] = buildOut.Envelope

			report(0.90, "validating catalog")
			valOut, err := s.reg.ValidateCatalog(jobCtx, rec.RootPath)
			if err != nil {
				return res, err
			}
			res["catalog_validate"] = valOut.Envelope
			return res, nil
		})
		if jobErr != nil {
			return fc, nil, jobErr
		}
		return fc, &job, nil
	}

	return fc, nil, nil
}

// ApplyCommands plans or applies whitelisted template-registry AuthoringCommands.
// Dry-run returns sanitized argv previews without requiring If-Match or mutating disk.
func (s *CoreService) ApplyCommands(ctx context.Context, key domain.SolutionKey, expectedRev string, cmds []domain.AuthoringCommand, dryRun bool) (ApplyResult, *domain.Job, error) {
	if len(cmds) == 0 {
		return ApplyResult{}, nil, domain.NewError(domain.ErrInvalidArgument, "at least one authoring command is required")
	}
	for _, c := range cmds {
		if !domain.IsAllowedAuthoringOp(c.Op) && c.Op != "tutorial.validate" {
			return ApplyResult{}, nil, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("authoring operation %q is not allowed", c.Op))
		}
	}

	rec, err := s.store.Get(key.Repo)
	if err != nil {
		return ApplyResult{}, nil, err
	}

	if dryRun {
		out, err := s.reg.ApplyCommands(ctx, rec.RootPath, key, cmds, true)
		if err != nil {
			return ApplyResult{}, nil, err
		}
		return ApplyResult{
			DryRun:      true,
			ArgvPreview: out.ArgvPreview,
			Applied:     false,
		}, nil, nil
	}

	if err := s.requireWritable(); err != nil {
		return ApplyResult{}, nil, err
	}
	if err := s.verifySolutionIfMatch(ctx, key, expectedRev); err != nil {
		return ApplyResult{}, nil, err
	}

	unlock := s.lockRepoOp(rec.ID)
	defer unlock()

	// Re-verify revision under lock to close race windows.
	if err := s.verifySolutionIfMatch(ctx, key, expectedRev); err != nil {
		return ApplyResult{}, nil, err
	}

	s.poller.MarkSelfWrite(rec.ID, key.Package, key.ID, nil)
	out, err := s.reg.ApplyCommands(ctx, rec.RootPath, key, cmds, false)
	if err != nil {
		return ApplyResult{
			DryRun:         false,
			ArgvPreview:    out.ArgvPreview,
			Applied:        false,
			RegistryOutput: out.RegistryOutput,
		}, nil, err
	}

	// Queue catalog rebuild + validate so catalog.json and strict consumer read model stay fresh.
	job, jobErr := s.jobs.Submit(ctx, rec.ID, domain.JobBuild, func(jobCtx context.Context, report jobs.ProgressFunc) (map[string]any, error) {
		s.poller.MarkSelfWrite(rec.ID, key.Package, key.ID, nil)
		report(0.4, "rebuilding catalog")
		buildOut, err := s.reg.BuildCatalog(jobCtx, rec.RootPath)
		if err != nil {
			return nil, err
		}
		report(0.85, "validating catalog")
		valOut, err := s.reg.ValidateCatalog(jobCtx, rec.RootPath)
		if err != nil {
			return map[string]any{"catalog_build": buildOut.Envelope}, err
		}
		return map[string]any{
			"catalog_build":    buildOut.Envelope,
			"catalog_validate": valOut.Envelope,
		}, nil
	})
	if jobErr != nil {
		return ApplyResult{
			DryRun:         false,
			ArgvPreview:    out.ArgvPreview,
			Applied:        true,
			RegistryOutput: out.RegistryOutput,
		}, nil, jobErr
	}

	rev, _ := s.reader.Revision(ctx, key)
	_, _ = s.hub.Publish(ctx, domain.EventSolutionChanged, domain.SolutionChangedPayload{
		Repo:     rec.ID,
		Key:      key,
		Revision: rev.Value,
		Origin:   domain.OriginWeft,
	})

	return ApplyResult{
		DryRun:         false,
		ArgvPreview:    out.ArgvPreview,
		Applied:        true,
		RegistryOutput: out.RegistryOutput,
	}, &job, nil
}

// DeleteSolution verifies If-Match revision, moves the solution directory to trash
// (refusing if git working tree has dirty changes in that solution), and rebuilds catalog.
func (s *CoreService) DeleteSolution(ctx context.Context, key domain.SolutionKey, expectedRev string) error {
	if err := s.requireWritable(); err != nil {
		return err
	}
	rec, err := s.store.Get(key.Repo)
	if err != nil {
		return err
	}
	if err := s.verifySolutionIfMatch(ctx, key, expectedRev); err != nil {
		return err
	}

	unlock := s.lockRepoOp(rec.ID)
	defer unlock()

	if err := s.verifySolutionIfMatch(ctx, key, expectedRev); err != nil {
		return err
	}
	s.poller.MarkSelfWrite(rec.ID, key.Package, key.ID, nil)
	if err := s.fs.TrashSolution(ctx, rec.RootPath, "solutions/"+key.Package+"/"+key.ID); err != nil {
		return err
	}
	if _, err := s.reg.BuildCatalog(ctx, rec.RootPath); err != nil {
		return err
	}
	if _, err := s.reg.ValidateCatalog(ctx, rec.RootPath); err != nil {
		return err
	}
	_, _ = s.hub.Publish(ctx, domain.EventSolutionChanged, domain.SolutionChangedPayload{
		Repo:   rec.ID,
		Key:    key,
		Origin: domain.OriginWeft,
	})
	return nil
}

// Preview renders a prompt via promptrepo.RenderTemplate + ValidateInputValues.
func (s *CoreService) Preview(ctx context.Context, in PreviewInput) (PreviewResult, error) {
	res, err := s.reader.PreviewRender(ctx, repo.PreviewInput{
		Key:            in.Key,
		Role:           in.Role,
		Locale:         in.Locale,
		PromptOverride: in.PromptOverride,
		Variables:      in.Variables,
	})
	if err != nil {
		return PreviewResult{}, err
	}
	issues := make([]PreviewIssue, 0, len(res.Issues))
	for _, iss := range res.Issues {
		issues = append(issues, PreviewIssue{
			Code:    iss.Code,
			Field:   iss.Field,
			Message: iss.Message,
		})
	}
	return PreviewResult{
		Rendered:     res.Rendered,
		Placeholders: res.Placeholders,
		Missing:      res.Missing,
		Issues:       issues,
		Ready:        res.Ready,
	}, nil
}

// CreateJob enqueues an asynchronous, per-repo serialized job.
func (s *CoreService) CreateJob(ctx context.Context, in CreateJobInput) (domain.Job, error) {
	rec, err := s.store.Get(in.RepoID)
	if err != nil {
		return domain.Job{}, err
	}
	params := in.Params
	if params == nil {
		params = map[string]any{}
	}

	switch in.Kind {
	case domain.JobValidate:
		return s.jobs.Submit(ctx, rec.ID, in.Kind, func(jobCtx context.Context, report jobs.ProgressFunc) (map[string]any, error) {
			report(0.3, "validating catalog and consumer decode")
			chk, err := s.reader.CheckRepo(jobCtx, rec.ID)
			if err != nil {
				return nil, err
			}
			res := map[string]any{
				"ok":               chk.OK,
				"catalog_validate": chk.CatalogValidate,
				"consumer_strict":  chk.ConsumerStrict,
				"solution_count":   chk.SolutionCount,
				"catalog_digest":   chk.CatalogDigest,
			}
			if !chk.OK {
				return res, domain.NewError(domain.ErrRegistryFailed, "repository validation failed")
			}
			return res, nil
		})

	case domain.JobBuild:
		if err := s.requireWritable(); err != nil {
			return domain.Job{}, err
		}
		return s.jobs.Submit(ctx, rec.ID, in.Kind, func(jobCtx context.Context, report jobs.ProgressFunc) (map[string]any, error) {
			report(0.4, "building catalog")
			bRes, err := s.reg.BuildCatalog(jobCtx, rec.RootPath)
			if err != nil {
				return nil, err
			}
			report(0.85, "validating catalog")
			vRes, err := s.reg.ValidateCatalog(jobCtx, rec.RootPath)
			if err != nil {
				return map[string]any{"catalog_build": bRes.Envelope}, err
			}
			return map[string]any{
				"catalog_build":    bRes.Envelope,
				"catalog_validate": vRes.Envelope,
			}, nil
		})

	case domain.JobContractRefresh:
		if err := s.requireWritable(); err != nil {
			return domain.Job{}, err
		}
		pkg := paramString(params, "package")
		id := paramStringAny(params, "id", "solution_id")
		role := paramStringDefault(params, "role", "main")
		locale := paramStringDefault(params, "locale", "en")
		if pkg == "" || id == "" {
			return domain.Job{}, domain.NewError(domain.ErrInvalidArgument, "contract_refresh requires package and id")
		}
		key := domain.SolutionKey{Repo: rec.ID, Package: pkg, ID: id}
		return s.jobs.Submit(ctx, rec.ID, in.Kind, func(jobCtx context.Context, report jobs.ProgressFunc) (map[string]any, error) {
			s.poller.MarkSelfWrite(rec.ID, pkg, id, nil)
			report(0.3, "refreshing contract")
			refOut, err := s.reg.RefreshContract(jobCtx, rec.RootPath, key, role, locale)
			if err != nil {
				return nil, err
			}
			report(0.7, "rebuilding catalog")
			buildOut, err := s.reg.BuildCatalog(jobCtx, rec.RootPath)
			if err != nil {
				return map[string]any{"contract_refresh": refOut.Envelope}, err
			}
			report(0.9, "validating catalog")
			valOut, err := s.reg.ValidateCatalog(jobCtx, rec.RootPath)
			if err != nil {
				return map[string]any{"contract_refresh": refOut.Envelope, "catalog_build": buildOut.Envelope}, err
			}
			return map[string]any{
				"contract_refresh": refOut.Envelope,
				"catalog_build":    buildOut.Envelope,
				"catalog_validate": valOut.Envelope,
			}, nil
		})

	case domain.JobFixtureValidate:
		pkg := paramString(params, "package")
		id := paramStringAny(params, "id", "solution_id")
		role := paramStringDefault(params, "role", "main")
		locale := paramStringDefault(params, "locale", "en")
		if pkg == "" || id == "" {
			return domain.Job{}, domain.NewError(domain.ErrInvalidArgument, "fixture_validate requires package and id")
		}
		key := domain.SolutionKey{Repo: rec.ID, Package: pkg, ID: id}
		return s.jobs.Submit(ctx, rec.ID, in.Kind, func(jobCtx context.Context, report jobs.ProgressFunc) (map[string]any, error) {
			report(0.5, "validating fixtures")
			out, err := s.reg.ValidateFixtures(jobCtx, rec.RootPath, key, role, locale)
			if err != nil {
				return map[string]any{"fixture_validate": out.Envelope}, err
			}
			return map[string]any{"fixture_validate": out.Envelope}, nil
		})

	case JobTutorialValidate:
		pkg := paramString(params, "package")
		id := paramStringAny(params, "id", "solution_id")
		role := paramStringDefault(params, "role", "main")
		locale := paramStringDefault(params, "locale", "en")
		if pkg == "" || id == "" {
			return domain.Job{}, domain.NewError(domain.ErrInvalidArgument, "tutorial_validate requires package and id")
		}
		key := domain.SolutionKey{Repo: rec.ID, Package: pkg, ID: id}
		return s.jobs.Submit(ctx, rec.ID, in.Kind, func(jobCtx context.Context, report jobs.ProgressFunc) (map[string]any, error) {
			report(0.5, "validating tutorials")
			out, err := s.reg.ValidateTutorials(jobCtx, rec.RootPath, key, role, locale)
			if err != nil {
				return map[string]any{"tutorial_validate": out.Envelope}, err
			}
			return map[string]any{"tutorial_validate": out.Envelope}, nil
		})

	case domain.JobRecipeConformance:
		recipeFile := paramString(params, "recipe_file")
		if recipeFile == "" {
			if recipeID := paramString(params, "recipe_id"); recipeID != "" {
				if !strings.HasSuffix(recipeID, ".json") {
					recipeID += ".json"
				}
				recipeFile = "recipes/" + recipeID
			}
		}
		if recipeFile == "" {
			return domain.Job{}, domain.NewError(domain.ErrInvalidArgument, "recipe_conformance requires recipe_file or recipe_id")
		}
		return s.jobs.Submit(ctx, rec.ID, in.Kind, func(jobCtx context.Context, report jobs.ProgressFunc) (map[string]any, error) {
			report(0.5, "checking recipe conformance")
			out, err := s.reg.RunCommand(jobCtx, rec.RootPath, domain.SolutionKey{Repo: rec.ID}, domain.AuthoringCommand{
				Op:   "recipe.conformance",
				Args: map[string]any{"recipe_file": recipeFile},
			})
			if err != nil {
				return map[string]any{"recipe_conformance": out.Envelope}, err
			}
			return map[string]any{"recipe_conformance": out.Envelope}, nil
		})

	case domain.JobGitPull:
		if err := s.requireWritable(); err != nil {
			return domain.Job{}, err
		}
		opts := gitx.SyncOptions{
			Remote: paramString(params, "remote"),
			Branch: paramString(params, "branch"),
		}
		return s.jobs.Submit(ctx, rec.ID, in.Kind, func(jobCtx context.Context, report jobs.ProgressFunc) (map[string]any, error) {
			report(0.4, "pulling from git remote")
			res, err := gitx.Pull(jobCtx, rec.RootPath, opts)
			if err != nil {
				return nil, err
			}
			return map[string]any{"ok": res.OK, "branch": res.Branch, "head": res.Head, "note": res.Note}, nil
		})

	case domain.JobGitPush:
		if err := s.requireWritable(); err != nil {
			return domain.Job{}, err
		}
		opts := gitx.SyncOptions{
			Remote: paramString(params, "remote"),
			Branch: paramString(params, "branch"),
		}
		return s.jobs.Submit(ctx, rec.ID, in.Kind, func(jobCtx context.Context, report jobs.ProgressFunc) (map[string]any, error) {
			report(0.4, "pushing to git remote")
			res, err := gitx.Push(jobCtx, rec.RootPath, opts)
			if err != nil {
				return nil, err
			}
			return map[string]any{"ok": res.OK, "branch": res.Branch, "head": res.Head, "note": res.Note}, nil
		})

	default:
		return domain.Job{}, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("unsupported job kind %q", in.Kind))
	}
}

// GetJob returns a job snapshot by ID.
func (s *CoreService) GetJob(_ context.Context, jobID string) (domain.Job, error) {
	return s.jobs.Get(jobID)
}

// CancelJob cancels a queued or running job by ID.
func (s *CoreService) CancelJob(_ context.Context, jobID string) error {
	return s.jobs.Cancel(jobID)
}

// Recipes returns the configured RecipeService (nil in M1).
func (s *CoreService) Recipes() RecipeService { return s.recipes }

// Vault returns the configured VaultStore (nil in M1).
func (s *CoreService) Vault() VaultStore { return s.vault }

// Evidence returns the configured EvidenceStore (nil in M1).
func (s *CoreService) Evidence() EvidenceStore { return s.evidence }

// Events returns the EventHub for SSE streaming.
func (s *CoreService) Events() EventHub { return s.hubIfc }

func (s *CoreService) requireWritable() error {
	if s.mode == "ro" {
		return domain.NewError(domain.ErrDaemonRequired, "service is running in read-only mode")
	}
	return nil
}

func (s *CoreService) lockRepoOp(repoID string) func() {
	s.opMu.Lock()
	m, ok := s.repoLocks[repoID]
	if !ok {
		m = &sync.Mutex{}
		s.repoLocks[repoID] = m
	}
	s.opMu.Unlock()
	m.Lock()
	return m.Unlock
}

func (s *CoreService) verifySolutionIfMatch(ctx context.Context, key domain.SolutionKey, expectedRev string) error {
	want := strings.TrimSpace(expectedRev)
	if want == "" {
		return domain.NewError(domain.ErrPreconditionRequired, "If-Match revision header is required")
	}
	current, err := s.reader.Revision(ctx, key)
	if err != nil {
		return err
	}
	normWant := strings.Trim(want, `"`)
	if normWant != current.Value && want != current.ETag {
		return domain.NewError(domain.ErrRevisionConflict, "solution revision has changed").
			WithDetails(map[string]any{"current": current.ETag})
	}
	return nil
}

func parsePromptRelPath(rel string) (role, locale string, ok bool) {
	cleaned := filepath.ToSlash(strings.TrimPrefix(rel, "./"))
	parts := strings.Split(cleaned, "/")
	if len(parts) != 2 || parts[0] != "prompts" || !strings.HasSuffix(parts[1], ".md") {
		return "", "", false
	}
	stem := strings.TrimSuffix(parts[1], ".md")
	idx := strings.IndexByte(stem, '.')
	if idx <= 0 || idx >= len(stem)-1 {
		return "", "", false
	}
	return stem[:idx], stem[idx+1:], true
}

func paramString(m map[string]any, k string) string {
	v, ok := m[k]
	if !ok || v == nil {
		return ""
	}
	s, ok := v.(string)
	if ok {
		return strings.TrimSpace(s)
	}
	return strings.TrimSpace(fmt.Sprint(v))
}

func paramStringDefault(m map[string]any, k, def string) string {
	if s := paramString(m, k); s != "" {
		return s
	}
	return def
}

func paramStringAny(m map[string]any, keys ...string) string {
	for _, k := range keys {
		if s := paramString(m, k); s != "" {
			return s
		}
	}
	return ""
}

// WrapEventHub adapts an *events.Hub into a kernel.EventHub so sibling services
// (such as internal/vault/ingest) can publish onto the same SSE ring buffer.
func WrapEventHub(hub *events.Hub) EventHub {
	if hub == nil {
		return nil
	}
	return eventHubAdapter{hub: hub}
}

// eventHubAdapter bridges *events.Hub to kernel.EventHub without creating import cycles.
type eventHubAdapter struct {
	hub *events.Hub
}

func (a eventHubAdapter) Publish(ctx context.Context, eventType domain.EventType, payload any) (domain.Event, error) {
	return a.hub.Publish(ctx, eventType, payload)
}

func (a eventHubAdapter) Subscribe(ctx context.Context, lastEventID uint64) (Subscription, error) {
	sub, err := a.hub.Subscribe(ctx, lastEventID)
	if err != nil {
		return Subscription{}, err
	}
	return Subscription{
		Events: sub.Events,
		Cancel: sub.Cancel,
	}, nil
}

func (s *CoreService) RepoDiff(ctx context.Context, repoID, path string, maxBytes int) (domain.DiffResult, error) {
	rec, err := s.store.Get(repoID)
	if err != nil {
		return domain.DiffResult{}, err
	}
	return gitx.Diff(ctx, rec.RootPath, path, maxBytes)
}

func (s *CoreService) RepoHistory(ctx context.Context, repoID, path string, limit int) ([]domain.CommitEntry, error) {
	rec, err := s.store.Get(repoID)
	if err != nil {
		return nil, err
	}
	return gitx.Log(ctx, rec.RootPath, path, limit)
}

func (s *CoreService) RepoCommit(ctx context.Context, repoID string, in domain.RepoCommitInput) (domain.CommitResult, error) {
	if err := s.requireWritable(); err != nil {
		return domain.CommitResult{}, err
	}
	rec, err := s.store.Get(repoID)
	if err != nil {
		return domain.CommitResult{}, err
	}
	unlock := s.lockRepoOp(rec.ID)
	defer unlock()
	validate := in.Validate == nil || *in.Validate
	if validate {
		result, err := s.reg.ValidateCatalog(ctx, rec.RootPath)
		if err != nil || !result.OK {
			return domain.CommitResult{}, domain.WrapError(domain.ErrValidationFailed, "catalog validation failed", err)
		}
	}
	result, err := gitx.CommitLocal(ctx, rec.RootPath, in.Message, in.Paths)
	if err != nil {
		return domain.CommitResult{}, err
	}
	result.Validated = validate
	_, _ = s.hub.Publish(ctx, domain.EventRepoGitChanged, map[string]string{"repo_id": rec.ID, "commit_hash": result.CommitHash})
	return result, nil
}
