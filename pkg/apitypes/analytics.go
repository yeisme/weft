package apitypes

type OverviewSummaryDTO struct {
	DramaProjectCount  int `json:"drama_project_count"`
	DramaCompletionPct int `json:"drama_completion_pct"`
	LocalTemplateCount int `json:"local_template_count"`
	RemoteSourceCount  int `json:"remote_source_count"`
	RemotePackCount    int `json:"remote_pack_count"`
	VaultAssetCount    int `json:"vault_asset_count"`
	VaultApprovedPct   int `json:"vault_approved_pct"`
	EvidenceCount      int `json:"evidence_count"`
}

type OverviewStageDTO struct {
	Stage string `json:"stage"`
	DramaStageCountDTO
}

type EvidenceDayDTO struct {
	Date     string `json:"date"`
	Total    int    `json:"total"`
	Approved int    `json:"approved"`
}

type TemplateSourcesDTO struct {
	Local            int `json:"local"`
	RemoteSubscribed int `json:"remote_subscribed"`
	RemoteAvailable  int `json:"remote_available"`
}

type OverviewAnalyticsResponse struct {
	M7Insights         M7Insights           `json:"m7_insights"`
	RepoID             string               `json:"repo_id"`
	Summary            OverviewSummaryDTO   `json:"summary"`
	DramaStages        []OverviewStageDTO   `json:"drama_stages"`
	TemplateCategories []FacetBucketDTO     `json:"template_categories"`
	TemplateSources    TemplateSourcesDTO   `json:"template_sources"`
	VaultSpectrum      []string             `json:"vault_spectrum"`
	VaultQA            VaultQACountsDTO     `json:"vault_qa"`
	VaultAspects       VaultAspectCountsDTO `json:"vault_aspects"`
	EvidenceTrend      []EvidenceDayDTO     `json:"evidence_trend"`
	ActiveProject      *DramaProjectDTO     `json:"active_project"`
}
