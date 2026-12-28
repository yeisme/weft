package apitypes

import "time"

// --- M10 ACP / Headless Agents & Sessions DTOs ---

// Values of ACPAgentDTO.PermissionSupport: how far Weft can hold an agent to its sandbox_mode.
const (
	// ACPPermissionEnforced: Weft applies the setting itself, by tool gate or CLI flags.
	ACPPermissionEnforced = "enforced"
	// ACPPermissionOnRequest: the agent asks before a change and Weft answers from the setting.
	ACPPermissionOnRequest = "on_request"
	// ACPPermissionUnsupported: the tool has no permission control Weft knows.
	ACPPermissionUnsupported = "unsupported"
	// ACPPermissionRemotePolicy: the paired node applies its own policy.
	ACPPermissionRemotePolicy = "remote_policy"
)

type ACPAgentDTO struct {
	ProviderID     string    `json:"provider_id,omitempty"`
	Model          string    `json:"model,omitempty"`
	ID             string    `json:"id"`
	Slug           string    `json:"slug"`
	Name           string    `json:"name"`
	Kind           string    `json:"kind"`
	Command        string    `json:"command"`
	Args           []string  `json:"args"`
	Workdir        string    `json:"workdir"`
	SandboxMode    string    `json:"sandbox_mode"`
	MaxConcurrency int       `json:"max_concurrency"`
	TimeoutSec     int       `json:"timeout_sec"`
	AllowedDirs    []string  `json:"allowed_dirs"`
	EnvAllowlist   []string  `json:"env_allowlist"`
	Enabled        bool      `json:"enabled"`
	Builtin        bool      `json:"builtin"`
	Status         string    `json:"status"`
	LastHealthAt   string    `json:"last_health_at,omitempty"`
	LastError      string    `json:"last_error,omitempty"`
	RemoteNodeID   string    `json:"remote_node_id,omitempty"`
	EngineID       string    `json:"engine_id,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`

	// PermissionSupport is one of the ACPPermission* values.
	PermissionSupport string `json:"permission_support,omitempty"`
}

type DiscoveredCLIDTO struct {
	Slug       string   `json:"slug"`
	Name       string   `json:"name"`
	Kind       string   `json:"kind"`
	Command    string   `json:"command"`
	Args       []string `json:"args"`
	Available  bool     `json:"available"`
	Version    string   `json:"version,omitempty"`
	Registered bool     `json:"registered"`
}

type ListACPAgentsResponse struct {
	Items      []ACPAgentDTO      `json:"items"`
	Discovered []DiscoveredCLIDTO `json:"discovered"`
}

type CreateACPAgentRequest struct {
	ProviderID     string   `json:"provider_id,omitempty"`
	Model          string   `json:"model,omitempty"`
	Slug           string   `json:"slug"`
	Name           string   `json:"name"`
	Kind           string   `json:"kind"`
	Command        string   `json:"command,omitempty"`
	Args           []string `json:"args,omitempty"`
	Workdir        string   `json:"workdir,omitempty"`
	SandboxMode    string   `json:"sandbox_mode,omitempty"`
	MaxConcurrency int      `json:"max_concurrency,omitempty"`
	TimeoutSec     int      `json:"timeout_sec,omitempty"`
	AllowedDirs    []string `json:"allowed_dirs,omitempty"`
	EnvAllowlist   []string `json:"env_allowlist,omitempty"`
	RemoteNodeID   string   `json:"remote_node_id,omitempty"`
	EngineID       string   `json:"engine_id,omitempty"`
	Enabled        *bool    `json:"enabled,omitempty"`
}

type PatchACPAgentRequest struct {
	ProviderID     *string   `json:"provider_id,omitempty"`
	Model          *string   `json:"model,omitempty"`
	Name           *string   `json:"name,omitempty"`
	Kind           *string   `json:"kind,omitempty"`
	Command        *string   `json:"command,omitempty"`
	Args           *[]string `json:"args,omitempty"`
	Workdir        *string   `json:"workdir,omitempty"`
	SandboxMode    *string   `json:"sandbox_mode,omitempty"`
	MaxConcurrency *int      `json:"max_concurrency,omitempty"`
	TimeoutSec     *int      `json:"timeout_sec,omitempty"`
	AllowedDirs    *[]string `json:"allowed_dirs,omitempty"`
	EnvAllowlist   *[]string `json:"env_allowlist,omitempty"`
	RemoteNodeID   *string   `json:"remote_node_id,omitempty"`
	EngineID       *string   `json:"engine_id,omitempty"`
	Enabled        *bool     `json:"enabled,omitempty"`
}

