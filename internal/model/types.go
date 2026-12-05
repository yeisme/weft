package model

import "time"

// Project represents a managed template repository or workspace.
type Project struct {
	ID          string    `json:"id"`
	Name        string    `json:"name"`
	Description string    `json:"description,omitempty"`
	RootPath    string    `json:"root_path"`
	RepoPath    string    `json:"repo_path"`
	RemoteHost  string    `json:"remote_host,omitempty"`
	RemotePath  string    `json:"remote_path,omitempty"`
	GitBranch   string    `json:"git_branch,omitempty"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

// CreateProjectRequest defines inputs for registering or scaffolding a template project.
type CreateProjectRequest struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	RootPath    string `json:"root_path"`
	RepoPath    string `json:"repo_path,omitempty"`
	RemoteHost  string `json:"remote_host,omitempty"`
	RemotePath  string `json:"remote_path,omitempty"`
	Scaffold    bool   `json:"scaffold"`
	InitGit     bool   `json:"init_git"`
}

// ProjectHealth summarizes git, catalog, and remote sync state for a project.
type ProjectHealth struct {
	ProjectID      string   `json:"project_id"`
	Exists         bool     `json:"exists"`
	CatalogExists  bool     `json:"catalog_exists"`
	SolutionCount  int      `json:"solution_count"`
	GitBranch      string   `json:"git_branch,omitempty"`
	GitHead        string   `json:"git_head,omitempty"`
	GitDirty       bool     `json:"git_dirty"`
	ChangedFiles   []string `json:"changed_files,omitempty"`
	RemoteHost     string   `json:"remote_host,omitempty"`
	RemoteHead     string   `json:"remote_head,omitempty"`
	InSync         bool     `json:"in_sync"`
	ValidationOK   bool     `json:"validation_ok"`
	ValidationNote string   `json:"validation_note,omitempty"`
}

// SolutionSummary is a lightweight entry from catalog.json or directory scan.
type SolutionSummary struct {
	ID           string                 `json:"id"`
	PackageID    string                 `json:"package_id"`
	Version      string                 `json:"version"`
	Digest       string                 `json:"digest,omitempty"`
	Category     string                 `json:"category"`
	Tags         []string               `json:"tags"`
	Capabilities []string               `json:"capabilities"`
	Rights       string                 `json:"rights"`
	Maturity     string                 `json:"maturity"`
	Locales      map[string]LocaleMeta  `json:"locales"`
	Templates    []TemplateRef          `json:"templates"`
	Extra        map[string]any         `json:"extra,omitempty"`
	DirPath      string                 `json:"dir_path"`
}

// LocaleMeta holds localized title, summary, usage, and aliases.
type LocaleMeta struct {
	Title   string   `json:"title"`
	Summary string   `json:"summary"`
	Usage   string   `json:"usage,omitempty"`
	Aliases []string `json:"aliases,omitempty"`
}

// TemplateRef links a role and locale to a prompt file.
type TemplateRef struct {
	Role   string `json:"role"`
	Locale string `json:"locale"`
	Path   string `json:"path"`
}

// ContractFile represents a contract JSON file under contracts/.
type ContractFile struct {
	Name    string          `json:"name"`
	Path    string          `json:"path"`
	Content map[string]any  `json:"content"`
	Raw     string          `json:"raw"`
}

// PromptFile represents a markdown prompt file under prompts/.
type PromptFile struct {
	Name    string `json:"name"`
	Path    string `json:"path"`
	Content string `json:"content"`
}

// SolutionDetail contains the full editable bundle for a template solution.
type SolutionDetail struct {
	Summary   SolutionSummary `json:"summary"`
	RawJSON   string          `json:"raw_json"`
	Contracts []ContractFile  `json:"contracts"`
	Prompts   []PromptFile    `json:"prompts"`
	Docs      []PromptFile    `json:"docs"`
}

// SaveSolutionRequest updates or creates a solution bundle.
type SaveSolutionRequest struct {
	Category     string                `json:"category"`
	ID           string                `json:"id"`
	RawJSON      string                `json:"raw_json"`
	Contracts    []SaveFilePayload     `json:"contracts,omitempty"`
	Prompts      []SaveFilePayload     `json:"prompts,omitempty"`
	Docs         []SaveFilePayload     `json:"docs,omitempty"`
	RebuildAfter bool                  `json:"rebuild_after"`
}

// SaveFilePayload represents a named file to write inside a solution directory.
type SaveFilePayload struct {
	Name    string `json:"name"`
	Content string `json:"content"`
}

// CompileRequest asks the backend to render a prompt template with variables.
type CompileRequest struct {
	PromptContent string            `json:"prompt_content"`
	Variables     map[string]string `json:"variables"`
}

// CompileResponse returns the rendered prompt and any missing placeholders.
type CompileResponse struct {
	Rendered     string   `json:"rendered"`
	Placeholders []string `json:"placeholders"`
	Missing      []string `json:"missing"`
}

// DependencyItem describes the status of a local toolchain dependency.
type DependencyItem struct {
	Name    string `json:"name"`
	Found   bool   `json:"found"`
	Path    string `json:"path,omitempty"`
	Version string `json:"version,omitempty"`
}

// CommandResult captures stdout/stderr from a CLI operation.
type CommandResult struct {
	OK       bool   `json:"ok"`
	Command  string `json:"command"`
	Stdout   string `json:"stdout"`
	Stderr   string `json:"stderr,omitempty"`
	ExitCode int    `json:"exit_code"`
}
