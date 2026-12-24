package apitypes

import "time"

// --- 3-Source AI Capture DTOs ---

type CaptureSnippetRequest struct {
	Title        string      `json:"title"`
	Content      string      `json:"content"`
	Language     string      `json:"language,omitempty"`
	MIME         string      `json:"mime,omitempty"`
	Note         string      `json:"note,omitempty"`
	Tags         FlexTagList `json:"tags,omitempty"`
	Stage        string      `json:"stage,omitempty"`
	CollectionID string      `json:"collection_id,omitempty"`
	AutoTag      bool        `json:"auto_tag,omitempty"`
}

type CaptureSnippetResponse struct {
	Asset        AssetDTO `json:"asset"`
	Deduplicated bool     `json:"deduplicated"`
	AutoTags     []string `json:"auto_tags"`
}

type CaptureURLRequest struct {
	URL          string      `json:"url"`
	Title        string      `json:"title,omitempty"`
	Note         string      `json:"note,omitempty"`
	HTMLSnapshot string      `json:"html_snapshot,omitempty"`
	Excerpt      string      `json:"excerpt,omitempty"`
	Tags         FlexTagList `json:"tags,omitempty"`
	Stage        string      `json:"stage,omitempty"`
	CollectionID string      `json:"collection_id,omitempty"`
	AutoTag      bool        `json:"auto_tag,omitempty"`
}

type CaptureURLResponse struct {
	Asset        AssetDTO `json:"asset"`
	Deduplicated bool     `json:"deduplicated"`
	Fetched      bool     `json:"fetched"`
	FetchNote    string   `json:"fetch_note,omitempty"`
	AutoTags     []string `json:"auto_tags"`
}

type AssetRefreshURLResponse struct {
	Asset     AssetDTO `json:"asset"`
	Fetched   bool     `json:"fetched"`
	FetchNote string   `json:"fetch_note,omitempty"`
}

type CaptureThoughtRequest struct {
	Title         string      `json:"title,omitempty"`
	Content       string      `json:"content"`
	Kind          string      `json:"kind,omitempty"`        // prompt|thought|transcript|skill_output
	SourceType    string      `json:"source_type,omitempty"` // ai_chat|cli|mcp|skill
	Model         string      `json:"model,omitempty"`
	ToolName      string      `json:"tool_name,omitempty"`
	Tags          FlexTagList `json:"tags,omitempty"`
	Stage         string      `json:"stage,omitempty"`
	CollectionID  string      `json:"collection_id,omitempty"`
	AutoTag       bool        `json:"auto_tag,omitempty"`
	AutoSummarize bool        `json:"auto_summarize,omitempty"`
}

type CaptureThoughtResponse struct {
	Asset        AssetDTO `json:"asset"`
	Deduplicated bool     `json:"deduplicated"`
	AutoTags     []string `json:"auto_tags"`
	Summary      string   `json:"summary"`
}

// --- Tags & Tag Groups DTOs ---

type TagGroupDTO struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Color     string    `json:"color"`
	Position  int       `json:"position"`
	CreatedAt time.Time `json:"created_at"`
}

type TagPreviewAssetDTO struct {
	ID        string   `json:"id"`
	Title     string   `json:"title"`
	MediaKind string   `json:"media_kind"`
	MIMEType  string   `json:"mime_type"`
	ThumbURL  string   `json:"thumb_url,omitempty"`
	Palette   []string `json:"palette,omitempty"`
}

type TagItemDTO struct {
	Key           string               `json:"key"`
	NS            string               `json:"ns"`
	Value         string               `json:"value"`
	Count         int                  `json:"count"`
	GroupID       string               `json:"group_id,omitempty"`
	Color         string               `json:"color,omitempty"`
	Pinned        bool                 `json:"pinned"`
	PreviewAssets []TagPreviewAssetDTO `json:"preview_assets,omitempty"`
	Palette       []string             `json:"palette,omitempty"`
}

type TagMetaDTO struct {
	TagKey    string    `json:"tag_key"`
	GroupID   string    `json:"group_id,omitempty"`
	Color     string    `json:"color,omitempty"`
	Pinned    bool      `json:"pinned"`
	UpdatedAt time.Time `json:"updated_at"`
}

type ListTagsResponse struct {
	Items         []TagItemDTO  `json:"items"`
	Groups        []TagGroupDTO `json:"groups"`
	UntaggedCount int           `json:"untagged_count"`
}

type RenameTagRequest struct {
	From string `json:"from"`
	To   string `json:"to"`
}

type MergeTagsRequest struct {
	Sources []string `json:"sources"`
	Target  string   `json:"target"`
}

type TagMutateResponse struct {
	Affected int    `json:"affected"`
	ChangeID string `json:"change_id,omitempty"`
}

type PatchTagMetaRequest struct {
	GroupID *string `json:"group_id,omitempty"`
	Color   *string `json:"color,omitempty"`
	Pinned  *bool   `json:"pinned,omitempty"`
}

type CreateTagGroupRequest struct {
	Name  string `json:"name"`
	Color string `json:"color,omitempty"`
}