type ACPAgentHealthResponse struct {
	ID        string `json:"id"`
	Slug      string `json:"slug"`
	OK        bool   `json:"ok"`
	Status    string `json:"status"`
	LatencyMS int64  `json:"latency_ms"`
	Message   string `json:"message"`
	CheckedAt string `json:"checked_at"`
}

// ACP agent model catalogue sources reported in ACPAgentModelsResponse.Source.
const (
	// ACPModelsSourceProbe: the agent was started just now and advertised these models.
	ACPModelsSourceProbe = "probe"
	// ACPModelsSourceCache: an earlier probe of the same agent configuration answered.
	ACPModelsSourceCache = "cache"
	// ACPModelsSourcePreset: nothing to probe for this agent kind; the client falls back to its presets.
	ACPModelsSourcePreset = "preset"
	// ACPModelsSourceUnavailable: the probe could not run or the agent advertises no model choice.
	ACPModelsSourceUnavailable = "unavailable"
)

// ACPAgentModelChoice is one model an ACP peer offers through its `model` select option.
type ACPAgentModelChoice struct {
	ID          string `json:"id"`
	Name        string `json:"name,omitempty"`
	Description string `json:"description,omitempty"`
	Group       string `json:"group,omitempty"`
}

// ACPAgentModelsResponse answers POST /api/v1/acp/agents/{id}:models. Conditions such as a missing
// command, a refused workdir, a timeout or a peer without a model option are not HTTP errors:
// they return Source "unavailable" with a user-safe Message so clients can fall back to presets.
type ACPAgentModelsResponse struct {
	ID        string                `json:"id"`
	Slug      string                `json:"slug"`
	Source    string                `json:"source"` // probe | cache | preset | unavailable
	Current   string                `json:"current,omitempty"`
	Models    []ACPAgentModelChoice `json:"models"` // never null
	Message   string                `json:"message,omitempty"`
	CheckedAt string                `json:"checked_at,omitempty"`
}

// ProviderModelsRequest asks POST /api/v1/agent/providers:models for a model catalogue. Send either
// ProviderID (a saved provider, queried with its stored key) or Kind with optional BaseURL and
// APIKey (an unsaved provider). The two forms cannot be mixed, so a saved key is never sent to an
// endpoint chosen in the request. The key is used for this one call and is never stored or echoed.
type ProviderModelsRequest struct {
	ProviderID string `json:"provider_id,omitempty"`
	Kind       string `json:"kind,omitempty"`
	BaseURL    string `json:"base_url,omitempty"`
	APIKey     string `json:"api_key,omitempty"`
}

// ProviderModelsResponse lists model IDs, matching GET /api/v1/agent/providers/{id}/models.
type ProviderModelsResponse struct {
	Models []string `json:"models"`
}

type AgentMessageDTO struct {
	ProviderID      string             `json:"provider_id,omitempty"`
	Model           string             `json:"model,omitempty"`
	AgentID         string             `json:"agent_id,omitempty"`
	ID              string             `json:"id"`
	SessionID       string             `json:"session_id"`
	Role            string             `json:"role"`
	ContentMarkdown string             `json:"content_markdown"`
	ToolName        string             `json:"tool_name,omitempty"`
	Status          string             `json:"status"`
	DurationMS      int64              `json:"duration_ms"`
	ProviderMode    string             `json:"provider_mode,omitempty"`
	Proposals       []SkillProposalDTO `json:"proposals"`
	ToolCalls       []SkillToolCallDTO `json:"tool_calls,omitempty"`
	RunID           string             `json:"run_id,omitempty"`
	CreatedAt       time.Time          `json:"created_at"`
}

