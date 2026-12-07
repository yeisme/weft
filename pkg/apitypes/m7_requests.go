package apitypes

type CreateTemplateDemoRequest struct {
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
}

type UpdateTemplateDemoRequest struct {
	Title           *string         `json:"title"`
	Summary         *string         `json:"summary"`
	MediaAssetID    *string         `json:"media_asset_id"`
	CompareAssetID  *string         `json:"compare_asset_id"`
	PosterAssetID   *string         `json:"poster_asset_id"`
	TargetModel     *string         `json:"target_model"`
	VariablesJSON   *map[string]any `json:"variables_json"`
	CompiledPreview *string         `json:"compiled_preview"`
	IsFeatured      *bool           `json:"is_featured"`
	Position        *int            `json:"position"`
}

type ListTemplateDemosResponse struct {
	Items []TemplateDemoDTO `json:"items"`
	Total int               `json:"total"`
}

type SeedTemplateDemosResponse struct {
	Items  []TemplateDemoDTO `json:"items"`
	Reused bool              `json:"reused"`
}

type CreateAgentRunRequest struct {
	AgentID        string         `json:"agent_id"`
	Prompt         string         `json:"prompt"`
	ContextKind    string         `json:"context_kind"`
	ContextRef     string         `json:"context_ref"`
	ContextPayload map[string]any `json:"context_payload"`
	ProviderID     string         `json:"provider_id"`
	Model          string         `json:"model"`
}

type TemplateTranslateRequest struct {
	Role         string            `json:"role"`
	SourceLocale string            `json:"source_locale"`
	TargetLocale string            `json:"target_locale"`
	ProviderID   string            `json:"provider_id"`
	Model        string            `json:"model"`
	Glossary     map[string]string `json:"glossary"`
}

type ApplyTranslationRequest struct {
	Role              string `json:"role"`
	SourceLocale      string `json:"source_locale"`
	TargetLocale      string `json:"target_locale"`
	TranslatedBody    string `json:"translated_body"`
	TranslatedTitle   string `json:"translated_title"`
	TranslatedSummary string `json:"translated_summary"`
	ExpectedRevision  string `json:"expected_revision"`
	Force             bool   `json:"force"`
}

type ApplyTranslationResponse struct {
	Applied      bool   `json:"applied"`
	TargetLocale string `json:"target_locale"`
	Revision     string `json:"revision"`
}