// --- Creator Build / Realize & Monetize Projects / Packs DTOs ---

type ProjectAssetDTO struct {
	AssetID  string    `json:"asset_id"`
	Role     string    `json:"role"`
	Position float64   `json:"position"`
	Asset    *AssetDTO `json:"asset,omitempty"`
}

type CreatorProjectDTO struct {
	ID           string            `json:"id"`
	Slug         string            `json:"slug"`
	Title        string            `json:"title"`
	Summary      string            `json:"summary"`
	Stage        string            `json:"stage"`
	MarkdownDoc  string            `json:"markdown_doc"`
	CoverAssetID string            `json:"cover_asset_id,omitempty"`
	CoverURL     string            `json:"cover_url,omitempty"`
	LicenseTier  string            `json:"license_tier"`
	PriceCents   int64             `json:"price_cents"`
	Currency     string            `json:"currency"`
	SalesCount   int64             `json:"sales_count"`
	RevenueCents int64             `json:"revenue_cents"`
	ExportCount  int64             `json:"export_count"`
	ShowcaseURL  string            `json:"showcase_url,omitempty"`
	HideBranding bool              `json:"hide_branding,omitempty"`
	CustomFooter string            `json:"custom_footer,omitempty"`
	Tags         []string          `json:"tags"`
	Assets       []ProjectAssetDTO `json:"assets"`
	AssetCounts  map[string]int    `json:"asset_counts"`
	Revision     int64             `json:"revision"`
	CreatedAt    time.Time         `json:"created_at"`
	UpdatedAt    time.Time         `json:"updated_at"`
}

type ListProjectsResponse struct {
	Items []CreatorProjectDTO `json:"items"`
}

type CreateProjectRequest struct {
	Title        string   `json:"title"`
	Summary      string   `json:"summary,omitempty"`
	Stage        string   `json:"stage,omitempty"`
	MarkdownDoc  string   `json:"markdown_doc,omitempty"`
	CoverAssetID string   `json:"cover_asset_id,omitempty"`
	LicenseTier  string   `json:"license_tier,omitempty"`
	PriceCents   int64    `json:"price_cents,omitempty"`
	Currency     string   `json:"currency,omitempty"`
	Tags         []string `json:"tags,omitempty"`
	AssetIDs     []string `json:"asset_ids,omitempty"`
}

type PatchProjectRequest struct {
	Title        *string   `json:"title,omitempty"`
	Summary      *string   `json:"summary,omitempty"`
	Stage        *string   `json:"stage,omitempty"`
	MarkdownDoc  *string   `json:"markdown_doc,omitempty"`
	CoverAssetID *string   `json:"cover_asset_id,omitempty"`
	LicenseTier  *string   `json:"license_tier,omitempty"`
	PriceCents   *int64    `json:"price_cents,omitempty"`
	Currency     *string   `json:"currency,omitempty"`
	SalesCount   *int64    `json:"sales_count,omitempty"`
	RevenueCents *int64    `json:"revenue_cents,omitempty"`
	ShowcaseURL  *string   `json:"showcase_url,omitempty"`
	Tags         *[]string `json:"tags,omitempty"`
	HideBranding *bool     `json:"hide_branding,omitempty"`
	CustomFooter *string   `json:"custom_footer,omitempty"`
	// AppendMarkdown goes to the end of the document as it is when the request arrives. Not together with MarkdownDoc.
	AppendMarkdown *string `json:"append_markdown,omitempty"`
}

type LinkProjectAssetRequest struct {
	AssetID  string  `json:"asset_id"`
	Role     string  `json:"role,omitempty"`
	Position float64 `json:"position,omitempty"`
}

type PromoteProjectRequest struct {
	Stage         string `json:"stage"`
	CascadeAssets bool   `json:"cascade_assets,omitempty"`
}

type ExportPackRequest struct {
	IncludePrivate bool `json:"include_private,omitempty"`
}

type PackAuditItemDTO struct {
	AssetID   string `json:"asset_id"`
	Title     string `json:"title"`
	Role      string `json:"role"`
	MediaKind string `json:"media_kind"`
	SizeBytes int64  `json:"size_bytes"`
	Excluded  bool   `json:"excluded"`
	Reason    string `json:"reason,omitempty"`
}

type PackAuditResponse struct {
	ProjectID           string             `json:"project_id"`
	EligibleCount       int                `json:"eligible_count"`
	SkippedPrivateCount int                `json:"skipped_private_count"`
	TotalBytes          int64              `json:"total_bytes"`
	HasCover            bool               `json:"has_cover"`
	HasSummary          bool               `json:"has_summary"`
	HasCheckoutURL      bool               `json:"has_checkout_url"`
	ReadyToShip         bool               `json:"ready_to_ship"`
	Warnings            []string           `json:"warnings"`
	Items               []PackAuditItemDTO `json:"items"`
}

