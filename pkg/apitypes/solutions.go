package apitypes

import "encoding/json"

// SolutionKeyDTO identifies a solution within a repository.
type SolutionKeyDTO struct {
	Repo    string `json:"repo"`
	Package string `json:"package"`
	ID      string `json:"id"`
}

// RevisionDTO represents optimistic-locking revision metadata.
type RevisionDTO struct {
	Value  string `json:"value"`
	Merkle string `json:"merkle,omitempty"`
	ETag   string `json:"etag"`
}

// LocaleTextDTO holds localized title, summary, usage, and aliases.
type LocaleTextDTO struct {
	Title   string   `json:"title"`
	Summary string   `json:"summary"`
	Usage   string   `json:"usage,omitempty"`
	Aliases []string `json:"aliases,omitempty"`
}

// TemplateVariantDTO represents one role+locale prompt file inside a solution.
type TemplateVariantDTO struct {
	Locale         string   `json:"locale"`
	RelPath        string   `json:"rel_path"`
	Title          string   `json:"title,omitempty"`
	Summary        string   `json:"summary,omitempty"`
	Media          []string `json:"media,omitempty"`
	Consumers      []string `json:"consumers,omitempty"`
	TemplateDigest string   `json:"template_digest,omitempty"`
}

// InputSpecDTO describes a single prompt contract input (restricted to the 5
// promptrepo legal types: string, integer, number, boolean, enum).
type InputSpecDTO struct {
	Name         string            `json:"name"`
	Type         string            `json:"type"`
	Required     bool              `json:"required"`
	Default      any               `json:"default,omitempty"`
	Examples     []any             `json:"examples,omitempty"`
	Enum         []any             `json:"enum,omitempty"`
	Regex        string            `json:"regex,omitempty"`
	Min          *float64          `json:"min,omitempty"`
	Max          *float64          `json:"max,omitempty"`
	MinLength    *int              `json:"min_length,omitempty"`
	MaxLength    *int              `json:"max_length,omitempty"`
	Labels       map[string]string `json:"labels,omitempty"`
	Descriptions map[string]string `json:"descriptions,omitempty"`
	Sensitive    bool              `json:"sensitive,omitempty"`
	Sensitivity  string            `json:"sensitivity,omitempty"`
}

// ContractViewDTO projects a role+locale contract for UI consumption.
type ContractViewDTO struct {
	Role           string         `json:"role"`
	Locale         string         `json:"locale"`
	RelPath        string         `json:"rel_path,omitempty"`
	Inputs         []InputSpecDTO `json:"inputs"`
	TemplateDigest string         `json:"template_digest,omitempty"`
	Digest         string         `json:"digest,omitempty"`
	DigestFresh    bool           `json:"digest_fresh"`
	License        string         `json:"license,omitempty"`
	Permissions    []string       `json:"permissions,omitempty"`
}

// ConsistencyDTO reports bidirectional placeholder consistency.
type ConsistencyDTO struct {
	Declared     []string `json:"declared,omitempty"`
	Used         []string `json:"used,omitempty"`
	Undeclared   []string `json:"undeclared,omitempty"`
	Unused       []string `json:"unused,omitempty"`
	TypeWarnings []string `json:"type_warnings,omitempty"`
}

// FixtureCaseDTO represents one contract fixture test case.
type FixtureCaseDTO struct {
	Name          string         `json:"name"`
	RelPath       string         `json:"rel_path"`
	Role          string         `json:"role,omitempty"`
	Locale        string         `json:"locale,omitempty"`
	Variables     map[string]any `json:"variables,omitempty"`
	ExpectedError string         `json:"expected_error,omitempty"`
}

// FixtureSummaryDTO summarizes fixture test cases for a role.
type FixtureSummaryDTO struct {
	Total int              `json:"total"`
	Cases []FixtureCaseDTO `json:"cases,omitempty"`
}

// TutorialRefDTO describes a tutorial case linked to template/contract digests.
type TutorialRefDTO struct {
	ID             string `json:"id"`
	RelPath        string `json:"rel_path"`
	Locale         string `json:"locale,omitempty"`
	TemplateDigest string `json:"template_digest,omitempty"`
	ContractDigest string `json:"contract_digest,omitempty"`
	Stale          bool   `json:"stale"`
}

// LocaleMirrorDTO describes the review mirror state for a role.
type LocaleMirrorDTO struct {
	Canonical string `json:"canonical"`
	MirrorRel string `json:"mirror_rel,omitempty"`
	State     string `json:"state"`
	Basis     string `json:"basis,omitempty"`
}

// RoleDTO aggregates templates, contract, consistency, fixtures, tutorials, and mirror for one role.
type RoleDTO struct {
	Name        string               `json:"name"`
	Templates   []TemplateVariantDTO `json:"templates"`
	Contract    *ContractViewDTO     `json:"contract,omitempty"`
	Consistency ConsistencyDTO       `json:"consistency"`
	Fixtures    FixtureSummaryDTO    `json:"fixtures"`
	Tutorials   []TutorialRefDTO     `json:"tutorials,omitempty"`
	Mirror      LocaleMirrorDTO      `json:"mirror"`
}