type AgentSessionDTO struct {
	ProviderID string            `json:"provider_id,omitempty"`
	Model      string            `json:"model,omitempty"`
	ID         string            `json:"id"`
	AgentID    string            `json:"agent_id"`
	AgentSlug  string            `json:"agent_slug"`
	Title      string            `json:"title"`
	Status     string            `json:"status"`
	AssetIDs   []string          `json:"asset_ids"`
	ProjectID  string            `json:"project_id,omitempty"`
	Query      string            `json:"query,omitempty"`
	Locale     string            `json:"locale"`
	Headless   bool              `json:"headless"`
	Messages   []AgentMessageDTO `json:"messages,omitempty"`
	CreatedAt  time.Time         `json:"created_at"`
	UpdatedAt  time.Time         `json:"updated_at"`
}

type ListAgentSessionsResponse struct {
	Items []AgentSessionDTO `json:"items"`
}

type WorkspaceReferenceDTO struct {
	Kind string `json:"kind"`
	ID   string `json:"id"`
}

type WorkspaceContextDTO struct {
	References       []WorkspaceReferenceDTO `json:"references,omitempty"`
	Route            string                  `json:"route,omitempty"`
	ProjectID        string                  `json:"project_id,omitempty"`
	PrototypeID      string                  `json:"prototype_id,omitempty"`
	ScreenID         string                  `json:"screen_id,omitempty"`
	CanvasBoardID    string                  `json:"canvas_board_id,omitempty"`
	TopicID          string                  `json:"topic_id,omitempty"`
	SelectedAssetIDs []string                `json:"selected_asset_ids,omitempty"`
}

type CreateAgentSessionRequest struct {
	ProviderID       string               `json:"provider_id,omitempty"`
	Model            string               `json:"model,omitempty"`
	AgentID          string               `json:"agent_id,omitempty"`
	AgentSlug        string               `json:"agent_slug,omitempty"`
	Title            string               `json:"title,omitempty"`
	AssetIDs         []string             `json:"asset_ids,omitempty"`
	ProjectID        string               `json:"project_id,omitempty"`
	Query            string               `json:"query,omitempty"`
	Locale           string               `json:"locale,omitempty"`
	Headless         bool                 `json:"headless,omitempty"`
	WorkspaceContext *WorkspaceContextDTO `json:"workspace_context,omitempty"`
}

type AgentPromptRequest struct {
	ProviderID       string               `json:"provider_id,omitempty"`
	Model            string               `json:"model,omitempty"`
	AgentID          string               `json:"agent_id,omitempty"`
	HistoryToken     string               `json:"history_token,omitempty"`
	Async            bool                 `json:"async,omitempty"`
	Queue            bool                 `json:"queue,omitempty"`
	Prompt           string               `json:"prompt"`
	AssetIDs         []string             `json:"asset_ids,omitempty"`
	ProjectID        string               `json:"project_id,omitempty"`
	Query            string               `json:"query,omitempty"`
	Locale           string               `json:"locale,omitempty"`
	Headless         bool                 `json:"headless,omitempty"`
	SkillSlug        string               `json:"skill_slug,omitempty"`
	WorkspaceContext *WorkspaceContextDTO `json:"workspace_context,omitempty"`
}

// AgentPromptResponse answers a message. A message sent while a link research runs in the conversation goes into that
// research at once: queued is set, turn_id is empty and run_id names the research.
type AgentPromptResponse struct {
	TurnID      string           `json:"turn_id,omitempty"`
	QueuedCount int              `json:"queued_count,omitempty"`
	Session     AgentSessionDTO  `json:"session"`
	Message     *AgentMessageDTO `json:"message,omitempty"`
	Queued      bool             `json:"queued"`
	JobID       string           `json:"job_id,omitempty"`
	RunID       string           `json:"run_id,omitempty"`
}

type AgentRunStepDTO struct {
	ID            string `json:"id"`
	Kind          string `json:"kind"`
	Label         string `json:"label"`
	Tool          string `json:"tool,omitempty"`
	ArgsSummary   string `json:"args_summary,omitempty"`
	ResultPreview string `json:"result_preview,omitempty"`
	Status        string `json:"status"`
	DurationMS    int64  `json:"duration_ms,omitempty"`
	StartedAt     string `json:"started_at,omitempty"`
	FinishedAt    string `json:"finished_at,omitempty"`
}

