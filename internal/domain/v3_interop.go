package domain

import (
	"strings"
	"time"
)

// Frozen schema identifiers for Yeisme Creative Ecosystem Interop v1.
const (
	SchemaDesignTokenV1       = "yeisme.design-token.v1"
	SchemaMCPAppV1            = "yeisme.mcp-app.v1"
	SchemaDesignLintV1        = "yeisme.design-lint.v1"
	SchemaHandoffV1           = "yeisme.handoff.v1"
	SchemaApprovalV1          = "yeisme.approval.v1"
	SchemaPluginInteropV1     = "yeisme.plugin-interop.v1"
	SchemaLoopbackDiscoveryV1 = "yeisme-loopback-discovery/v1"
)

// V3 ecosystem event types subscribed by the dynamic automation engine.
const (
	EventPlaybookDistilled EventType = "playbook.distilled"
	EventShareExported     EventType = "share.exported"
	EventDesignUpdated     EventType = "design.updated"
	EventTokensUpdated     EventType = "tokens.updated"
	EventPluginInstalled   EventType = "plugin.installed"
	EventHandoffExported   EventType = "handoff.exported"
	EventConnectorInbound  EventType = "connector.inbound"
)

// V3 automation action kinds supported by internal/engine.
const (
	RuleActionCallMCPTool AutomationRuleActionKind = "call_mcp_tool"
	RuleActionWebhookPost AutomationRuleActionKind = "webhook_post"
)

// ValidAutomationActionKind validates both legacy M10 and V3 automation action kinds.
func ValidAutomationActionKind(k AutomationRuleActionKind) bool {
	if k.Valid() {
		return true
	}
	switch k {
	case RuleActionCallMCPTool, RuleActionWebhookPost:
		return true
	default:
		return false
	}
}

// DesignTokenThemeAxes declares the theme axes carried by a yeisme.design-token.v1 snapshot.
type DesignTokenThemeAxes struct {
	Mode    string `json:"mode"`    // "light" | "dark"
	Density string `json:"density"` // "compact" | "comfortable" | "spacious"
}

// DesignTokenSnapshot is the canonical yeisme.design-token.v1 exchange payload (W3C DTCG + DESIGN.md).
type DesignTokenSnapshot struct {
	Schema         string               `json:"schema"`
	SourceApp      string               `json:"source_app"`
	DesignSystemID string               `json:"design_system_id,omitempty"`
	Slug           string               `json:"slug"`
	Name           string               `json:"name"`
	Version        string               `json:"version"`
	SHA256         string               `json:"sha256"`
	ThemeAxes      DesignTokenThemeAxes `json:"theme_axes"`
	DesignMD       string               `json:"design_md,omitempty"`
	Tokens         map[string]any       `json:"tokens"`
	UpdatedAt      time.Time            `json:"updated_at,omitempty"`
}

// DesignLintAutoFix describes a structured Approve-Before-Apply fix proposal.
type DesignLintAutoFix struct {
	Supported    bool           `json:"supported"`
	RiskLevel    string         `json:"risk_level,omitempty"` // "R1" | "R2"
	Summary      string         `json:"summary,omitempty"`
	PatchPreview map[string]any `json:"patch_preview,omitempty"`
}

// DesignLintIssue records a single deterministic or advisory finding under yeisme.design-lint.v1.
type DesignLintIssue struct {
	IssueID  string             `json:"issue_id"`
	RuleID   string             `json:"rule_id"`
	Severity string             `json:"severity"` // "error" | "warn" | "info"
	Category string             `json:"category"` // "a11y" | "typography" | "layout" | "safezone" | "brand" | "antislop" | "states"
	Channel  string             `json:"channel"`  // "deterministic" | "advisory"
	Locator  string             `json:"locator"`
	Platform string             `json:"platform,omitempty"`
	Message  string             `json:"message"`
	Evidence map[string]any     `json:"evidence,omitempty"`
	AutoFix  *DesignLintAutoFix `json:"autofix,omitempty"`
}

