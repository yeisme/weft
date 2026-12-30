package domain

import "time"

type AgentProvider struct {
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

type AgentProfile struct {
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

type AgentToolCall struct {
	Tool          string `json:"tool"`
	ArgsSummary   string `json:"args_summary"`
	Status        string `json:"status"`
	DurationMS    int64  `json:"duration_ms"`
	ResultPreview string `json:"result_preview"`
}

type AgentProposal struct {
	ID             string         `json:"id"`
	Kind           string         `json:"kind"`
	Title          string         `json:"title"`
	Summary        string         `json:"summary"`
	TargetRef      string         `json:"target_ref"`
	BeforeText     string         `json:"before_text"`
	AfterText      string         `json:"after_text"`
	PatchPayload   map[string]any `json:"patch_payload"`
	ReceiptPending bool           `json:"receipt_pending,omitempty"`
	Applying       bool           `json:"applying,omitempty"`
	Applied        bool           `json:"applied"`
}

type AgentRun struct {
	ID               string          `json:"id"`
	AgentID          string          `json:"agent_id"`
	ContextKind      string          `json:"context_kind"`
	ContextRef       string          `json:"context_ref"`
	Prompt           string          `json:"prompt"`
	Mode             string          `json:"mode"`
	Status           string          `json:"status"`
	ResponseMarkdown string          `json:"response_markdown"`
	ToolCalls        []AgentToolCall `json:"tool_calls"`
	Proposals        []AgentProposal `json:"proposals"`
	AppliedCount     int             `json:"applied_count"`
	DurationMS       int64           `json:"duration_ms"`
	CreatedAt        time.Time       `json:"created_at"`
	CompletedAt      time.Time       `json:"completed_at"`
}

type TelemetryEvent struct {
	ID         string         `json:"id"`
	Kind       string         `json:"kind"`
	Name       string         `json:"name"`
	Status     string         `json:"status"`
	DurationMS int64          `json:"duration_ms"`
	MetaJSON   map[string]any `json:"meta_json"`
	CreatedAt  time.Time      `json:"created_at"`
}
