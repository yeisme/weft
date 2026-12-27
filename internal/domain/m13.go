package domain

import "time"

// --- M13 Spatial Canvas Domain Types ---

// CanvasNodeKind enumerates the 6 first-class spatial canvas node types.
type CanvasNodeKind string

const (
	CanvasNodeTask      CanvasNodeKind = "task"
	CanvasNodeAsset     CanvasNodeKind = "asset"
	CanvasNodeNote      CanvasNodeKind = "note"
	CanvasNodeTopic     CanvasNodeKind = "topic"
	CanvasNodeDigest    CanvasNodeKind = "digest"
	CanvasNodeFrame     CanvasNodeKind = "frame"
	CanvasNodePrototype CanvasNodeKind = "prototype"
)

func (k CanvasNodeKind) Valid() bool {
	switch k {
	case CanvasNodeTask, CanvasNodeAsset, CanvasNodeNote, CanvasNodeTopic, CanvasNodeDigest, CanvasNodeFrame, CanvasNodePrototype:
		return true
	default:
		return false
	}
}

// CanvasEdgeStyle enumerates connector stroke styles on a spatial canvas board.
type CanvasEdgeStyle string

const (
	CanvasEdgeSolid  CanvasEdgeStyle = "solid"
	CanvasEdgeDashed CanvasEdgeStyle = "dashed"
	CanvasEdgeFlow   CanvasEdgeStyle = "flow"
)

func (s CanvasEdgeStyle) Valid() bool {
	return s == CanvasEdgeSolid || s == CanvasEdgeDashed || s == CanvasEdgeFlow
}

// CanvasNode represents one positioned card or frame on a spatial canvas board.
type CanvasNode struct {
	ID        string         `json:"id"`
	BoardID   string         `json:"board_id"`
	Kind      CanvasNodeKind `json:"kind"`
	RefID     string         `json:"ref_id,omitempty"`
	Title     string         `json:"title"`
	BodyMD    string         `json:"body_md"`
	X         float64        `json:"x"`
	Y         float64        `json:"y"`
	W         float64        `json:"w"`
	H         float64        `json:"h"`
	Color     string         `json:"color,omitempty"`
	Collapsed bool           `json:"collapsed"`
	ZIndex    int            `json:"z_index"`
	Meta      map[string]any `json:"meta"`
	CreatedAt time.Time      `json:"created_at"`
	UpdatedAt time.Time      `json:"updated_at"`
}

// CanvasEdge links two canvas nodes on the same board.
type CanvasEdge struct {
	ID           string          `json:"id"`
	BoardID      string          `json:"board_id"`
	SourceNodeID string          `json:"source_node_id"`
	TargetNodeID string          `json:"target_node_id"`
	Label        string          `json:"label,omitempty"`
	Style        CanvasEdgeStyle `json:"style"`
	Color        string          `json:"color,omitempty"`
	CreatedAt    time.Time       `json:"created_at"`
}

// CanvasBoardSummary summarizes one spatial canvas board.
type CanvasBoardSummary struct {
	BoardID   string    `json:"board_id"`
	NodeCount int       `json:"node_count"`
	EdgeCount int       `json:"edge_count"`
	UpdatedAt time.Time `json:"updated_at"`
}

// --- M13 Autonomous Scheduled Research Domain Types ---

// ResearchTargetKind identifies whether a research watch monitors a Topic or an Asset.
type ResearchTargetKind string

const (
	ResearchTargetTopic ResearchTargetKind = "topic"
	ResearchTargetAsset ResearchTargetKind = "asset"
)

func (k ResearchTargetKind) Valid() bool {
	return k == ResearchTargetTopic || k == ResearchTargetAsset
}

// ResearchSchedule defines how frequently the background research scheduler runs a watch.
type ResearchSchedule string

const (
	ResearchScheduleManual ResearchSchedule = "manual"
	ResearchSchedule6H     ResearchSchedule = "6h"
	ResearchScheduleDaily  ResearchSchedule = "daily"
	ResearchScheduleWeekly ResearchSchedule = "weekly"
)

func (s ResearchSchedule) Valid() bool {
	switch s {
	case ResearchScheduleManual, ResearchSchedule6H, ResearchScheduleDaily, ResearchScheduleWeekly:
		return true
	default:
		return false
	}
}

// ResearchRunStatus tracks execution state of a ResearchWatch.
type ResearchRunStatus string

const (
	ResearchStatusIdle      ResearchRunStatus = "idle"
	ResearchStatusRunning   ResearchRunStatus = "running"
	ResearchStatusSucceeded ResearchRunStatus = "succeeded"
	ResearchStatusFailed    ResearchRunStatus = "failed"
)

func (s ResearchRunStatus) Valid() bool {
	switch s {
	case ResearchStatusIdle, ResearchStatusRunning, ResearchStatusSucceeded, ResearchStatusFailed:
		return true
	default:
		return false
	}
}

