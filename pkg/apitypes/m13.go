package apitypes

import "time"

// --- M13 Unified Cross-Entity Search DTOs ---

type SearchCountsDTO struct {
	Assets     int `json:"assets"`
	Tasks      int `json:"tasks"`
	Topics     int `json:"topics"`
	Projects   int `json:"projects"`
	Prototypes int `json:"prototypes"`
	Digests    int `json:"digests"`
	Tags       int `json:"tags"`
}

type SearchHitDTO struct {
	EntityKind   string         `json:"entity_kind"` // asset|task|topic|project|prototype|digest|tag
	ID           string         `json:"id"`
	Title        string         `json:"title"`
	Snippet      string         `json:"snippet"`
	MatchedTerms []string       `json:"matched_terms"`
	Meta         map[string]any `json:"meta"`
	Route        string         `json:"route"`
}

type UnifiedSearchResponse struct {
	Query  string          `json:"query"`
	Scope  string          `json:"scope"`
	Total  int             `json:"total"`
	Counts SearchCountsDTO `json:"counts"`
	Hits   []SearchHitDTO  `json:"hits"`
}

// --- M13 Spatial Canvas DTOs ---

type CanvasBoardSummaryDTO struct {
	BoardID   string    `json:"board_id"`
	NodeCount int       `json:"node_count"`
	EdgeCount int       `json:"edge_count"`
	UpdatedAt time.Time `json:"updated_at"`
}

type ListCanvasBoardsResponse struct {
	Boards []CanvasBoardSummaryDTO `json:"boards"`
}