// DesignLintReport is the canonical yeisme.design-lint.v1 report.
// Deterministic findings are the sole pass/fail gate; advisory findings never mutate Passed or CompositeScore.
type DesignLintReport struct {
	Schema         string            `json:"schema"`
	Domain         string            `json:"domain"`
	TargetID       string            `json:"target_id"`
	Revision       string            `json:"revision"`
	Deterministic  bool              `json:"deterministic"`
	CompositeScore float64           `json:"composite_score"`
	Passed         bool              `json:"passed"`
	Issues         []DesignLintIssue `json:"issues"`
}

// ApprovalEnvelope is the unified fail-closed yeisme.approval.v1 confirmation contract.
type ApprovalEnvelope struct {
	Schema         string `json:"schema"`
	ApprovalID     string `json:"approval_id"`
	TargetApp      string `json:"target_app"`
	Action         string `json:"action"`
	RiskLevel      string `json:"risk_level"`   // "R1" | "R2" | "R3" | "R4"
	ConfirmMode    string `json:"confirm_mode"` // "in_app_deeplink" | "board_digest" | "host_confirmed"
	PayloadDigest  string `json:"payload_digest"`
	BaseRevision   string `json:"base_revision,omitempty"`
	IdempotencyKey string `json:"idempotency_key"`
	ExpiresAt      string `json:"expires_at"`
	Summary        string `json:"summary"`
}

// PluginInteropManifest is the shared yeisme.plugin-interop.v1 metadata subset
// interoperable between Weft's weft-plugin.json and MuWeave's muweave.plugin.json.
type PluginInteropManifest struct {
	InteropSchema string   `json:"interop_schema"`
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	Version       string   `json:"version"`
	License       string   `json:"license,omitempty"`
	Description   string   `json:"description,omitempty"`
	Capabilities  []string `json:"capabilities"`
	Permissions   []string `json:"permissions,omitempty"`
	Runtime       string   `json:"runtime"` // "builtin" | "stdio-jsonrpc" | "wazero-wasm" | "out-of-process-worker"
	Entrypoint    string   `json:"entrypoint,omitempty"`
	Args          []string `json:"args,omitempty"`
	EnvAllowlist  []string `json:"env_allowlist,omitempty"`
	MCPTools      []string `json:"mcp_tools,omitempty"`
	MCPApps       []string `json:"mcp_apps,omitempty"`
	HandoffKinds  []string `json:"handoff_kinds,omitempty"`
	Schemas       []string `json:"schemas,omitempty"`
}

// LoopbackDiscovery is the redacted yeisme-loopback-discovery/v1 local discovery descriptor.
// It MUST NEVER include token_path, raw tokens, or host filesystem paths.
type LoopbackDiscovery struct {
	Schema       string   `json:"schema"`
	App          string   `json:"app"`
	Version      string   `json:"version"`
	BaseURL      string   `json:"base_url"`
	MCPEndpoint  string   `json:"mcp_endpoint,omitempty"`
	HealthURL    string   `json:"health_url,omitempty"`
	Capabilities []string `json:"capabilities,omitempty"`
	AuthRequired bool     `json:"auth_required"`
	PID          int      `json:"pid,omitempty"`
	StartedAt    string   `json:"started_at,omitempty"`
}

// HostCheckResult reports a redacted logical connectivity check for an external MCP connector.
// It MUST NEVER expose bearer tokens, token_path, or host filesystem paths.
type HostCheckResult struct {
	ServerID  string `json:"server_id"`
	Name      string `json:"name,omitempty"`
	Transport string `json:"transport,omitempty"`
	Status    string `json:"status"` // "online" | "offline" | "error" | "disabled"
	ToolCount int    `json:"tool_count"`
	LatencyMS int64  `json:"latency_ms"`
	CheckedAt string `json:"checked_at"`
	Message   string `json:"message,omitempty"`
}

// ValidPluginCapability checks whether cap is in the yeisme.plugin-interop.v1 capability enum.
func ValidPluginCapability(cap string) bool {
	switch strings.ToLower(strings.TrimSpace(cap)) {
	case "importer", "enricher", "linter", "exporter", "view":
		return true
	default:
		return false
	}
}

// ValidPluginRuntime checks whether rt is in the yeisme.plugin-interop.v1 runtime enum.
func ValidPluginRuntime(rt string) bool {
	switch strings.ToLower(strings.TrimSpace(rt)) {
	case "builtin", "stdio-jsonrpc", "wazero-wasm", "out-of-process-worker":
		return true
	default:
		return false
	}
}
