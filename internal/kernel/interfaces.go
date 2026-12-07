// Package kernel defines the canonical interface contracts between Weft's
// transport/control-plane layers (httpapi, daemon, mcpserver, app) and its
// domain implementations (repo, registry, fsx, watch, events, vault, evidence,
// recipe). Implementations depend on internal/domain and internal/kernel
// without creating circular dependencies.
package kernel

import (
	"context"
	"encoding/json"
	"io"
	"time"

	"github.com/yeisme/weft/internal/domain"
)

// ListSolutionsQuery filters and paginates solutions within a repository.
type ListSolutionsQuery struct {
	Query    string
	Category string
	Tag      string
	Maturity string
	Cursor   string
	Limit    int
}

// SolutionPage holds a single page of solutions.
type SolutionPage struct {
	Items      []domain.Solution
	Total      int
	NextCursor string
}

// PreviewInput specifies inputs for rendering a prompt through promptrepo.
type PreviewInput struct {
	Key            domain.SolutionKey
	Role           string
	Locale         string
	PromptOverride string
	Variables      map[string]any
}

// PreviewIssue describes a validation or missing-variable problem during preview.
type PreviewIssue struct {
	Code    string
	Field   string
	Message string
}

// PreviewResult contains rendered text and contract validation diagnostics.
type PreviewResult struct {
	Rendered     string
	Placeholders []string
	Missing      []string
	Issues       []PreviewIssue
	Ready        bool
}

// RepoReader provides strict in-process read access to template repositories
// via github.com/yeisme/promptrepo v0.7.0 plus Merkle revision and facets.
type RepoReader interface {
	ListSolutions(ctx context.Context, repoID string, q ListSolutionsQuery) (SolutionPage, error)
	GetSolution(ctx context.Context, key domain.SolutionKey) (domain.Solution, error)
	ReadFile(ctx context.Context, key domain.SolutionKey, relPath string) (domain.FileContent, error)
	Facets(ctx context.Context, repoID string) (domain.RepoFacets, error)
	Preview(ctx context.Context, in PreviewInput) (PreviewResult, error)
	Revision(ctx context.Context, key domain.SolutionKey) (domain.Revision, error)
}

// CreateSolutionInput defines inputs for compliant solution scaffolding via
// template-registry (defaults: en locale, -beta suffix, 1.0.0-beta.1).
type CreateSolutionInput struct {
	RepoID       string
	Package      string
	ID           string
	Version      string
	Category     string
	Maturity     string
	Rights       string
	Locale       string
	Title        string
	Summary      string
	Usage        string
	Tags         []string
	Capabilities []string
	Role         string
}

// RegistryRunResult captures the structured result of a template-registry CLI invocation.
type RegistryRunResult struct {
	OK       bool
	Argv     []string
	RawJSON  json.RawMessage
	ExitCode int
}

// ApplyResult captures dry-run argv previews or applied results for AuthoringCommands.
type ApplyResult struct {
	DryRun         bool
	ArgvPreview    [][]string
	Applied        bool
	RegistryOutput json.RawMessage
}

// RegistryWriter is the sole metadata mutation channel, delegating all JSON
// metadata writes to the bundled/configured template-registry CLI with per-repo
// serialization, context timeouts, and explicit --locale flags.
type RegistryWriter interface {
	PlanCommands(ctx context.Context, key domain.SolutionKey, cmds []domain.AuthoringCommand) ([][]string, error)
	ApplyCommands(ctx context.Context, key domain.SolutionKey, cmds []domain.AuthoringCommand, dryRun bool) (ApplyResult, error)
	CreateSolution(ctx context.Context, in CreateSolutionInput) (RegistryRunResult, error)
	RefreshContract(ctx context.Context, key domain.SolutionKey, role, locale string) (RegistryRunResult, error)
	BuildCatalog(ctx context.Context, repoID string) (RegistryRunResult, error)
	ValidateCatalog(ctx context.Context, repoID string) (RegistryRunResult, error)
	ValidateFixtures(ctx context.Context, key domain.SolutionKey) (RegistryRunResult, error)
	CheckRecipeConformance(ctx context.Context, repoID, recipeID string) (RegistryRunResult, error)
}