// SolutionSummaryDTO is returned in paginated solution listings.
type SolutionSummaryDTO struct {
	Key          SolutionKeyDTO           `json:"key"`
	Version      string                   `json:"version"`
	Digest       string                   `json:"digest,omitempty"`
	Category     string                   `json:"category"`
	Maturity     string                   `json:"maturity"`
	Rights       string                   `json:"rights"`
	Tags         []string                 `json:"tags,omitempty"`
	Capabilities []string                 `json:"capabilities,omitempty"`
	Locales      map[string]LocaleTextDTO `json:"locales"`
	RoleCount    int                      `json:"role_count"`
	Revision     RevisionDTO              `json:"revision"`
}

// ListSolutionsResponse is returned by GET /api/v1/repos/{r}/solutions.
type ListSolutionsResponse struct {
	Items      []SolutionSummaryDTO `json:"items"`
	Total      int                  `json:"total"`
	NextCursor string               `json:"next_cursor,omitempty"`
}

// SolutionDetailDTO is returned by GET /api/v1/repos/{r}/solutions/{pkg}/{id}.
type SolutionDetailDTO struct {
	Key          SolutionKeyDTO             `json:"key"`
	Version      string                     `json:"version"`
	Digest       string                     `json:"digest,omitempty"`
	Category     string                     `json:"category"`
	Maturity     string                     `json:"maturity"`
	Rights       string                     `json:"rights"`
	Tags         []string                   `json:"tags,omitempty"`
	Capabilities []string                   `json:"capabilities,omitempty"`
	Locales      map[string]LocaleTextDTO   `json:"locales"`
	Roles        []RoleDTO                  `json:"roles"`
	Extensions   map[string]json.RawMessage `json:"extensions,omitempty"`
	Revision     RevisionDTO                `json:"revision"`
}

// CreateSolutionRequest is the body for POST /api/v1/repos/{r}/solutions.
// Defaults follow repository policy: locale="en", beta suffix, version="1.0.0-beta.1".
type CreateSolutionRequest struct {
	Package      string   `json:"package"`
	ID           string   `json:"id"`
	Version      string   `json:"version,omitempty"`
	Category     string   `json:"category,omitempty"`
	Maturity     string   `json:"maturity,omitempty"`
	Rights       string   `json:"rights,omitempty"`
	Locale       string   `json:"locale,omitempty"`
	Title        string   `json:"title"`
	Summary      string   `json:"summary"`
	Usage        string   `json:"usage,omitempty"`
	Tags         []string `json:"tags,omitempty"`
	Capabilities []string `json:"capabilities,omitempty"`
	Role         string   `json:"role,omitempty"`
}

// CreateSolutionResponse is returned by POST /api/v1/repos/{r}/solutions.
type CreateSolutionResponse struct {
	Solution SolutionDetailDTO `json:"solution"`
	Job      *JobDTO           `json:"job,omitempty"`
}

// FileContentDTO is returned by GET /api/v1/repos/{r}/solutions/{pkg}/{id}/files/{rel...}.
type FileContentDTO struct {
	RelPath  string `json:"rel_path"`
	Content  string `json:"content"`
	SHA256   string `json:"sha256"`
	ETag     string `json:"etag"`
	ReadOnly bool   `json:"read_only"`
}

// PutFileRequest is the body for PUT /api/v1/repos/{r}/solutions/{pkg}/{id}/files/{rel...}.
type PutFileRequest struct {
	Content string `json:"content"`
}

// PutFileResponse is returned after atomically writing a whitelisted human file.
type PutFileResponse struct {
	File       FileContentDTO `json:"file"`
	RefreshJob *JobDTO        `json:"refresh_job,omitempty"`
}

// AuthoringCommandDTO represents one whitelisted Registry authoring command.
type AuthoringCommandDTO struct {
	Op   string         `json:"op"`
	Args map[string]any `json:"args,omitempty"`
}

// ApplyCommandsRequest is the body for POST /api/v1/repos/{r}/solutions/{pkg}/{id}:apply.
type ApplyCommandsRequest struct {
	Commands []AuthoringCommandDTO `json:"commands"`
	DryRun   bool                  `json:"dry_run,omitempty"`
}

// ApplyCommandsResponse is returned by POST /api/v1/repos/{r}/solutions/{pkg}/{id}:apply.
type ApplyCommandsResponse struct {
	DryRun         bool            `json:"dry_run"`
	ArgvPreview    [][]string      `json:"argv_preview"`
	Applied        bool            `json:"applied"`
	SolutionRev    string          `json:"solution_rev,omitempty"`
	RegistryOutput json.RawMessage `json:"registry_output,omitempty"`
	Job            *JobDTO         `json:"job,omitempty"`
}

// PreviewRequest is the body for POST /api/v1/repos/{r}/preview.
type PreviewRequest struct {
	Package        string         `json:"package"`
	SolutionID     string         `json:"solution_id"`
	Role           string         `json:"role"`
	Locale         string         `json:"locale"`
	PromptOverride string         `json:"prompt_override,omitempty"`
	Variables      map[string]any `json:"variables,omitempty"`
}

// PreviewIssueDTO reports a missing or invalid contract variable during preview.
type PreviewIssueDTO struct {
	Code    string `json:"code"`
	Field   string `json:"field,omitempty"`
	Message string `json:"message"`
}

// PreviewResponse is returned by POST /api/v1/repos/{r}/preview.
type PreviewResponse struct {
	Rendered     string            `json:"rendered"`
	Placeholders []string          `json:"placeholders,omitempty"`
	Missing      []string          `json:"missing,omitempty"`
	Issues       []PreviewIssueDTO `json:"issues,omitempty"`
	Ready        bool              `json:"ready"`
}
