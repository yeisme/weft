package apitypes

import "time"

type TemplateDemoDTO struct {
	ID              string         `json:"id"`
	RepoID          string         `json:"repo_id"`
	Package         string         `json:"package"`
	SolutionID      string         `json:"solution_id"`
	Role            string         `json:"role"`
	Title           string         `json:"title"`
	Summary         string         `json:"summary"`
	MediaAssetID    string         `json:"media_asset_id"`
	CompareAssetID  string         `json:"compare_asset_id"`
	PosterAssetID   string         `json:"poster_asset_id"`
	TargetModel     string         `json:"target_model"`
	VariablesJSON   map[string]any `json:"variables_json"`
	CompiledPreview string         `json:"compiled_preview"`
	IsFeatured      bool           `json:"is_featured"`
	Position        int            `json:"position"`
	CreatedAt       time.Time      `json:"created_at"`
	UpdatedAt       time.Time      `json:"updated_at"`
	Source          string         `json:"source"`
	MediaKind       string         `json:"media_kind"`
	MediaMIME       string         `json:"media_mime"`
	MediaURL        string         `json:"media_url"`
	ThumbURL        string         `json:"thumb_url"`
	CompareURL      string         `json:"compare_url"`
	PosterURL       string         `json:"poster_url"`
}
type AgentProviderDTO struct {
	ID           string    `json:"id"`
	Name         string    `json:"name"`
	Kind         string    `json:"kind"`
	BaseURL      string    `json:"base_url"`
	DefaultModel string    `json:"default_model"`
	HasAPIKey    bool      `json:"has_api_key"`
	IsDefault    bool      `json:"is_default"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type AgentProfileDTO struct {
	ID           string    `json:"id"`
	Slug         string    `json:"slug"`
	Name         string    `json:"name"`
	Description  string    `json:"description"`
	Icon         string    `json:"icon"`
	AccentColor  string    `json:"accent_color"`
	SystemPrompt string    `json:"system_prompt"`
	ProviderID   string    `json:"provider_id"`
	Model        string    `json:"model"`
	AllowedTools []string  `json:"allowed_tools"`
	Builtin      bool      `json:"builtin"`
	Enabled      bool      `json:"enabled"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type AgentToolCallDTO struct {
	Tool          string `json:"tool"`
	ArgsSummary   string `json:"args_summary"`
	Status        string `json:"status"`
	DurationMS    int64  `json:"duration_ms"`
	ResultPreview string `json:"result_preview"`
}

type AgentProposalDTO struct {
	ID           string         `json:"id"`
	Kind         string         `json:"kind"`
	Title        string         `json:"title"`
	Summary      string         `json:"summary"`
	TargetRef    string         `json:"target_ref"`
	BeforeText   string         `json:"before_text"`
	AfterText    string         `json:"after_text"`
	PatchPayload map[string]any `json:"patch_payload"`
	Applied      bool           `json:"applied"`
}

type AgentRunDTO struct {
	ID               string             `json:"id"`
	AgentID          string             `json:"agent_id"`
	ContextKind      string             `json:"context_kind"`
	ContextRef       string             `json:"context_ref"`
	Prompt           string             `json:"prompt"`
	Mode             string             `json:"mode"`
	Status           string             `json:"status"`
	ResponseMarkdown string             `json:"response_markdown"`
	ToolCalls        []AgentToolCallDTO `json:"tool_calls"`
	Proposals        []AgentProposalDTO `json:"proposals"`
	AppliedCount     int                `json:"applied_count"`
	DurationMS       int64              `json:"duration_ms"`
	CreatedAt        time.Time          `json:"created_at"`
	CompletedAt      time.Time          `json:"completed_at"`
}

type TemplateTranslateResponse struct {
	Repo                  string   `json:"repo"`
	Package               string   `json:"package"`
	SolutionID            string   `json:"solution_id"`
	Role                  string   `json:"role"`
	SourceLocale          string   `json:"source_locale"`
	TargetLocale          string   `json:"target_locale"`
	Mode                  string   `json:"mode"`
	SourceBody            string   `json:"source_body"`
	TranslatedBody        string   `json:"translated_body"`
	SourceTitle           string   `json:"source_title"`
	TranslatedTitle       string   `json:"translated_title"`
	SourceSummary         string   `json:"source_summary"`
	TranslatedSummary     string   `json:"translated_summary"`
	PlaceholdersSource    []string `json:"placeholders_source"`
	PlaceholdersPreserved []string `json:"placeholders_preserved"`
	PlaceholdersMissing   []string `json:"placeholders_missing"`
	PlaceholdersExtra     []string `json:"placeholders_extra"`
	FidelityOK            bool     `json:"fidelity_ok"`
	Warnings              []string `json:"warnings"`
}

type TelemetryEventDTO struct {
	ID         string         `json:"id"`
	Kind       string         `json:"kind"`
	Name       string         `json:"name"`
	Status     string         `json:"status"`
	DurationMS int64          `json:"duration_ms"`
	MetaJSON   map[string]any `json:"meta_json"`
	CreatedAt  time.Time      `json:"created_at"`
}