// FSWriter performs atomic, root-jailed file operations strictly limited to
// human-authored files (prompts/*.md and docs/*.md). Any metadata file write
// MUST fail with domain.ErrMetadataFileReadonly.
type FSWriter interface {
	WriteHumanFile(ctx context.Context, repoRoot, solutionRelDir, relPath string, content []byte, expectedETag string) (domain.FileContent, error)
	ReadHumanFile(ctx context.Context, repoRoot, solutionRelDir, relPath string) (domain.FileContent, error)
	TrashSolution(ctx context.Context, repoRoot, solutionRelDir string) error
}

// Subscription represents an active SSE consumer stream on EventHub.
type Subscription struct {
	Events <-chan domain.Event
	Cancel func()
}

// EventHub broadcasts sequenced domain events with a ring buffer supporting
// Last-Event-ID replay and resync signaling.
type EventHub interface {
	Publish(ctx context.Context, eventType domain.EventType, payload any) (domain.Event, error)
	Subscribe(ctx context.Context, lastEventID uint64) (Subscription, error)
}

// Watcher monitors registered template repositories using periodic stat
// snapshots and publishes domain.EventSolutionChanged events.
type Watcher interface {
	WatchRepo(ctx context.Context, repoID, repoRoot string) error
	UnwatchRepo(repoID string)
	Start(ctx context.Context) error
	Stop() error
}

// IngestAssetInput provides stream and metadata for content-addressed asset ingestion.
type IngestAssetInput struct {
	FilenameHint string
	Reader       io.Reader
	Kind         domain.AssetKind
	Slot         domain.AssetSlot
	ViewID       domain.AssetViewID
	Title        string
	Note         string
	Rights       domain.AssetRights
	Sensitivity  domain.AssetSensitivity
	SourceLabel  string
	Tags         []domain.AssetTag
}

// ListAssetsQuery filters vaulted assets (FTS5 trigram + LIKE fallback for <3 chars).
type ListAssetsQuery struct {
	Query              string
	Kind               domain.AssetKind
	Slot               domain.AssetSlot
	QAStatus           domain.QAStatus
	TagNS              string
	TagValue           string
	IncludeRestricted  bool
	IncludeUserPrivate bool
	Cursor             string
	Limit              int
}

// AssetPage holds a single page of vaulted assets.
type AssetPage struct {
	Items      []domain.Asset
	Total      int
	NextCursor string
}

// UpdateAssetPatch specifies partial mutable fields for an asset update.
type UpdateAssetPatch struct {
	Title       *string
	Note        *string
	Kind        *domain.AssetKind
	Slot        *domain.AssetSlot
	ViewID      *domain.AssetViewID
	Rights      *domain.AssetRights
	Sensitivity *domain.AssetSensitivity
	QAStatus    *domain.QAStatus
	Tags        []domain.AssetTag
	ReplaceTags bool
}

// UpdateCollectionPatch specifies mutable collection fields. Nil preserves the current value.
type UpdateCollectionPatch struct {
	Name         *string
	Kind         *domain.CollectionKind
	DefaultsJSON json.RawMessage
}

// VaultStore manages the local SQLite WAL + CAS Asset Vault, collections,
// and template_asset_links overlays.
type VaultStore interface {
	StudioStore
	AssetStore
}

// AssetStore is the asset and collection API used by the MCP adapters.
type AssetStore interface {
	IngestAsset(ctx context.Context, in IngestAssetInput) (domain.Asset, bool, error)
	GetAsset(ctx context.Context, id string) (domain.Asset, error)
	ListAssets(ctx context.Context, q ListAssetsQuery) (AssetPage, error)
	UpdateAsset(ctx context.Context, id string, expectedRev int64, patch UpdateAssetPatch) (domain.Asset, error)
	DeleteAsset(ctx context.Context, id string, expectedRev int64) error
	OpenAssetContent(ctx context.Context, id string, variant string) (io.ReadSeekCloser, string, int64, error)

	ListCollections(ctx context.Context, kind domain.CollectionKind) ([]domain.Collection, error)
	GetCollection(ctx context.Context, id string) (domain.Collection, error)
	CreateCollection(ctx context.Context, col domain.Collection) (domain.Collection, error)
	UpdateCollection(ctx context.Context, id string, expectedRev int64, patch UpdateCollectionPatch) (domain.Collection, error)
	DeleteCollection(ctx context.Context, id string, expectedRev int64) error
	UpsertCollectionItem(ctx context.Context, item domain.CollectionItem) error
	RemoveCollectionItem(ctx context.Context, collectionID, assetID string) error

	CreateLink(ctx context.Context, link domain.TemplateAssetLink) (domain.TemplateAssetLink, error)
	ListLinks(ctx context.Context, solutionRef, role, locale string) ([]domain.TemplateAssetLink, error)
	DeleteLink(ctx context.Context, id string) error
}

