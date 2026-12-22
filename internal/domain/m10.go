package domain

import (
	"strings"
	"time"
	"unicode"
)

// ValidateAgentTarget checks optional routing fields before they enter public
// session and agent records. Provider availability is checked at admission.
func ValidateAgentTarget(provider, model string) error {
	for _, value := range []string{provider, model} {
		if len(value) > 256 || strings.IndexFunc(value, unicode.IsControl) >= 0 || ValidatePublicData(value) != nil {
			return NewError(ErrInvalidArgument, "invalid provider or model")
		}
	}
	if model == "{{prompt}}" || strings.HasPrefix(model, "-") {
		return NewError(ErrInvalidArgument, "invalid model")
	}
	return nil
}

// ACPAgentKind classifies how Weft invokes an agent runtime.
type ACPAgentKind string

const (
	AgentKindBYOK        ACPAgentKind = "byok"
	AgentKindACPStdio    ACPAgentKind = "acp_stdio"
	AgentKindHeadlessCLI ACPAgentKind = "headless_cli"
	AgentKindACPRemote   ACPAgentKind = "acp_remote"
)

func (k ACPAgentKind) Valid() bool {
	switch k {
	case AgentKindBYOK, AgentKindACPStdio, AgentKindHeadlessCLI, AgentKindACPRemote:
		return true
	default:
		return false
	}
}

// SandboxMode constrains filesystem and mutation privileges for external agents.
type SandboxMode string

const (
	SandboxReadOnly       SandboxMode = "read_only"
	SandboxWorkspaceWrite SandboxMode = "workspace_write"
	SandboxConfirmAll     SandboxMode = "confirm_all"
)

func (m SandboxMode) Valid() bool {
	switch m {
	case SandboxReadOnly, SandboxWorkspaceWrite, SandboxConfirmAll:
		return true
	default:
		return false
	}
}

// ACPAgent represents a builtin BYOK, ACP stdio, or Headless CLI agent definition.
type ACPAgent struct {
	ProviderID     string       `json:"provider_id,omitempty"`
	Model          string       `json:"model,omitempty"`
	ID             string       `json:"id"`
	Slug           string       `json:"slug"`
	Name           string       `json:"name"`
	Kind           ACPAgentKind `json:"kind"`
	Command        string       `json:"command"`
	Args           []string     `json:"args"`
	Workdir        string       `json:"workdir"`
	SandboxMode    SandboxMode  `json:"sandbox_mode"`
	MaxConcurrency int          `json:"max_concurrency"`
	TimeoutSec     int          `json:"timeout_sec"`
	AllowedDirs    []string     `json:"allowed_dirs"`
	EnvAllowlist   []string     `json:"env_allowlist"`
	Enabled        bool         `json:"enabled"`
	Builtin        bool         `json:"builtin"`
	Status         string       `json:"status"`
	LastHealthAt   string       `json:"last_health_at"`
	LastError      string       `json:"last_error"`
	RemoteNodeID   string       `json:"remote_node_id,omitempty"`
	EngineID       string       `json:"engine_id,omitempty"`
	CreatedAt      time.Time    `json:"created_at"`
	UpdatedAt      time.Time    `json:"updated_at"`
}

// AgentSession persists a multi-turn or headless conversation thread.
type AgentSession struct {
	ProviderID string         `json:"provider_id,omitempty"`
	Model      string         `json:"model,omitempty"`
	TargetHash string         `json:"-"`
	ID         string         `json:"id"`
	AgentID    string         `json:"agent_id"`
	AgentSlug  string         `json:"agent_slug"`
	Title      string         `json:"title"`
	Status     string         `json:"status"`
	AssetIDs   []string       `json:"asset_ids"`
	ProjectID  string         `json:"project_id"`
	Query      string         `json:"query"`
	Locale     string         `json:"locale"`
	Headless   bool           `json:"headless"`
	Messages   []AgentMessage `json:"messages,omitempty"`
	CreatedAt  time.Time      `json:"created_at"`
	UpdatedAt  time.Time      `json:"updated_at"`
}