type ImportPackResponse struct {
	RewrittenRefs        int               `json:"rewritten_refs,omitempty"`
	Schema               string            `json:"schema"`
	DryRun               bool              `json:"dry_run"`
	Imported             int               `json:"imported"`
	Deduplicated         int               `json:"deduplicated"`
	BlobsVerified        int               `json:"blobs_verified"`
	BlobsImported        int               `json:"blobs_imported"`
	BlobsDeduplicated    int               `json:"blobs_deduplicated"`
	CollectionsImported  int               `json:"collections_imported"`
	ProjectsImported     int               `json:"projects_imported"`
	TranslationsImported int               `json:"translations_imported,omitempty"`
	AssetIDMap           map[string]string `json:"asset_id_map,omitempty"`
	Issues               []string          `json:"issues,omitempty"`
}

// --- SOOTY Approve-Before-Apply & Undo Change Log DTOs ---

type ChangeLogDTO struct {
	ID            string    `json:"id"`
	Actor         string    `json:"actor"`
	Summary       string    `json:"summary"`
	AffectedCount int       `json:"affected_count"`
	Undone        bool      `json:"undone"`
	CreatedAt     time.Time `json:"created_at"`
}

type ListChangesResponse struct {
	Items []ChangeLogDTO `json:"items"`
}

type ChangeSpecRequest struct {
	Query      string      `json:"query,omitempty"`
	AssetIDs   []string    `json:"asset_ids,omitempty"`
	AddTags    FlexTagList `json:"add_tags,omitempty"`
	RemoveTags FlexTagList `json:"remove_tags,omitempty"`
	Stage      *string     `json:"stage,omitempty"`
	Rating     *int        `json:"rating,omitempty"`
	Actor      string      `json:"actor,omitempty"`
}

type ChangePreviewItemDTO struct {
	ID          string   `json:"id"`
	Title       string   `json:"title"`
	BeforeTags  []string `json:"before_tags"`
	AfterTags   []string `json:"after_tags"`
	BeforeStage string   `json:"before_stage"`
	AfterStage  string   `json:"after_stage"`
}

type ChangePreviewResponse struct {
	MatchedCount int                    `json:"matched_count"`
	SampleItems  []ChangePreviewItemDTO `json:"sample_items"`
}

type ChangeApplyResponse struct {
	ChangeID      string `json:"change_id"`
	AffectedCount int    `json:"affected_count"`
}

type UndoChangeRequest struct {
	ChangeID string `json:"change_id,omitempty"`
}

type UndoChangeResponse struct {
	UndoneChangeID string `json:"undone_change_id"`
	RestoredCount  int    `json:"restored_count"`
}

// --- BYOK Providers & Creator Skills DTOs ---

type AgentProviderDTO struct {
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

type CreatorSkillDTO struct {
	ID           string    `json:"id"`
	Slug         string    `json:"slug"`
	Name         string    `json:"name"`
	Description  string    `json:"description"`
	Icon         string    `json:"icon"`
	SystemPrompt string    `json:"system_prompt"`
	ProviderID   string    `json:"provider_id"`
	Model        string    `json:"model"`
	AllowedTools []string  `json:"allowed_tools"`
	Builtin      bool      `json:"builtin"`
	Enabled      bool      `json:"enabled"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type SkillToolCallDTO struct {
	Tool          string `json:"tool"`
	ArgsSummary   string `json:"args_summary"`
	Status        string `json:"status"`
	DurationMS    int64  `json:"duration_ms"`
	ResultPreview string `json:"result_preview"`
}

type SkillProposalDTO struct {
	ID           string         `json:"id"`
	Kind         string         `json:"kind"`
	Title        string         `json:"title"`
	Summary      string         `json:"summary"`
	TargetRef    string         `json:"target_ref"`
	BeforeText   string         `json:"before_text"`
	AfterText    string         `json:"after_text"`
	PatchPayload map[string]any `json:"patch_payload"`
	Applied      bool           `json:"applied"`
}

type SkillRunDTO struct {
	ID               string             `json:"id"`
	SkillID          string             `json:"skill_id"`
	Prompt           string             `json:"prompt"`
	Mode             string             `json:"mode"`
	Status           string             `json:"status"`
	ResponseMarkdown string             `json:"response_markdown"`
	ToolCalls        []SkillToolCallDTO `json:"tool_calls"`
	Proposals        []SkillProposalDTO `json:"proposals"`
	AppliedCount     int                `json:"applied_count"`
	DurationMS       int64              `json:"duration_ms"`
	CreatedAt        time.Time          `json:"created_at"`
}

type RunSkillRequest struct {
	Prompt     string   `json:"prompt,omitempty"`
	Query      string   `json:"query,omitempty"`
	AssetIDs   []string `json:"asset_ids,omitempty"`
	ProjectID  string   `json:"project_id,omitempty"`
	ProviderID string   `json:"provider_id,omitempty"`
	Model      string   `json:"model,omitempty"`
	Locale     string   `json:"locale,omitempty"`
}

type ApplyProposalRequest struct {
	ProposalID string `json:"proposal_id"`
}

type ApplyProposalResponse struct {
	Run               SkillRunDTO `json:"run"`
	AppliedProposalID string      `json:"applied_proposal_id"`
	ChangeID          string      `json:"change_id,omitempty"`
	Message           string      `json:"message"`
}
