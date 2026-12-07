package apitypes

type RadarDimension struct {
	Axis    string `json:"axis"`
	LabelZH string `json:"label_zh"`
	LabelEN string `json:"label_en"`
	Score   int    `json:"score"`
}

type MediaKindCount struct {
	Kind  string `json:"kind"`
	Count int    `json:"count"`
}

type DemoCoverage struct {
	TotalDemos        int              `json:"total_demos"`
	TemplatesWithDemo int              `json:"templates_with_demo"`
	CoveragePct       int              `json:"coverage_pct"`
	ByMediaKind       []MediaKindCount `json:"by_media_kind"`
}

type TranslationHealth struct {
	Package   string `json:"package"`
	Fresh     int    `json:"fresh"`
	Stale     int    `json:"stale"`
	MissingZH int    `json:"missing_zh"`
}

type CategoryTree struct {
	Category  string `json:"category"`
	Count     int    `json:"count"`
	DemoCount int    `json:"demo_count"`
}

type ExportTargetCount struct {
	Target string `json:"target"`
	Count  int    `json:"count"`
}

type MCPToolActivity struct {
	Name       string `json:"name"`
	Calls      int    `json:"calls"`
	AvgMS      int    `json:"avg_ms"`
	ErrorCount int    `json:"error_count"`
}

type AgentActivity struct {
	AgentID string `json:"agent_id"`
	Runs    int    `json:"runs"`
	Applied int    `json:"applied"`
}

type AgentMCPTelemetry struct {
	TotalAgentRuns   int               `json:"total_agent_runs"`
	ProposalsApplied int               `json:"proposals_applied"`
	TotalMCPCalls    int               `json:"total_mcp_calls"`
	TopTools         []MCPToolActivity `json:"top_tools"`
	ByAgent          []AgentActivity   `json:"by_agent"`
}

type M7Insights struct {
	RadarDimensions   []RadarDimension    `json:"radar_dimensions"`
	DemoCoverage      DemoCoverage        `json:"demo_coverage"`
	TranslationHealth []TranslationHealth `json:"translation_health"`
	CategoryTreemap   []CategoryTree      `json:"category_treemap"`
	MediaKinds        []MediaKindCount    `json:"media_kinds"`
	ExportTargets     []ExportTargetCount `json:"export_targets"`
	AgentMCPTelemetry AgentMCPTelemetry   `json:"agent_mcp_telemetry"`
}