// AgentMessage stores one turn or tool emission inside an AgentSession.
type AgentMessage struct {
	ProviderID      string          `json:"provider_id,omitempty"`
	Model           string          `json:"model,omitempty"`
	AgentID         string          `json:"agent_id,omitempty"`
	ID              string          `json:"id"`
	SessionID       string          `json:"session_id"`
	Role            string          `json:"role"`
	ContentMarkdown string          `json:"content_markdown"`
	ToolName        string          `json:"tool_name,omitempty"`
	Status          string          `json:"status"`
	DurationMS      int64           `json:"duration_ms"`
	ProviderMode    string          `json:"provider_mode,omitempty"`
	Proposals       []AgentProposal `json:"proposals,omitempty"`
	ToolCalls       []AgentToolCall `json:"tool_calls,omitempty"`
	RunID           string          `json:"run_id,omitempty"`
	CreatedAt       time.Time       `json:"created_at"`
}

// AutomationRuleActionKind defines the action taken when an automation rule matches.
type AutomationRuleActionKind string

const (
	RuleActionRunSkill      AutomationRuleActionKind = "run_skill"
	RuleActionRunAgent      AutomationRuleActionKind = "run_agent"
	RuleActionAutoTranslate AutomationRuleActionKind = "auto_translate"
	RuleActionAddTags       AutomationRuleActionKind = "add_tags"
	RuleActionAddCanvasNode AutomationRuleActionKind = "add_canvas_node"
	RuleActionCreateTask    AutomationRuleActionKind = "create_task"
)

func (k AutomationRuleActionKind) Valid() bool {
	switch k {
	case RuleActionRunSkill, RuleActionRunAgent, RuleActionAutoTranslate, RuleActionAddTags, RuleActionAddCanvasNode, RuleActionCreateTask:
		return true
	default:
		return false
	}
}

// AutomationRule defines an event-driven workflow rule.
type AutomationRule struct {
	ID           string                   `json:"id"`
	Slug         string                   `json:"slug"`
	Name         string                   `json:"name"`
	Description  string                   `json:"description"`
	TriggerEvent string                   `json:"trigger_event"`
	FilterQuery  string                   `json:"filter_query"`
	ActionKind   AutomationRuleActionKind `json:"action_kind"`
	ActionConfig map[string]any           `json:"action_config"`
	SourceFile   string                   `json:"source_file,omitempty"`
	Enabled      bool                     `json:"enabled"`
	Builtin      bool                     `json:"builtin"`
	RunCount     int64                    `json:"run_count"`
	LastRunAt    string                   `json:"last_run_at,omitempty"`
	CreatedAt    time.Time                `json:"created_at"`
	UpdatedAt    time.Time                `json:"updated_at"`
}

// AutomationRun logs one execution of an AutomationRule.
type AutomationRun struct {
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

// ContentTranslation stores a localized version of an asset or project.
type ContentTranslation struct {
	EntityType   string    `json:"entity_type"`
	EntityID     string    `json:"entity_id"`
	Locale       string    `json:"locale"`
	Title        string    `json:"title"`
	Summary      string    `json:"summary"`
	Note         string    `json:"note"`
	MarkdownDoc  string    `json:"markdown_doc"`
	SourceHash   string    `json:"source_hash"`
	ProviderMode string    `json:"provider_mode"`
	UpdatedAt    time.Time `json:"updated_at"`
}

// GlossaryTerm pins a source term to a target translation for a locale.
type GlossaryTerm struct {
	ID           string    `json:"id"`
	SourceTerm   string    `json:"source_term"`
	TargetLocale string    `json:"target_locale"`
	TargetTerm   string    `json:"target_term"`
	Locked       bool      `json:"locked"`
	UpdatedAt    time.Time `json:"updated_at"`
}