// ListEvidenceQuery filters append-only render evidence records.
type ListEvidenceQuery struct {
	SolutionRef string
	Role        string
	Locale      string
	Canonical   *bool
	Limit       int
}

// EvidenceStore manages append-only, immutable render_evidence lineage records.
type EvidenceStore interface {
	SummarizeEvidence(ctx context.Context, repoID string) ([]domain.SolutionEvidenceSummary, error)
	RecordEvidence(ctx context.Context, ev domain.RenderEvidence, forceStale bool) (domain.RenderEvidence, error)
	GetEvidence(ctx context.Context, id string) (domain.RenderEvidence, error)
	ListEvidence(ctx context.Context, q ListEvidenceQuery) ([]domain.RenderEvidence, error)
}

// RecipeService parses recipes into layered pipelines combining explicit
// depends_on edges and implicit step_output bindings, plus conformance checks.
type RecipeService interface {
	ListRecipes(ctx context.Context, repoID string) ([]domain.Recipe, error)
	GetRecipe(ctx context.Context, repoID, recipeID string) (domain.Recipe, error)
	CheckRecipe(ctx context.Context, repoID, recipeID string) (domain.RecipeConformance, error)
}

// RegisterRepoInput specifies a path-safe repository registration request.
type RegisterRepoInput struct {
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

// CreateJobInput triggers a serialized repository or vault job.
type CreateJobInput struct {
	RepoID string
	Kind   domain.JobKind
	Params map[string]any
}

// HealthInfo summarizes daemon control-plane readiness and mode.
type HealthInfo struct {
	Version    string
	API        int
	Role       string // "leader" | "client" | "readonly"
	Mode       string // "rw" | "ro"
	ActiveJobs int
	StartedAt  time.Time
}

// Service is the unified kernel use-case facade consumed by httpapi, daemon,
// and mcpserver.
type Service interface {
	Health(ctx context.Context) (HealthInfo, error)

	ListRepos(ctx context.Context) ([]domain.RepoSummary, error)
	RegisterRepo(ctx context.Context, in RegisterRepoInput) (domain.RepoSummary, error)
	RepoDiff(ctx context.Context, repoID, path string, maxBytes int) (domain.DiffResult, error)
	RepoHistory(ctx context.Context, repoID, path string, limit int) ([]domain.CommitEntry, error)
	RepoCommit(ctx context.Context, repoID string, in domain.RepoCommitInput) (domain.CommitResult, error)
	RepoStatus(ctx context.Context, repoID string) (domain.RepoStatus, error)
	RepoFacets(ctx context.Context, repoID string) (domain.RepoFacets, error)

	ListSolutions(ctx context.Context, repoID string, q ListSolutionsQuery) (SolutionPage, error)
	GetSolution(ctx context.Context, key domain.SolutionKey) (domain.Solution, error)
	CreateSolution(ctx context.Context, in CreateSolutionInput) (domain.Solution, *domain.Job, error)
	ReadFile(ctx context.Context, key domain.SolutionKey, relPath string) (domain.FileContent, error)
	WriteFile(ctx context.Context, key domain.SolutionKey, relPath string, content []byte, expectedETag string) (domain.FileContent, *domain.Job, error)
	ApplyCommands(ctx context.Context, key domain.SolutionKey, expectedRev string, cmds []domain.AuthoringCommand, dryRun bool) (ApplyResult, *domain.Job, error)
	Preview(ctx context.Context, in PreviewInput) (PreviewResult, error)

	CreateJob(ctx context.Context, in CreateJobInput) (domain.Job, error)
	GetJob(ctx context.Context, jobID string) (domain.Job, error)
	CancelJob(ctx context.Context, jobID string) error

	Recipes() RecipeService
	Vault() VaultStore
	Evidence() EvidenceStore
	Events() EventHub
}
