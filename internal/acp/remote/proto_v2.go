// Package remote implements Weft's self-contained pure-Go Remote ACP
// (`acp.remote.v1` / `lares.node.v2`) protocol constants, locked 6-engine
// registry with SHA-256 attestation, deterministic R0-R4 risk classifier,
// 14-rule RE2 pre-transmission secret scrubber, transport client, and Hub manager.
package remote

import (
	"encoding/json"
	"fmt"
)

const (
	// ProtocolV2 is the canonical wire envelope version for remote ACP tunnels.
	ProtocolV2 = "acp.remote.v1"
	// NodeProtocolV2 identifies the upgraded lares-node daemon protocol.
	NodeProtocolV2 = "lares.node.v2"
	// MaxFrameV2 is the hard 1 MiB limit for control-plane frames.
	MaxFrameV2 = 1 << 20
)

// WebSocket application close codes for outbound reverse tunnels.
const (
	WSCloseRevoked    = 4003
	WSCloseSuperseded = 4009
)

// Canonical v2 error codes aligned with acp.remote.v1 / lares.node.v2.
const (
	CodeAGYReverseProxyProhibited = "agy_reverse_proxy_prohibited"
	CodeAGYCustomAgent4xWarning   = "agy_custom_agent_4x_quota_multiplier"
	CodePolicyR4Forbidden         = "policy_r4_forbidden"
	CodeSelfApprovalForbidden     = "self_approval_forbidden"
	CodeNodeRevoked               = "node_revoked"
	CodePayloadTooLarge           = "payload_too_large"
	CodeControlEpochConflict      = "control_epoch_conflict"
	CodeSuperseded                = "superseded"
	CodeRevoked                   = "revoked"
	CodeEngineNotAttested         = "engine_not_attested"
	CodeInvalidEventCursor        = "invalid_event_cursor"
	CodeAuthorityUnavailable      = "authority_unavailable"
	CodeEnrollmentTokenInvalid    = "enrollment_token_invalid"
	CodePathOutsideAllowlist      = "path_outside_allowlist"
	CodeSymlinkEscape             = "symlink_escape"
	CodeNonMonotonicSeq           = "non_monotonic_seq"
	CodeInvalidArgument           = "invalid_argument"
)

// WireError is a structured JSON-RPC 2.0 / acp.remote.v1 protocol error.
type WireError struct {
	Code    string         `json:"code"`
	Message string         `json:"message"`
	Details map[string]any `json:"details,omitempty"`
}

