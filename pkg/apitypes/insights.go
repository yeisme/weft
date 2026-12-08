package apitypes

import "time"

// TelemetryEventDTO records one sanitized MCP/Skill/CLI/Capture/Pack event.
type TelemetryEventDTO struct {
	ID         string    `json:"id"`
	Kind       string    `json:"kind"`
	Name       string    `json:"name"`
	Status     string    `json:"status"`
	DurationMS int64     `json:"duration_ms"`
	CreatedAt  time.Time `json:"created_at"`
}

type InsightsIndexStatsDTO struct {
	IndexedAssets int     `json:"indexed_assets"`
	LastQueryMS   float64 `json:"last_query_ms"`
	CacheHit      bool    `json:"cache_hit"`
}

type MediaKindCountDTO struct {
	Kind  string `json:"kind"`
	Count int    `json:"count"`
}

type SourceTypeCountDTO struct {
	Source string `json:"source"`
	Count  int    `json:"count"`
}

type TagCountDTO struct {
	Tag   string `json:"tag"`
	Count int    `json:"count"`
}

type DailyVelocityDTO struct {
	Date  string `json:"date"`
	Count int    `json:"count"`
}

type TagCooccurrenceDTO struct {
	TagA  string `json:"tag_a"`
	TagB  string `json:"tag_b"`
	Count int    `json:"count"`
}

type InsightsDistributionDTO struct {
	TotalAssets     int                  `json:"total_assets"`
	TotalBytes      int64                `json:"total_bytes"`
	TaggedPct       int                  `json:"tagged_pct"`
	UntaggedCount   int                  `json:"untagged_count"`
	ByMediaKind     []MediaKindCountDTO  `json:"by_media_kind"`
	BySourceType    []SourceTypeCountDTO `json:"by_source_type"`
	TopTags         []TagCountDTO        `json:"top_tags"`
	TopColors       []string             `json:"top_colors"`
	DailyVelocity   []DailyVelocityDTO   `json:"daily_velocity"`
	TagCooccurrence []TagCooccurrenceDTO `json:"tag_cooccurrence,omitempty"`
}

type FunnelStageDTO struct {
	Stage string `json:"stage"`
	Count int    `json:"count"`
	Pct   int    `json:"pct"`
}

type NextActionDTO struct {
	ID     string         `json:"id"`
	Kind   string         `json:"kind"`
	Title  string         `json:"title"`
	Detail string         `json:"detail,omitempty"`
	Code   string         `json:"code,omitempty"`
	Params map[string]any `json:"params,omitempty"`
	Count  int            `json:"count"`
	Query  string         `json:"query"`
}

type InsightsFunnelDTO struct {
	Stages            []FunnelStageDTO `json:"stages"`
	ActiveProjects    int              `json:"active_projects"`
	RealizedProjects  int              `json:"realized_projects"`
	MonetizedPacks    int              `json:"monetized_packs"`
	TotalExports      int64            `json:"total_exports"`
	TotalRevenueCents int64            `json:"total_revenue_cents"`
	Currency          string           `json:"currency"`
	NextActions       []NextActionDTO  `json:"next_actions"`
}

type TopToolTelemetryDTO struct {
	Name       string `json:"name"`
	Calls      int    `json:"calls"`
	AvgMS      int64  `json:"avg_ms"`
	ErrorCount int    `json:"error_count"`
}

type SkillTelemetryDTO struct {
	SkillID string `json:"skill_id"`
	Runs    int    `json:"runs"`
	Applied int    `json:"applied"`
}

type InsightsTelemetryDTO struct {
	TotalMCPCalls    int                   `json:"total_mcp_calls"`
	TotalSkillRuns   int                   `json:"total_skill_runs"`
	TotalCLICmds     int                   `json:"total_cli_cmds"`
	ProposalsApplied int                   `json:"proposals_applied"`
	AdoptionPct      int                   `json:"adoption_pct"`
	AvgLatencyMS     int64                 `json:"avg_latency_ms"`
	TopTools         []TopToolTelemetryDTO `json:"top_tools"`
	BySkill          []SkillTelemetryDTO   `json:"by_skill"`
	RecentEvents     []TelemetryEventDTO   `json:"recent_events"`
}

// StudioPulseDTO aggregates live M13/M14 workspace telemetry across tasks, spatial canvas,
// autonomous research, remote ACP nodes, and the dynamic automation engine.
type StudioPulseDTO struct {
	TasksTotal            int   `json:"tasks_total"`
	TasksDone             int   `json:"tasks_done"`
	TasksInProgress       int   `json:"tasks_in_progress"`
	CanvasBoards          int   `json:"canvas_boards"`
	CanvasNodes           int   `json:"canvas_nodes"`
	CanvasEdges           int   `json:"canvas_edges"`
	ResearchWatchesActive int   `json:"research_watches_active"`
	ResearchDigestsTotal  int   `json:"research_digests_total"`
	ResearchUnread        int   `json:"research_unread"`
	RemoteACPNodes        int   `json:"remote_acp_nodes"`
	RemoteACPOnline       int   `json:"remote_acp_online"`
	RemoteACPRedactions   int64 `json:"remote_acp_redactions"`
	AutomationRuns7D      int   `json:"automation_runs_7d"`
}

// CreatorInsightsResponse is the O(1) cached 3-in-1 response for GET /api/v1/insights.
type CreatorInsightsResponse struct {
	GeneratedAt     time.Time               `json:"generated_at"`
	IndexStats      InsightsIndexStatsDTO   `json:"index_stats"`
	Distribution    InsightsDistributionDTO `json:"distribution"`
	Funnel          InsightsFunnelDTO       `json:"funnel"`
	Telemetry       InsightsTelemetryDTO    `json:"telemetry"`
	TagCooccurrence []TagCooccurrenceDTO    `json:"tag_cooccurrence,omitempty"`
	StudioPulse     *StudioPulseDTO         `json:"studio_pulse,omitempty"`
}
