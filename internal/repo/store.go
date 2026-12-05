// Package repo manages the local repository registry store (${WEFT_DATA}/repos.json)
// and provides the strict in-process promptrepo v0.7.0 read model, Merkle revisions,
// dynamic catalog facets, locale mirror freshness, placeholder consistency, preview
// rendering, and dual-source repository verification.
package repo

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/fsx"
	"github.com/yeisme/weft/internal/gitx"
	"github.com/yeisme/weft/internal/platform"
	"github.com/yeisme/weft/internal/registry"
)

const (
	// EnvAllowedRoots configures allowlisted workspace roots as "alias=/abs/path,alias2=/abs/path2".
	EnvAllowedRoots = "WEFT_ALLOWED_ROOTS"
	reposFileName   = "repos.json"
)

var repoIDRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`)

// RegisteredRepo is the internal persisted record inside ${WEFT_DATA}/repos.json.
// RootPath is strictly internal and MUST NEVER be copied into domain.RepoSummary or HTTP DTOs.
type RegisteredRepo struct {
	ID              string    `json:"id"`
	DisplayLabel    string    `json:"display_label"`
	Description     string    `json:"description,omitempty"`
	RootPath        string    `json:"root_path"`
	DefaultLocale   string    `json:"default_locale,omitempty"`
	TaxonomyVersion string    `json:"taxonomy_version,omitempty"`
	RemoteHost      string    `json:"remote_host,omitempty"`
	RemoteRef       string    `json:"remote_ref,omitempty"`
	CreatedAt       time.Time `json:"created_at"`
	UpdatedAt       time.Time `json:"updated_at"`
}

// Summary converts an internal RegisteredRepo into a strictly path-free domain.RepoSummary.
func (r RegisteredRepo) Summary(gitBranch string) domain.RepoSummary {
	label := r.DisplayLabel
	if label == "" {
		label = r.ID
	}
	return domain.RepoSummary{
		ID:              r.ID,
		DisplayLabel:    label,
		Description:     r.Description,
		DefaultLocale:   r.DefaultLocale,
		TaxonomyVersion: r.TaxonomyVersion,
		RemoteHost:      r.RemoteHost,
		GitBranch:       gitBranch,
		CreatedAt:       r.CreatedAt,
		UpdatedAt:       r.UpdatedAt,
	}
}

// RepositoryJSON models repository.json at the root of a prompt template repository.
type RepositoryJSON struct {
	SchemaVersion   string `json:"schema_version"`
	ID              string `json:"id"`
	Name            string `json:"name,omitempty"`
	DefaultLocale   string `json:"default_locale"`
	TaxonomyVersion string `json:"taxonomy_version"`
}

// RegisterInput specifies a path-safe repository registration request.
type RegisterInput struct {
	ID           string
	DisplayLabel string
	Description  string
	GrantID      string
	RootAlias    string
	RelSubdir    string
	RemoteHost   string
	RemoteRef    string
	Scaffold     bool
	InitGit      bool
}

// GrantResolver maps an opaque native dialog grant ID to an authorized host directory path.
type GrantResolver func(grantID string) (string, error)

// StoreConfig configures the repository registry store.
type StoreConfig struct {
	DataDir       string
	AllowedRoots  map[string]string
	GrantResolver GrantResolver
	Registry      *registry.Adapter
}

type reposFilePayload struct {
	SchemaVersion string           `json:"schema_version"`
	Repos         []RegisteredRepo `json:"repos"`
}

// Store persists registered repositories atomically in ${WEFT_DATA}/repos.json (0600).
// It contains zero hardcoded personal paths or hostnames.
type Store struct {
	mu            sync.RWMutex
	filePath      string
	allowedRoots  map[string]string
	grantResolver GrantResolver
	reg           *registry.Adapter
	repos         map[string]RegisteredRepo
}

// NewStore opens or initializes the repository store under cfg.DataDir (or ${WEFT_DATA}).
func NewStore(cfg StoreConfig) (*Store, error) {
	dataDir := strings.TrimSpace(cfg.DataDir)
	if dataDir == "" {
		var err error
		dataDir, err = platform.DataDir()
		if err != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to resolve weft data directory", err)
		}
	}
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to create weft data directory", err)
	}

	allowed := make(map[string]string)
	if len(cfg.AllowedRoots) > 0 {
		for alias, p := range cfg.AllowedRoots {
			alias = strings.TrimSpace(alias)
			p = strings.TrimSpace(p)
			if alias != "" && p != "" {
				allowed[alias] = filepath.Clean(p)
			}
		}
	} else {
		for alias, p := range parseAllowedRootsEnv(os.Getenv(EnvAllowedRoots)) {
			allowed[alias] = p
		}
	}

	s := &Store{
		filePath:      filepath.Join(filepath.Clean(dataDir), reposFileName),
		allowedRoots:  allowed,
		grantResolver: cfg.GrantResolver,
		reg:           cfg.Registry,
		repos:         make(map[string]RegisteredRepo),
	}
	if err := s.load(); err != nil {
		return nil, err
	}
	return s, nil
}

func parseAllowedRootsEnv(raw string) map[string]string {
	out := make(map[string]string)
	for _, entry := range strings.Split(raw, ",") {
		entry = strings.TrimSpace(entry)
		if entry == "" {
			continue
		}
		eq := strings.IndexByte(entry, '=')
		if eq <= 0 || eq >= len(entry)-1 {
			continue
		}
		alias := strings.TrimSpace(entry[:eq])
		dir := strings.TrimSpace(entry[eq+1:])
		if alias != "" && dir != "" {
			out[alias] = filepath.Clean(dir)
		}
	}
	return out
}

func (s *Store) load() error {
	data, err := os.ReadFile(s.filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return domain.WrapError(domain.ErrInternal, "failed to read repository registry", err)
	}
	if len(strings.TrimSpace(string(data))) == 0 {
		return nil
	}
	var payload reposFilePayload
	if err := json.Unmarshal(data, &payload); err != nil {
		return domain.WrapError(domain.ErrInternal, "repository registry file is corrupt", err)
	}
	for _, r := range payload.Repos {
		if r.ID != "" && r.RootPath != "" {
			s.repos[r.ID] = r
		}
	}
	return nil
}

func (s *Store) saveLocked() error {
	list := make([]RegisteredRepo, 0, len(s.repos))
	for _, r := range s.repos {
		list = append(list, r)
	}
	sort.Slice(list, func(i, j int) bool {
		return list[i].ID < list[j].ID
	})
	payload := reposFilePayload{
		SchemaVersion: "weft.repos.v1",
		Repos:         list,
	}
	data, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to encode repository registry", err)
	}
	data = append(data, '\n')
	return fsx.WriteAtomic(s.filePath, data, 0o600)
}

// List returns all registered repositories without exposing any host absolute paths.
func (s *Store) List() []domain.RepoSummary {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]domain.RepoSummary, 0, len(s.repos))
	for _, r := range s.repos {
		out = append(out, r.Summary(""))
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].ID < out[j].ID
	})
	return out
}

// ListRecords returns a copy of internal RegisteredRepo records (server-internal only).
func (s *Store) ListRecords() []RegisteredRepo {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]RegisteredRepo, 0, len(s.repos))
	for _, r := range s.repos {
		out = append(out, r)
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].ID < out[j].ID
	})
	return out
}

// Get fetches one internal RegisteredRepo record by ID.
func (s *Store) Get(repoID string) (RegisteredRepo, error) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	r, ok := s.repos[repoID]
	if !ok {
		return RegisteredRepo{}, domain.NewError(domain.ErrNotFound, "repository not found")
	}
	return r, nil
}

// Register validates and registers a repository via an authorized GrantID or an
// allowlisted RootAlias + RelSubdir. Subprocess work (scaffold / git init) runs
// strictly outside the store mutex (fixes R5).
func (s *Store) Register(ctx context.Context, in RegisterInput) (domain.RepoSummary, error) {
	resolvedRoot, err := s.resolveAuthorizedRoot(in)
	if err != nil {
		return domain.RepoSummary{}, err
	}
	return s.registerResolved(ctx, resolvedRoot, in)
}

// RegisterTrustedLocal registers a local repository directory directly from a trusted
// server/CLI/test caller after validating symlinks, optional SSH metadata, and repository.json.
func (s *Store) RegisterTrustedLocal(ctx context.Context, absRoot string, in RegisterInput) (domain.RepoSummary, error) {
	if strings.TrimSpace(absRoot) == "" {
		return domain.RepoSummary{}, domain.NewError(domain.ErrInvalidArgument, "repository directory is required")
	}
	cleaned, err := filepath.Abs(absRoot)
	if err != nil {
		return domain.RepoSummary{}, domain.WrapError(domain.ErrPathDenied, "invalid repository directory", err)
	}
	if in.Scaffold {
		if err := os.MkdirAll(cleaned, 0o755); err != nil {
			return domain.RepoSummary{}, domain.WrapError(domain.ErrInternal, "failed to create repository directory", err)
		}
	}
	evalRoot, err := filepath.EvalSymlinks(cleaned)
	if err != nil {
		return domain.RepoSummary{}, domain.WrapError(domain.ErrPathDenied, "repository directory is not accessible", err)
	}
	return s.registerResolved(ctx, evalRoot, in)
}

func (s *Store) resolveAuthorizedRoot(in RegisterInput) (string, error) {
	if strings.TrimSpace(in.GrantID) != "" {
		if s.grantResolver == nil {
			return "", domain.NewError(domain.ErrPathDenied, "native directory grants are not available")
		}
		grantedPath, err := s.grantResolver(strings.TrimSpace(in.GrantID))
		if err != nil || strings.TrimSpace(grantedPath) == "" {
			return "", domain.NewError(domain.ErrPathDenied, "repository grant is invalid or expired")
		}
		evalRoot, err := filepath.EvalSymlinks(filepath.Clean(grantedPath))
		if err != nil {
			return "", domain.WrapError(domain.ErrPathDenied, "granted repository directory is not accessible", err)
		}
		return evalRoot, nil
	}

	alias := strings.TrimSpace(in.RootAlias)
	if alias == "" {
		return "", domain.NewError(domain.ErrPathDenied, "repository registration requires grant_id or an allowlisted root_alias")
	}
	baseRoot, ok := s.allowedRoots[alias]
	if !ok {
		return "", domain.NewError(domain.ErrPathDenied, "root_alias is not in the server allowlist")
	}

	subdir := strings.TrimSpace(in.RelSubdir)
	if subdir == "" || subdir == "." {
		evalRoot, err := filepath.EvalSymlinks(baseRoot)
		if err != nil {
			return "", domain.WrapError(domain.ErrPathDenied, "allowlisted root directory is not accessible", err)
		}
		return evalRoot, nil
	}

	resolved, err := fsx.ResolveInRoot(baseRoot, subdir)
	if err != nil {
		return "", err
	}
	if in.Scaffold {
		if err := os.MkdirAll(resolved, 0o755); err != nil {
			return "", domain.WrapError(domain.ErrInternal, "failed to create scaffold directory", err)
		}
		// Re-verify root jail after directory creation.
		resolved, err = fsx.ResolveInRoot(baseRoot, subdir)
		if err != nil {
			return "", err
		}
	}
	return resolved, nil
}

func (s *Store) registerResolved(ctx context.Context, evalRoot string, in RegisterInput) (domain.RepoSummary, error) {
	if in.RemoteHost != "" {
		if err := gitx.ValidateSSHHost(in.RemoteHost); err != nil {
			return domain.RepoSummary{}, err
		}
	}
	if in.RemoteRef != "" {
		if err := gitx.ValidateRemotePath(in.RemoteRef); err != nil {
			return domain.RepoSummary{}, err
		}
	}

	info, err := os.Stat(evalRoot)
	if err != nil || !info.IsDir() {
		return domain.RepoSummary{}, domain.NewError(domain.ErrPathDenied, "repository path must be an existing directory")
	}

	// Run optional scaffold / git init strictly outside the store mutex (R5).
	repoMetaPath, err := fsx.ResolveInRoot(evalRoot, "repository.json")
	if err != nil {
		return domain.RepoSummary{}, err
	}
	if _, statErr := os.Stat(repoMetaPath); errors.Is(statErr, os.ErrNotExist) {
		if !in.Scaffold {
			return domain.RepoSummary{}, domain.NewError(domain.ErrInvalidArgument, "directory is not a valid prompt repository (missing repository.json)")
		}
		if s.reg == nil {
			return domain.RepoSummary{}, domain.NewError(domain.ErrRegistryUnavailable, "template-registry adapter is required to scaffold a repository")
		}
		scaffoldID := strings.TrimSpace(in.ID)
		if scaffoldID == "" {
			scaffoldID = filepath.Base(evalRoot)
		}
		if !repoIDRe.MatchString(scaffoldID) {
			return domain.RepoSummary{}, domain.NewError(domain.ErrInvalidArgument, "repository id is invalid")
		}
		label := strings.TrimSpace(in.DisplayLabel)
		if label == "" {
			label = scaffoldID
		}
		if _, err := s.reg.InitRepository(ctx, evalRoot, scaffoldID, label, "en", "v1"); err != nil {
			return domain.RepoSummary{}, err
		}
		if _, err := s.reg.BuildCatalog(ctx, evalRoot); err != nil {
			return domain.RepoSummary{}, err
		}
	}

	meta, err := ReadRepositoryJSON(evalRoot)
	if err != nil {
		return domain.RepoSummary{}, err
	}

	if in.InitGit && !gitx.IsRepo(ctx, evalRoot) {
		if err := gitx.Init(ctx, evalRoot); err != nil {
			return domain.RepoSummary{}, err
		}
	}

	id := strings.TrimSpace(in.ID)
	if id == "" {
		id = meta.ID
	}
	if !repoIDRe.MatchString(id) {
		return domain.RepoSummary{}, domain.NewError(domain.ErrInvalidArgument, "repository id is invalid")
	}

	label := strings.TrimSpace(in.DisplayLabel)
	if label == "" {
		label = meta.Name
	}
	if label == "" {
		label = id
	}

	now := time.Now().UTC()
	s.mu.Lock()
	defer s.mu.Unlock()

	if existing, exists := s.repos[id]; exists && existing.RootPath != evalRoot {
		return domain.RepoSummary{}, domain.NewError(domain.ErrSolutionExists, "a different repository is already registered with this id")
	}

	createdAt := now
	if existing, exists := s.repos[id]; exists && !existing.CreatedAt.IsZero() {
		createdAt = existing.CreatedAt
	}

	rec := RegisteredRepo{
		ID:              id,
		DisplayLabel:    label,
		Description:     strings.TrimSpace(in.Description),
		RootPath:        evalRoot,
		DefaultLocale:   meta.DefaultLocale,
		TaxonomyVersion: meta.TaxonomyVersion,
		RemoteHost:      strings.TrimSpace(in.RemoteHost),
		RemoteRef:       strings.TrimSpace(in.RemoteRef),
		CreatedAt:       createdAt,
		UpdatedAt:       now,
	}
	s.repos[id] = rec
	if err := s.saveLocked(); err != nil {
		delete(s.repos, id)
		return domain.RepoSummary{}, err
	}
	return rec.Summary(""), nil
}

// Delete removes a repository registration from repos.json without touching files on disk.
func (s *Store) Delete(repoID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, exists := s.repos[repoID]; !exists {
		return domain.NewError(domain.ErrNotFound, "repository not found")
	}
	prev := s.repos[repoID]
	delete(s.repos, repoID)
	if err := s.saveLocked(); err != nil {
		s.repos[repoID] = prev
		return err
	}
	return nil
}

// ReadRepositoryJSON validates and decodes repository.json inside repoRoot.
func ReadRepositoryJSON(repoRoot string) (RepositoryJSON, error) {
	resolved, err := fsx.ResolveInRoot(repoRoot, "repository.json")
	if err != nil {
		return RepositoryJSON{}, err
	}
	data, err := os.ReadFile(resolved)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return RepositoryJSON{}, domain.NewError(domain.ErrInvalidArgument, "repository.json is missing")
		}
		return RepositoryJSON{}, domain.WrapError(domain.ErrInternal, "failed to read repository.json", err)
	}
	var meta RepositoryJSON
	if err := json.Unmarshal(data, &meta); err != nil {
		return RepositoryJSON{}, domain.WrapError(domain.ErrInvalidArgument, "repository.json is invalid JSON", err)
	}
	if strings.TrimSpace(meta.ID) == "" || strings.TrimSpace(meta.DefaultLocale) == "" {
		return RepositoryJSON{}, domain.NewError(domain.ErrInvalidArgument, "repository.json requires id and default_locale")
	}
	return meta, nil
}
