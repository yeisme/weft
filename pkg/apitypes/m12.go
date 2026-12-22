package apitypes

import "time"

// --- M12 Topics & Modules DTOs ---

type TopicModuleDTO struct {
	ID        string    `json:"id"`
	TopicID   string    `json:"topic_id"`
	ProjectID string    `json:"project_id,omitempty"`
	Name      string    `json:"name"`
	Summary   string    `json:"summary"`
	Kind      string    `json:"kind"`
	Status    string    `json:"status"`
	SortOrder int       `json:"sort_order"`
	AssetIDs  []string  `json:"asset_ids"`
	Tags      []string  `json:"tags"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type TopicDTO struct {
	ID             string           `json:"id"`
	Slug           string           `json:"slug"`
	Name           string           `json:"name"`
	Description    string           `json:"description"`
	Color          string           `json:"color"`
	Icon           string           `json:"icon"`
	Status         string           `json:"status"`
	CoverAssetID   string           `json:"cover_asset_id,omitempty"`
	CoverURL       string           `json:"cover_url,omitempty"`
	Tags           []string         `json:"tags"`
	SortOrder      int              `json:"sort_order"`
	Modules        []TopicModuleDTO `json:"modules"`
	OpenTaskCount  int              `json:"open_task_count"`
	TotalTaskCount int              `json:"total_task_count"`
	CreatedAt      time.Time        `json:"created_at"`
	UpdatedAt      time.Time        `json:"updated_at"`
}

type ListTopicsResponse struct {
	Items []TopicDTO `json:"items"`
}

type CreateTopicRequest struct {
	Slug         string   `json:"slug,omitempty"`
	Name         string   `json:"name"`
	Description  string   `json:"description,omitempty"`
	Color        string   `json:"color,omitempty"`
	Icon         string   `json:"icon,omitempty"`
	Status       string   `json:"status,omitempty"`
	CoverAssetID string   `json:"cover_asset_id,omitempty"`
	Tags         []string `json:"tags,omitempty"`
	SortOrder    int      `json:"sort_order,omitempty"`
}

type PatchTopicRequest struct {
	Name         *string   `json:"name,omitempty"`
	Description  *string   `json:"description,omitempty"`
	Color        *string   `json:"color,omitempty"`
	Icon         *string   `json:"icon,omitempty"`
	Status       *string   `json:"status,omitempty"`
	CoverAssetID *string   `json:"cover_asset_id,omitempty"`
	Tags         *[]string `json:"tags,omitempty"`
	SortOrder    *int      `json:"sort_order,omitempty"`
}

type CreateModuleRequest struct {
	ProjectID string   `json:"project_id,omitempty"`
	Name      string   `json:"name"`
	Summary   string   `json:"summary,omitempty"`
	Kind      string   `json:"kind,omitempty"`
	Status    string   `json:"status,omitempty"`
	SortOrder int      `json:"sort_order,omitempty"`
	AssetIDs  []string `json:"asset_ids,omitempty"`
	Tags      []string `json:"tags,omitempty"`
}

type PatchModuleRequest struct {
	ProjectID *string   `json:"project_id,omitempty"`
	Name      *string   `json:"name,omitempty"`
	Summary   *string   `json:"summary,omitempty"`
	Kind      *string   `json:"kind,omitempty"`
	Status    *string   `json:"status,omitempty"`
	SortOrder *int      `json:"sort_order,omitempty"`
	AssetIDs  *[]string `json:"asset_ids,omitempty"`
	Tags      *[]string `json:"tags,omitempty"`
}

// --- M12 Creator Tasks DTOs ---

type TaskAgentRunDTO struct {
	AgentName  string    `json:"agent_name,omitempty"`
	ProviderID string    `json:"provider_id,omitempty"`
	Model      string    `json:"model,omitempty"`
	SessionID  string    `json:"session_id"`
	RunID      string    `json:"run_id,omitempty"`
	AgentID    string    `json:"agent_id"`
	Status     string    `json:"status"`
	CreatedAt  time.Time `json:"created_at"`
}

type TaskDTO struct {
	AgentRuns       []TaskAgentRunDTO `json:"agent_runs,omitempty"`
	ID              string            `json:"id"`
	Title           string            `json:"title"`
	DescriptionMD   string            `json:"description_md"`
	Status          string            `json:"status"`
	Priority        string            `json:"priority"`
	DueAt           string            `json:"due_at,omitempty"`
	TopicID         string            `json:"topic_id,omitempty"`
	ModuleID        string            `json:"module_id,omitempty"`
	ProjectID       string            `json:"project_id,omitempty"`
	AssetIDs        []string          `json:"asset_ids"`
	Tags            []string          `json:"tags"`
	AssigneeKind    string            `json:"assignee_kind"`
	AssigneeAgentID string            `json:"assignee_agent_id,omitempty"`
	SourceMDLine    int               `json:"source_md_line"`
	SortOrder       int               `json:"sort_order"`
	CreatedAt       time.Time         `json:"created_at"`
	UpdatedAt       time.Time         `json:"updated_at"`
}

type ListTasksResponse struct {
	Items []TaskDTO `json:"items"`
}

type CreateTaskRequest struct {
	Title           string   `json:"title"`
	DescriptionMD   string   `json:"description_md,omitempty"`
	Status          string   `json:"status,omitempty"`
	Priority        string   `json:"priority,omitempty"`
	DueAt           string   `json:"due_at,omitempty"`
	TopicID         string   `json:"topic_id,omitempty"`
	ModuleID        string   `json:"module_id,omitempty"`
	ProjectID       string   `json:"project_id,omitempty"`
	AssetIDs        []string `json:"asset_ids,omitempty"`
	Tags            []string `json:"tags,omitempty"`
	AssigneeKind    string   `json:"assignee_kind,omitempty"`
	AssigneeAgentID string   `json:"assignee_agent_id,omitempty"`
	SourceMDLine    int      `json:"source_md_line,omitempty"`
	SortOrder       int      `json:"sort_order,omitempty"`
}

type PatchTaskRequest struct {
	Title           *string   `json:"title,omitempty"`
	DescriptionMD   *string   `json:"description_md,omitempty"`
	Status          *string   `json:"status,omitempty"`
	Priority        *string   `json:"priority,omitempty"`
	DueAt           *string   `json:"due_at,omitempty"`
	TopicID         *string   `json:"topic_id,omitempty"`
	ModuleID        *string   `json:"module_id,omitempty"`
	ProjectID       *string   `json:"project_id,omitempty"`
	AssetIDs        *[]string `json:"asset_ids,omitempty"`
	Tags            *[]string `json:"tags,omitempty"`
	AssigneeKind    *string   `json:"assignee_kind,omitempty"`
	AssigneeAgentID *string   `json:"assignee_agent_id,omitempty"`
	SourceMDLine    *int      `json:"source_md_line,omitempty"`
	SortOrder       *int      `json:"sort_order,omitempty"`
}

type MoveTaskRequest struct {
	SourceMDLine      *int      `json:"source_md_line,omitempty"`
	Status            string    `json:"status"`
	BeforeID          string    `json:"before_id,omitempty"`
	ExpectedUpdatedAt time.Time `json:"expected_updated_at"`
	TopicID           *string   `json:"topic_id,omitempty"`
	ModuleID          *string   `json:"module_id,omitempty"`
	ProjectID         *string   `json:"project_id,omitempty"`
	Priority          *string   `json:"priority,omitempty"`
	AssigneeKind      *string   `json:"assignee_kind,omitempty"`
	AssigneeAgentID   *string   `json:"assignee_agent_id,omitempty"`
}

type RunTaskAgentRequest struct {
	WorkspaceContext *WorkspaceContextDTO `json:"workspace_context,omitempty"`
	ProviderID       string               `json:"provider_id,omitempty"`
	Model            string               `json:"model,omitempty"`
	Async            bool                 `json:"async,omitempty"`
	AssetIDs         []string             `json:"asset_ids,omitempty"`
	PromptOverride   string               `json:"prompt_override,omitempty"`
	AgentID          string               `json:"agent_id,omitempty"`
	Prompt           string               `json:"prompt,omitempty"`
	Locale           string               `json:"locale,omitempty"`
}

type RunTaskAgentResponse struct {
	Session         AgentSessionDTO  `json:"session"`
	Message         *AgentMessageDTO `json:"message,omitempty"`
	Async           bool             `json:"async"`
	Task            TaskDTO          `json:"task"`
	SessionID       string           `json:"session_id"`
	RunID           string           `json:"run_id,omitempty"`
	MessageMarkdown string           `json:"message_markdown"`
	ProviderMode    string           `json:"provider_mode"`
}

type SyncProjectTasksRequest struct {
	SyncBack *bool `json:"sync_back,omitempty"`
}

type SyncProjectTasksResponse struct {
	Synced          int       `json:"synced"`
	Created         int       `json:"created"`
	Updated         int       `json:"updated"`
	MarkdownUpdated bool      `json:"markdown_updated,omitempty"`
	Items           []TaskDTO `json:"items"`
}

// --- M12 Cross-Entity Tags DTO ---

type TagEntitiesResponse struct {
	Tag     string           `json:"tag"`
	Assets  []AssetDTO       `json:"assets"`
	Tasks   []TaskDTO        `json:"tasks"`
	Topics  []TopicDTO       `json:"topics"`
	Modules []TopicModuleDTO `json:"modules"`
}

// --- M12 Vercel & Cloudflare Deploy DTOs ---

type DeployAccountDTO struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type DeployProviderStatusDTO struct {
	Provider          string             `json:"provider"`
	Connected         bool               `json:"connected"`
	AuthSource        string             `json:"auth_source"` // "token" | "cli" | "env" | "none"
	CLIInstalled      bool               `json:"cli_installed"`
	CLIVersion        string             `json:"cli_version,omitempty"`
	CLICommand        string             `json:"cli_command"`
	AccountLabel      string             `json:"account_label,omitempty"`
	Accounts          []DeployAccountDTO `json:"accounts"`
	SelectedAccountID string             `json:"selected_account_id,omitempty"`
	TokenCreateURL    string             `json:"token_create_url"`
	CheckedAt         string             `json:"checked_at"`
}

type ListDeployProvidersResponse struct {
	Items []DeployProviderStatusDTO `json:"items"`
}

type ConnectDeployProviderRequest struct {
	Token     string `json:"token"`
	AccountID string `json:"account_id,omitempty"`
}

type CLILoginResponse struct {
	Provider     string `json:"provider"`
	Started      bool   `json:"started"`
	CLIInstalled bool   `json:"cli_installed"`
	LoginURL     string `json:"login_url,omitempty"`
	UserCode     string `json:"user_code,omitempty"`
	CommandHint  string `json:"command_hint"`
	Status       string `json:"status"`
	Message      string `json:"message"`
}

type DisconnectDeployProviderResponse struct {
	Disconnected bool   `json:"disconnected"`
	Provider     string `json:"provider"`
}

type DeployRunRequest struct {
	Provider   string `json:"provider"`    // "vercel" | "cloudflare" | "bundle"
	TargetKind string `json:"target_kind"` // "project" | "hub"
	ProjectID  string `json:"project_id,omitempty"`
	SiteName   string `json:"site_name,omitempty"`
	Locale     string `json:"locale,omitempty"`
	AccountID  string `json:"account_id,omitempty"`
}

type DeploymentDTO struct {
	ID           string    `json:"id"`
	Provider     string    `json:"provider"`
	TargetKind   string    `json:"target_kind"`
	ProjectID    string    `json:"project_id,omitempty"`
	SiteName     string    `json:"site_name"`
	Locale       string    `json:"locale"`
	Status       string    `json:"status"`
	URL          string    `json:"url,omitempty"`
	InspectURL   string    `json:"inspect_url,omitempty"`
	AccountName  string    `json:"account_name,omitempty"`
	Summary      string    `json:"summary"`
	ErrorMessage string    `json:"error_message,omitempty"`
	DurationMS   int64     `json:"duration_ms"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type ListDeploymentsResponse struct {
	Items []DeploymentDTO `json:"items"`
}