type AgentRunArtifactDTO struct {
	ID     string `json:"id"`
	Kind   string `json:"kind"`
	Title  string `json:"title"`
	Action string `json:"action,omitempty"`
	Href   string `json:"href,omitempty"`
}

type AgentSessionStatusResponse struct {
	SessionID   string                `json:"session_id"`
	RunID       string                `json:"run_id,omitempty"`
	Active      bool                  `json:"active"`
	Goal        string                `json:"goal,omitempty"`
	LastPrompt  string                `json:"last_prompt,omitempty"`
	AgentID     string                `json:"agent_id,omitempty"`
	AgentSlug   string                `json:"agent_slug,omitempty"`
	AgentName   string                `json:"agent_name,omitempty"`
	Phase       string                `json:"phase"`
	Status      string                `json:"status"`
	StartedAt   string                `json:"started_at,omitempty"`
	UpdatedAt   string                `json:"updated_at,omitempty"`
	FinishedAt  string                `json:"finished_at,omitempty"`
	DurationMS  int64                 `json:"duration_ms,omitempty"`
	Steps       []AgentRunStepDTO     `json:"steps"`
	Artifacts   []AgentRunArtifactDTO `json:"artifacts"`
	QueuedCount int                   `json:"queued_count,omitempty"`
	Error       string                `json:"error,omitempty"`
}

type CancelAgentSessionResponse struct {
	Cancelled bool   `json:"cancelled"`
	SessionID string `json:"session_id"`
	RunID     string `json:"run_id,omitempty"`
	Status    string `json:"status,omitempty"`
}

// --- M10 Event-Driven Dynamic Automation Engine DTOs ---

type AutomationRuleDTO struct {
	ID           string         `json:"id"`
	Slug         string         `json:"slug"`
	Name         string         `json:"name"`
	Description  string         `json:"description"`
	TriggerEvent string         `json:"trigger_event"`
	FilterQuery  string         `json:"filter_query"`
	ActionKind   string         `json:"action_kind"`
	ActionConfig map[string]any `json:"action_config"`
	SourceFile   string         `json:"source_file,omitempty"`
	Enabled      bool           `json:"enabled"`
	Builtin      bool           `json:"builtin"`
	RunCount     int64          `json:"run_count"`
	LastRunAt    string         `json:"last_run_at,omitempty"`
	CreatedAt    time.Time      `json:"created_at"`
	UpdatedAt    time.Time      `json:"updated_at"`
}

type ListAutomationRulesResponse struct {
	Items []AutomationRuleDTO `json:"items"`
}

type CreateAutomationRuleRequest struct {
	Slug         string         `json:"slug,omitempty"`
	Name         string         `json:"name"`
	Description  string         `json:"description,omitempty"`
	TriggerEvent string         `json:"trigger_event"`
	FilterQuery  string         `json:"filter_query,omitempty"`
	ActionKind   string         `json:"action_kind"`
	ActionConfig map[string]any `json:"action_config,omitempty"`
	Enabled      *bool          `json:"enabled,omitempty"`
}

type PatchAutomationRuleRequest struct {
	Name         *string        `json:"name,omitempty"`
	Description  *string        `json:"description,omitempty"`
	TriggerEvent *string        `json:"trigger_event,omitempty"`
	FilterQuery  *string        `json:"filter_query,omitempty"`
	ActionKind   *string        `json:"action_kind,omitempty"`
	ActionConfig map[string]any `json:"action_config,omitempty"`
	Enabled      *bool          `json:"enabled,omitempty"`
}

type AutomationRuleTestResponse struct {
	RuleID         string   `json:"rule_id"`
	MatchedCount   int      `json:"matched_count"`
	SampleAssetIDs []string `json:"sample_asset_ids"`
	PlannedAction  string   `json:"planned_action"`
}