// ResearchWatch configures autonomous URL & topic monitoring with scheduled Agent digests.
type ResearchWatch struct {
	ID          string             `json:"id"`
	TargetKind  ResearchTargetKind `json:"target_kind"`
	TargetID    string             `json:"target_id"`
	Name        string             `json:"name"`
	URLs        []string           `json:"urls"`
	Keywords    []string           `json:"keywords"`
	Prompt      string             `json:"prompt"`
	Schedule    ResearchSchedule   `json:"schedule"`
	AgentID     string             `json:"agent_id"`
	Enabled     bool               `json:"enabled"`
	LastRunAt   string             `json:"last_run_at"`
	NextRunAt   string             `json:"next_run_at"`
	LastStatus  ResearchRunStatus  `json:"last_status"`
	LastError   string             `json:"last_error"`
	UnreadCount int                `json:"unread_count"`
	CreatedAt   time.Time          `json:"created_at"`
	UpdatedAt   time.Time          `json:"updated_at"`
}

// ResearchSource captures one fetched or attempted URL source inside a ResearchDigest.
type ResearchSource struct {
	URL     string `json:"url"`
	Title   string `json:"title"`
	Excerpt string `json:"excerpt"`
	Status  string `json:"status,omitempty"` // "ok" | "error" | "offline"
	Error   string `json:"error,omitempty"`
}

// ResearchDigestSample is the provider mode of a digest that comes with the samples. No page was read for it, so the first
// real run has nothing to compare with.
const ResearchDigestSample = "starter_seed"

// ResearchDigest stores the structured result of a ResearchWatch run.
type ResearchDigest struct {
	ID               string           `json:"id"`
	WatchID          string           `json:"watch_id"`
	TargetKind       string           `json:"target_kind"`
	TargetID         string           `json:"target_id"`
	Title            string           `json:"title"`
	SummaryMD        string           `json:"summary_md"`
	DiffHighlights   []string         `json:"diff_highlights"`
	Sources          []ResearchSource `json:"sources"`
	AttachedAssetIDs []string         `json:"attached_asset_ids"`
	ProviderMode     string           `json:"provider_mode"`
	DurationMS       int64            `json:"duration_ms"`
	ReadAt           string           `json:"read_at"`
	CreatedAt        time.Time        `json:"created_at"`
}

// --- M13 Remote ACP Node Domain Types (acp.remote.v1 / lares.node.v2) ---

type RemoteACPTransport string

const (
	RemoteTransportWSS      RemoteACPTransport = "wss"
	RemoteTransportHTTPSSSE RemoteACPTransport = "https_sse"
)

func (t RemoteACPTransport) Valid() bool {
	return t == RemoteTransportWSS || t == RemoteTransportHTTPSSSE
}

type RemoteACPNodeState string

const (
	RemoteNodeEnrolling RemoteACPNodeState = "enrolling"
	RemoteNodeOnline    RemoteACPNodeState = "online"
	RemoteNodeDegraded  RemoteACPNodeState = "degraded"
	RemoteNodeDraining  RemoteACPNodeState = "draining"
	RemoteNodeOffline   RemoteACPNodeState = "offline"
	RemoteNodeRevoked   RemoteACPNodeState = "revoked"
)

func (s RemoteACPNodeState) Valid() bool {
	switch s {
	case RemoteNodeEnrolling, RemoteNodeOnline, RemoteNodeDegraded, RemoteNodeDraining, RemoteNodeOffline, RemoteNodeRevoked:
		return true
	default:
		return false
	}
}

type RemoteACPSandboxTier string

const (
	RemoteSandboxTier1OS        RemoteACPSandboxTier = "tier1_os_sandbox"
	RemoteSandboxTier2Container RemoteACPSandboxTier = "tier2_hardened_container"
	RemoteSandboxTier3Kata      RemoteACPSandboxTier = "tier3_kata_microvm"
	RemoteSandboxTierNone       RemoteACPSandboxTier = "none"
)

func (t RemoteACPSandboxTier) Valid() bool {
	switch t {
	case RemoteSandboxTier1OS, RemoteSandboxTier2Container, RemoteSandboxTier3Kata, RemoteSandboxTierNone:
		return true
	default:
		return false
	}
}

type RemoteACPRiskTier string

const (
	RemoteRiskR0 RemoteACPRiskTier = "R0"
	RemoteRiskR1 RemoteACPRiskTier = "R1"
	RemoteRiskR2 RemoteACPRiskTier = "R2"
	RemoteRiskR3 RemoteACPRiskTier = "R3"
)

func (r RemoteACPRiskTier) ValidAllowed() bool {
	switch r {
	case RemoteRiskR0, RemoteRiskR1, RemoteRiskR2, RemoteRiskR3:
		return true
	default:
		return false
	}
}

// RemoteACPNode stores SQLite metadata for a paired remote ACP worker node.
// Plaintext bearer and enrollment tokens are NEVER stored here; they live exclusively
// in Weft's 0600 credential store.
type RemoteACPNode struct {
	ID              string               `json:"id"`
	NodeID          string               `json:"node_id"`
	Name            string               `json:"name"`
	EndpointURL     string               `json:"endpoint_url"`
	Transport       RemoteACPTransport   `json:"transport"`
	State           RemoteACPNodeState   `json:"state"`
	Engines         []string             `json:"engines"`
	SandboxTier     RemoteACPSandboxTier `json:"sandbox_tier"`
	AllowedRiskTier RemoteACPRiskTier    `json:"allowed_risk_tier"`
	TLSCAPath       string               `json:"tls_ca_path"`
	RedactionCount  int64                `json:"redaction_count"`
	LastHeartbeatAt string               `json:"last_heartbeat_at"`
	LastError       string               `json:"last_error"`
	CreatedAt       time.Time            `json:"created_at"`
	UpdatedAt       time.Time            `json:"updated_at"`
}
