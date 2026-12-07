// Package apitypes defines the stable, path-free /api/v1 HTTP and SSE DTOs
// shared across the Weft daemon, typed clients, MyGo desktop host, and
// generated TypeScript contracts for studio/.
package apitypes

import "time"

// APIVersion is the current major /api/v1 protocol version.
const APIVersion = 1

// ErrorDetail is the canonical error body inside ErrorEnvelope.
type ErrorDetail struct {
	Code      string         `json:"code"`
	Message   string         `json:"message"`
	Details   map[string]any `json:"details,omitempty"`
	Retryable bool           `json:"retryable"`
}

// ErrorEnvelope is returned for all non-2xx /api/v1 responses.
type ErrorEnvelope struct {
	Error ErrorDetail `json:"error"`
}

// HealthResponse is returned by GET /api/v1/health.
type HealthResponse struct {
	Version    string    `json:"version"`
	API        int       `json:"api"`
	Role       string    `json:"role"` // "leader" | "client" | "readonly"
	Mode       string    `json:"mode"` // "rw" | "ro"
	ActiveJobs int       `json:"active_jobs"`
	StartedAt  time.Time `json:"started_at"`
}

// DrainResponse is returned by POST /api/v1/admin/drain.
type DrainResponse struct {
	Draining   bool `json:"draining"`
	ActiveJobs int  `json:"active_jobs"`
}

// RepoGrantDTO is returned after authorizing a repository (e.g., via native
// directory picker or allowlisted browser registration). It intentionally
// omits any host absolute path.
type RepoGrantDTO struct {
	RepoID       string `json:"repo_id"`
	DisplayLabel string `json:"display_label"`
}

// RepoDTO describes a registered template repository without host paths.
type RepoDTO struct {
	ID              string    `json:"id"`
	DisplayLabel    string    `json:"display_label"`
	Description     string    `json:"description,omitempty"`
	DefaultLocale   string    `json:"default_locale,omitempty"`
	TaxonomyVersion string    `json:"taxonomy_version,omitempty"`
	RemoteHost      string    `json:"remote_host,omitempty"`
	GitBranch       string    `json:"git_branch,omitempty"`
	CreatedAt       time.Time `json:"created_at,omitempty"`
	UpdatedAt       time.Time `json:"updated_at,omitempty"`
}

// ListReposResponse is returned by GET /api/v1/repos.
type ListReposResponse struct {
	Items []RepoDTO `json:"items"`
}

// RegisterRepoRequest registers a template repository using either an opaque
// native dialog GrantID or a RootAlias + relative RelSubdir validated against
// server-configured allowlisted workspace roots.
type RegisterRepoRequest struct {
	ID           string `json:"id,omitempty"`
	DisplayLabel string `json:"display_label,omitempty"`
	Description  string `json:"description,omitempty"`
	GrantID      string `json:"grant_id,omitempty"`
	RootAlias    string `json:"root_alias,omitempty"`
	RelSubdir    string `json:"rel_subdir,omitempty"`
	RemoteHost   string `json:"remote_host,omitempty"`
	RemoteRef    string `json:"remote_ref,omitempty"`
	Scaffold     bool   `json:"scaffold,omitempty"`
	InitGit      bool   `json:"init_git,omitempty"`
}

// RepoStatusDTO is returned by GET /api/v1/repos/{r}/status.
type RepoStatusDTO struct {
	RepoID         string    `json:"repo_id"`
	DisplayLabel   string    `json:"display_label"`
	CatalogExists  bool      `json:"catalog_exists"`
	CatalogDigest  string    `json:"catalog_digest,omitempty"`
	SolutionCount  int       `json:"solution_count"`
	GitBranch      string    `json:"git_branch,omitempty"`
	GitHead        string    `json:"git_head,omitempty"`
	GitDirty       bool      `json:"git_dirty"`
	ChangedFiles   []string  `json:"changed_files,omitempty"` // Repo-relative paths only.
	ValidationOK   bool      `json:"validation_ok"`
	ValidationNote string    `json:"validation_note,omitempty"`
	CheckedAt      time.Time `json:"checked_at,omitempty"`
}

// FacetBucketDTO holds one value and count for data-driven catalog facets.
type FacetBucketDTO struct {
	Value string `json:"value"`
	Count int    `json:"count"`
}

// RepoFacetsDTO is returned by GET /api/v1/repos/{r}/facets.
type RepoFacetsDTO struct {
	Categories   []FacetBucketDTO `json:"categories"`
	Maturities   []FacetBucketDTO `json:"maturities"`
	Tags         []FacetBucketDTO `json:"tags"`
	Capabilities []FacetBucketDTO `json:"capabilities"`
	Rights       []FacetBucketDTO `json:"rights"`
	Locales      []FacetBucketDTO `json:"locales"`
}

type AuthStatusResponse struct {
	AuthRequired  bool `json:"auth_required"`
	Authenticated bool `json:"authenticated"`
	ReadonlyMode  bool `json:"readonly_mode"`
}

type AuthSessionRequest struct {
	Token string `json:"token"`
}

type MCPToolDetailDTO = MCPToolSummaryDTO
type MCPToolSummaryDTO struct {
	InputSchema map[string]any `json:"input_schema"`
	ReadOnly    bool           `json:"read_only"`
	Name        string         `json:"name"`
	Description string         `json:"description"`
}

type MCPStatusResponse struct {
	HTTPEndpoint    string              `json:"http_endpoint"`
	ResourcesCount  int                 `json:"resources_count"`
	PromptsCount    int                 `json:"prompts_count"`
	ClientSnippets  map[string]string   `json:"client_snippets"`
	RecentCalls     []TelemetryEventDTO `json:"recent_calls"`
	Ready           bool                `json:"ready"`
	Transport       string              `json:"transport"`
	Command         string              `json:"command"`
	Args            []string            `json:"args"`
	ToolCount       int                 `json:"tool_count"`
	Tools           []MCPToolSummaryDTO `json:"tools"`
	VaultAssetCount int                 `json:"vault_asset_count"`
	KitCount        int                 `json:"kit_count"`
	RepoCount       int                 `json:"repo_count"`
}