type AutomationRunDTO struct {
	ID           string    `json:"id"`
	RuleID       string    `json:"rule_id"`
	RuleName     string    `json:"rule_name"`
	TriggerEvent string    `json:"trigger_event"`
	TriggerRef   string    `json:"trigger_ref"`
	Status       string    `json:"status"`
	Summary      string    `json:"summary"`
	DurationMS   int64     `json:"duration_ms"`
	CreatedAt    time.Time `json:"created_at"`
}

type ListAutomationRunsResponse struct {
	Items []AutomationRunDTO `json:"items"`
}

type EngineReloadResponse struct {
	Reloaded     bool     `json:"reloaded"`
	LoadedRules  int      `json:"loaded_rules"`
	LoadedSkills int      `json:"loaded_skills"`
	RulesLoaded  int      `json:"rules_loaded"`
	SkillsLoaded int      `json:"skills_loaded"`
	Files        []string `json:"files"`
}

// --- M10 Native Bilingual Content & Glossary DTOs ---

type ContentTranslationDTO struct {
	EntityType   string    `json:"entity_type"`
	EntityID     string    `json:"entity_id"`
	Locale       string    `json:"locale"`
	Title        string    `json:"title"`
	Summary      string    `json:"summary"`
	Note         string    `json:"note"`
	MarkdownDoc  string    `json:"markdown_doc"`
	SourceHash   string    `json:"source_hash"`
	ProviderMode string    `json:"provider_mode"`
	Stale        bool      `json:"stale"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type ListTranslationsResponse struct {
	EntityType string                  `json:"entity_type"`
	EntityID   string                  `json:"entity_id"`
	SourceHash string                  `json:"source_hash"`
	Items      []ContentTranslationDTO `json:"items"`
}

type UpsertTranslationRequest struct {
	Title        string `json:"title"`
	Summary      string `json:"summary"`
	Note         string `json:"note"`
	MarkdownDoc  string `json:"markdown_doc"`
	ProviderMode string `json:"provider_mode,omitempty"`
}

type TranslateRunRequest struct {
	EntityType   string `json:"entity_type,omitempty"` // "asset" | "project" | "" (free text)
	EntityID     string `json:"entity_id,omitempty"`
	SourceLocale string `json:"source_locale,omitempty"`
	TargetLocale string `json:"target_locale"`
	AgentID      string `json:"agent_id,omitempty"`
	ProviderID   string `json:"provider_id,omitempty"`
	Persist      bool   `json:"persist,omitempty"`
	Title        string `json:"title,omitempty"`
	Summary      string `json:"summary,omitempty"`
	Note         string `json:"note,omitempty"`
	MarkdownDoc  string `json:"markdown_doc,omitempty"`
	Text         string `json:"text,omitempty"`
}

type TranslateRunResponse struct {
	EntityType      string                 `json:"entity_type,omitempty"`
	EntityID        string                 `json:"entity_id,omitempty"`
	TargetLocale    string                 `json:"target_locale"`
	ProviderMode    string                 `json:"provider_mode"`
	PreservedTokens int                    `json:"preserved_tokens"`
	Persisted       bool                   `json:"persisted"`
	Title           string                 `json:"title,omitempty"`
	Summary         string                 `json:"summary,omitempty"`
	Note            string                 `json:"note,omitempty"`
	MarkdownDoc     string                 `json:"markdown_doc,omitempty"`
	Text            string                 `json:"text,omitempty"`
	TranslatedText  string                 `json:"translated_text,omitempty"`
	Notice          string                 `json:"notice,omitempty"`
	Translation     *ContentTranslationDTO `json:"translation,omitempty"`
}

type GlossaryTermDTO struct {
	ID           string    `json:"id"`
	SourceTerm   string    `json:"source_term"`
	TargetLocale string    `json:"target_locale"`
	TargetTerm   string    `json:"target_term"`
	Locked       bool      `json:"locked"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type ListGlossaryResponse struct {
	Items []GlossaryTermDTO `json:"items"`
}

type UpsertGlossaryRequest struct {
	SourceTerm   string `json:"source_term"`
	TargetLocale string `json:"target_locale"`
	TargetTerm   string `json:"target_term"`
	Locked       *bool  `json:"locked,omitempty"`
}