type CanvasNodeDTO struct {
	ID        string         `json:"id"`
	BoardID   string         `json:"board_id"`
	Kind      string         `json:"kind"` // task|asset|note|topic|digest|frame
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

type CanvasEdgeDTO struct {
	ID           string    `json:"id"`
	BoardID      string    `json:"board_id"`
	SourceNodeID string    `json:"source_node_id"`
	TargetNodeID string    `json:"target_node_id"`
	Label        string    `json:"label,omitempty"`
	Style        string    `json:"style"` // solid|dashed
	Color        string    `json:"color,omitempty"`
	CreatedAt    time.Time `json:"created_at"`
}

type CanvasBoardResponse struct {
	BoardID string          `json:"board_id"`
	Nodes   []CanvasNodeDTO `json:"nodes"`
	Edges   []CanvasEdgeDTO `json:"edges"`
}

type CreateCanvasNodeRequest struct {
	BoardID   string         `json:"board_id,omitempty"`
	Kind      string         `json:"kind"`
	RefID     string         `json:"ref_id,omitempty"`
	Title     string         `json:"title,omitempty"`
	BodyMD    string         `json:"body_md,omitempty"`
	X         float64        `json:"x"`
	Y         float64        `json:"y"`
	W         float64        `json:"w,omitempty"`
	H         float64        `json:"h,omitempty"`
	Color     string         `json:"color,omitempty"`
	Collapsed bool           `json:"collapsed,omitempty"`
	ZIndex    int            `json:"z_index,omitempty"`
	Meta      map[string]any `json:"meta,omitempty"`
}

type PatchCanvasNodeRequest struct {
	Kind      *string        `json:"kind,omitempty"`
	RefID     *string        `json:"ref_id,omitempty"`
	Title     *string        `json:"title,omitempty"`
	BodyMD    *string        `json:"body_md,omitempty"`
	X         *float64       `json:"x,omitempty"`
	Y         *float64       `json:"y,omitempty"`
	W         *float64       `json:"w,omitempty"`
	H         *float64       `json:"h,omitempty"`
	Color     *string        `json:"color,omitempty"`
	Collapsed *bool          `json:"collapsed,omitempty"`
	ZIndex    *int           `json:"z_index,omitempty"`
	Meta      map[string]any `json:"meta,omitempty"`
}

type BatchCanvasLayoutItem struct {
	ID        string   `json:"id"`
	X         *float64 `json:"x,omitempty"`
	Y         *float64 `json:"y,omitempty"`
	W         *float64 `json:"w,omitempty"`
	H         *float64 `json:"h,omitempty"`
	ZIndex    *int     `json:"z_index,omitempty"`
	Collapsed *bool    `json:"collapsed,omitempty"`
}

type BatchCanvasLayoutRequest struct {
	BoardID string                  `json:"board_id,omitempty"`
	Items   []BatchCanvasLayoutItem `json:"items,omitempty"`
	Nodes   []BatchCanvasLayoutItem `json:"nodes,omitempty"`
	Updates []BatchCanvasLayoutItem `json:"updates,omitempty"`
}

type BatchCanvasLayoutResponse struct {
	Updated int             `json:"updated"`
	Nodes   []CanvasNodeDTO `json:"nodes"`
}

type CreateCanvasEdgeRequest struct {
	BoardID      string `json:"board_id,omitempty"`
	SourceNodeID string `json:"source_node_id"`
	TargetNodeID string `json:"target_node_id"`
	Label        string `json:"label,omitempty"`
	Style        string `json:"style,omitempty"`
	Color        string `json:"color,omitempty"`
}

// --- M13 Autonomous Scheduled Research DTOs ---

type ResearchWatchDTO struct {
	ID          string    `json:"id"`
	TargetKind  string    `json:"target_kind"`
	TargetID    string    `json:"target_id"`
	Name        string    `json:"name"`
	URLs        []string  `json:"urls"`
	Keywords    []string  `json:"keywords"`
	Prompt      string    `json:"prompt"`
	Schedule    string    `json:"schedule"`
	AgentID     string    `json:"agent_id,omitempty"`
	Enabled     bool      `json:"enabled"`
	LastRunAt   string    `json:"last_run_at,omitempty"`
	NextRunAt   string    `json:"next_run_at,omitempty"`
	LastStatus  string    `json:"last_status"`
	LastError   string    `json:"last_error,omitempty"`
	UnreadCount int       `json:"unread_count"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type ListResearchWatchesResponse struct {
	Watches []ResearchWatchDTO `json:"watches"`
	Items   []ResearchWatchDTO `json:"items"`
}

type CreateResearchWatchRequest struct {
	TargetKind string   `json:"target_kind"`
	TargetID   string   `json:"target_id"`
	Name       string   `json:"name"`
	URLs       []string `json:"urls,omitempty"`
	Keywords   []string `json:"keywords,omitempty"`
	Prompt     string   `json:"prompt,omitempty"`
	Schedule   string   `json:"schedule,omitempty"`
	AgentID    string   `json:"agent_id,omitempty"`
	Enabled    *bool    `json:"enabled,omitempty"`
}

type PatchResearchWatchRequest struct {
	Name     *string   `json:"name,omitempty"`
	URLs     *[]string `json:"urls,omitempty"`
	Keywords *[]string `json:"keywords,omitempty"`
	Prompt   *string   `json:"prompt,omitempty"`
	Schedule *string   `json:"schedule,omitempty"`
	AgentID  *string   `json:"agent_id,omitempty"`
	Enabled  *bool     `json:"enabled,omitempty"`
}

type RunResearchWatchRequest struct {
	Force  bool   `json:"force,omitempty"`
	Locale string `json:"locale,omitempty"`
}

type ResearchSourceDTO struct {
	URL     string `json:"url"`
	Title   string `json:"title"`
	Excerpt string `json:"excerpt"`
	Status  string `json:"status,omitempty"`
	Error   string `json:"error,omitempty"`
}

type ResearchDigestDTO struct {
	ID               string              `json:"id"`
	WatchID          string              `json:"watch_id"`
	TargetKind       string              `json:"target_kind"`
	TargetID         string              `json:"target_id"`
	Title            string              `json:"title"`
	SummaryMD        string              `json:"summary_md"`
	DiffHighlights   []string            `json:"diff_highlights"`
	Sources          []ResearchSourceDTO `json:"sources"`
	AttachedAssetIDs []string            `json:"attached_asset_ids"`
	ProviderMode     string              `json:"provider_mode"`
	DurationMS       int64               `json:"duration_ms"`
	ReadAt           string              `json:"read_at,omitempty"`
	CreatedAt        time.Time           `json:"created_at"`
}

type ListResearchDigestsResponse struct {
	Digests     []ResearchDigestDTO `json:"digests"`
	Items       []ResearchDigestDTO `json:"items"`
	UnreadTotal int                 `json:"unread_total"`
}

type RunResearchWatchResponse struct {
	Watch          ResearchWatchDTO  `json:"watch"`
	Digest         ResearchDigestDTO `json:"digest"`
	AttachedAssets []AssetDTO        `json:"attached_assets"`
}

type MarkResearchDigestReadResponse struct {
	Digest ResearchDigestDTO `json:"digest"`
	Watch  *ResearchWatchDTO `json:"watch,omitempty"`
}

// --- M13 Remote ACP (`acp.remote.v1`) DTOs ---

type RemoteACPEngineDTO struct {
	EngineID           string   `json:"engine_id"`
	Family             string   `json:"family"`
	Label              string   `json:"label"`
	Installed          bool     `json:"installed"`
	ResolvedPath       string   `json:"resolved_path,omitempty"`
	BinarySHA256       string   `json:"binary_sha256,omitempty"`
	DefaultArgs        []string `json:"default_args"`
	LocalOnlyNonRoute  bool     `json:"local_only_non_route"`
	DefaultSandboxTier string   `json:"default_sandbox_tier"`
	SubprocessRequired bool     `json:"subprocess_required"`
	ComplianceNotes    []string `json:"compliance_notes,omitempty"`
}

type ListRemoteACPEnginesResponse struct {
	Protocol     string               `json:"protocol"`
	NodeProtocol string               `json:"node_protocol"`
	Engines      []RemoteACPEngineDTO `json:"engines"`
}

type RemoteACPNodeDTO struct {
	ID              string    `json:"id"`
	NodeID          string    `json:"node_id"`
	Name            string    `json:"name"`
	EndpointURL     string    `json:"endpoint_url,omitempty"`
	Transport       string    `json:"transport"`
	State           string    `json:"state"`
	Engines         []string  `json:"engines"`
	SandboxTier     string    `json:"sandbox_tier"`
	AllowedRiskTier string    `json:"allowed_risk_tier"`
	TLSCAPath       string    `json:"tls_ca_path,omitempty"`
	RedactionCount  int64     `json:"redaction_count"`
	HasToken        bool      `json:"has_token"`
	LastHeartbeatAt string    `json:"last_heartbeat_at,omitempty"`
	LastError       string    `json:"last_error,omitempty"`
	CreatedAt       time.Time `json:"created_at"`
	UpdatedAt       time.Time `json:"updated_at"`
}

type ListRemoteACPNodesResponse struct {
	Protocol string             `json:"protocol"`
	Nodes    []RemoteACPNodeDTO `json:"nodes"`
	Items    []RemoteACPNodeDTO `json:"items"`
}

type CreateRemoteACPNodeRequest struct {
	NodeID          string   `json:"node_id,omitempty"`
	Name            string   `json:"name"`
	EndpointURL     string   `json:"endpoint_url"`
	Transport       string   `json:"transport,omitempty"`
	Engines         []string `json:"engines,omitempty"`
	SandboxTier     string   `json:"sandbox_tier,omitempty"`
	AllowedRiskTier string   `json:"allowed_risk_tier,omitempty"`
	TLSCAPath       string   `json:"tls_ca_path,omitempty"`
	Token           string   `json:"token,omitempty"`
}

type EnrollRemoteACPNodeRequest struct {
	NodeID          string   `json:"node_id,omitempty"`
	Name            string   `json:"name"`
	HubURL          string   `json:"hub_url,omitempty"`
	EndpointURL     string   `json:"endpoint_url,omitempty"`
	Transport       string   `json:"transport,omitempty"`
	Engines         []string `json:"engines,omitempty"`
	SandboxTier     string   `json:"sandbox_tier,omitempty"`
	AllowedRiskTier string   `json:"allowed_risk_tier,omitempty"`
}

type EnrollRemoteACPNodeResponse struct {
	Node            RemoteACPNodeDTO `json:"node"`
	EnrollmentToken string           `json:"enrollment_token"`
	ExpiresAt       string           `json:"expires_at"`
	Protocol        string           `json:"protocol"`
	ConnectCommand  string           `json:"connect_command"`
}

type RemoteACPNodeHealthResponse struct {
	Node      RemoteACPNodeDTO `json:"node"`
	OK        bool             `json:"ok"`
	State     string           `json:"state"`
	LatencyMS int64            `json:"latency_ms"`
	Message   string           `json:"message"`
	CheckedAt string           `json:"checked_at"`
}

type RemoteACPNodeRevokeResponse struct {
	Node      RemoteACPNodeDTO `json:"node"`
	Revoked   bool             `json:"revoked"`
	CloseCode int              `json:"close_code"`
	ErrorCode string           `json:"error_code"`
}

type ClassifyRiskRequest struct {
	EngineID          string   `json:"engine_id,omitempty"`
	Remote            bool     `json:"remote,omitempty"`
	ToolName          string   `json:"tool_name"`
	TargetPaths       []string `json:"target_paths,omitempty"`
	Command           string   `json:"command,omitempty"`
	SelfApproval      bool     `json:"self_approval,omitempty"`
	DisablesAudit     bool     `json:"disables_audit,omitempty"`
	ReverseProxyAGY   bool     `json:"reverse_proxy_agy,omitempty"`
	ProfileAllowsR1   bool     `json:"profile_allows_r1,omitempty"`
	WaitModePreferred string   `json:"wait_mode_preferred,omitempty"`
}

type ClassifyRiskResponse struct {
	RiskTier           string `json:"risk_tier"`
	HardBlocked        bool   `json:"hard_blocked"`
	AutoAllow          bool   `json:"auto_allow"`
	RequiresApproval   bool   `json:"requires_approval"`
	StripAllowAlways   bool   `json:"strip_allow_always"`
	AllowAlwaysAllowed bool   `json:"allow_always_permitted"`
	WaitMode           string `json:"wait_mode"`
	ReasonCode         string `json:"reason_code"`
}

type ScrubPreviewRequest struct {
	Text  string `json:"text"`
	Path  string `json:"path,omitempty"`
	Patch string `json:"patch,omitempty"`
}

type RedactionRuleHitDTO struct {
	RuleKind string `json:"rule_kind"`
	Action   string `json:"action"`
	Count    int    `json:"count"`
}

type RedactionSummaryDTO struct {
	TotalRedactions int                   `json:"total_redactions"`
	RulesHit        []RedactionRuleHitDTO `json:"rules_hit"`
}

type ScrubPreviewResponse struct {
	ScrubbedText  string              `json:"scrubbed_text"`
	SafePath      string              `json:"safe_path,omitempty"`
	SafePatch     string              `json:"safe_patch,omitempty"`
	Summary       RedactionSummaryDTO `json:"summary"`
	TotalHitCount int                 `json:"total_redactions"`
}