func (e *WireError) Error() string {
	if e == nil {
		return ""
	}
	if e.Message == "" {
		return e.Code
	}
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

func NewWireError(code, msg string) *WireError {
	return &WireError{Code: code, Message: msg}
}

// EngineID is one of the locked 6 canonical ACP engines.
type EngineID string

const (
	EngineClaudeACP   EngineID = "claude-acp"
	EngineCodexACP    EngineID = "codex-acp"
	EngineAGYACP      EngineID = "agy-acp"
	EnginePiACP       EngineID = "pi-acp"
	EngineOpenCodeACP EngineID = "opencode-acp"
	EngineMCPNative   EngineID = "mcp-native"
)

var AllEngineIDs = []EngineID{
	EngineClaudeACP,
	EngineCodexACP,
	EngineAGYACP,
	EnginePiACP,
	EngineOpenCodeACP,
	EngineMCPNative,
}

func IsValidEngineID(id EngineID) bool {
	switch id {
	case EngineClaudeACP, EngineCodexACP, EngineAGYACP, EnginePiACP, EngineOpenCodeACP, EngineMCPNative:
		return true
	default:
		return false
	}
}

// SandboxTier is the locked 4-value sandbox tier enum.
type SandboxTier string

const (
	SandboxTier1OS        SandboxTier = "tier1_os_sandbox"
	SandboxTier2Container SandboxTier = "tier2_hardened_container"
	SandboxTier3Kata      SandboxTier = "tier3_kata_microvm"
	SandboxTierNone       SandboxTier = "none"
)

func IsValidSandboxTier(t SandboxTier) bool {
	switch t {
	case SandboxTier1OS, SandboxTier2Container, SandboxTier3Kata, SandboxTierNone:
		return true
	default:
		return false
	}
}

// NodeState enumerates remote ACP worker lifecycle states.
type NodeState string

const (
	NodeStateEnrolling NodeState = "enrolling"
	NodeStateOnline    NodeState = "online"
	NodeStateDegraded  NodeState = "degraded"
	NodeStateDraining  NodeState = "draining"
	NodeStateOffline   NodeState = "offline"
	NodeStateRevoked   NodeState = "revoked"
)

type WaitMode string

const (
	WaitModeLiveSync        WaitMode = "live_sync"
	WaitModeCheckpointAsync WaitMode = "checkpoint_async"
)

type RiskTier string

const (
	RiskR0 RiskTier = "R0"
	RiskR1 RiskTier = "R1"
	RiskR2 RiskTier = "R2"
	RiskR3 RiskTier = "R3"
	RiskR4 RiskTier = "R4"
)

// EventType enumerates the locked 17 canonical acp.remote.v1 event types.
type EventType string

const (
	EventRunStateChanged       EventType = "run.state_changed"
	EventTurnStarted           EventType = "turn.started"
	EventTurnCompleted         EventType = "turn.completed"
	EventTextDelta             EventType = "text.delta"
	EventTurnSummaryDelta      EventType = "turn.summary_delta"
	EventToolCallProposed      EventType = "tool.call.proposed"
	EventToolCallUpdated       EventType = "tool.call.updated"
	EventToolCallCompleted     EventType = "tool.call.completed"
	EventToolApprovalRequested EventType = "tool.approval.requested"
	EventToolApprovalResolved  EventType = "tool.approval.resolved"
	EventDiffSnapshot          EventType = "diff.snapshot"
	EventUsageReported         EventType = "usage.reported"
	EventBudgetTick            EventType = "budget.tick"
	EventAttentionChanged      EventType = "attention.changed"
	EventControlModeChanged    EventType = "control.mode_changed"
	EventArtifactPublished     EventType = "artifact.published"
	EventRunTerminal           EventType = "run.terminal"
)

var AllEventTypes = []EventType{
	EventRunStateChanged,
	EventTurnStarted,
	EventTurnCompleted,
	EventTextDelta,
	EventTurnSummaryDelta,
	EventToolCallProposed,
	EventToolCallUpdated,
	EventToolCallCompleted,
	EventToolApprovalRequested,
	EventToolApprovalResolved,
	EventDiffSnapshot,
	EventUsageReported,
	EventBudgetTick,
	EventAttentionChanged,
	EventControlModeChanged,
	EventArtifactPublished,
	EventRunTerminal,
}

func IsValidEventType(et EventType) bool {
	for _, candidate := range AllEventTypes {
		if et == candidate {
			return true
		}
	}
	return false
}

// FrameMeta carries tracing, connection fencing, and idempotency metadata on every v2 frame.
type FrameMeta struct {
	FrameID        string `json:"frame_id"`
	TsMs           int64  `json:"ts_ms"`
	NodeID         string `json:"node_id"`
	ConnEpoch      uint64 `json:"conn_epoch"`
	TraceID        string `json:"trace_id,omitempty"`
	IdempotencyKey string `json:"idempotency_key,omitempty"`
}

// EnvelopeV2 is the canonical JSON-RPC 2.0 wire envelope exchanged over acp.remote.v1.
type EnvelopeV2 struct {
	JSONRPC string          `json:"jsonrpc"`
	V       string          `json:"v"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Meta    FrameMeta       `json:"meta"`
	Params  json.RawMessage `json:"params,omitempty"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *WireError      `json:"error,omitempty"`
}

// SessionEventParams is the canonical payload for `session.event` notifications.
type SessionEventParams struct {
	SessionID    string          `json:"session_id"`
	RunID        string          `json:"run_id,omitempty"`
	AttemptID    string          `json:"attempt_id,omitempty"`
	ControlEpoch uint64          `json:"control_epoch"`
	Seq          uint64          `json:"seq"`
	EventType    EventType       `json:"event_type"`
	Payload      json.RawMessage `json:"payload"`
}

// ApprovalOption represents one choice in a tool.approval.requested payload.
type ApprovalOption struct {
	OptionID string `json:"option_id"`
	Kind     string `json:"kind"` // "allow_once" | "allow_always" | "reject_once" | "reject_always"
	Label    string `json:"label"`
}

// ValidateFrameSize rejects control-plane payloads exceeding MaxFrameV2 (1 MiB).
func ValidateFrameSize(raw []byte) error {
	if len(raw) > MaxFrameV2 {
		return NewWireError(CodePayloadTooLarge, fmt.Sprintf("frame exceeds max size %d bytes", MaxFrameV2))
	}
	return nil
}
