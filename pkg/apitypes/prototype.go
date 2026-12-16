package apitypes

import "time"

// DesignTokensDTO carries structured design tokens for DESIGN.md and tokens.css compilation.
type DesignTokensDTO struct {
	ColorMode    string            `json:"color_mode"`
	ColorVariant string            `json:"color_variant,omitempty"`
	Colors       map[string]string `json:"colors"`
	Typography   map[string]string `json:"typography"`
	Shape        map[string]string `json:"shape"`
	Spacing      map[string]string `json:"spacing"`
}

type DesignSystemDTO struct {
	ID         string          `json:"id"`
	Slug       string          `json:"slug"`
	Name       string          `json:"name"`
	Category   string          `json:"category"`
	Summary    string          `json:"summary"`
	SourceKind string          `json:"source_kind"`
	SourceRef  map[string]any  `json:"source_ref,omitempty"`
	DesignMD   string          `json:"design_md"`
	TokensCSS  string          `json:"tokens_css"`
	Tokens     DesignTokensDTO `json:"tokens"`
	IsDefault  bool            `json:"is_default"`
	Revision   int64           `json:"revision"`
	CreatedAt  time.Time       `json:"created_at"`
	UpdatedAt  time.Time       `json:"updated_at"`
}

type CreateDesignSystemRequest struct {
	Name       string           `json:"name"`
	Slug       string           `json:"slug,omitempty"`
	Category   string           `json:"category,omitempty"`
	Summary    string           `json:"summary,omitempty"`
	SourceKind string           `json:"source_kind,omitempty"`
	DesignMD   string           `json:"design_md,omitempty"`
	TokensCSS  string           `json:"tokens_css,omitempty"`
	Tokens     *DesignTokensDTO `json:"tokens,omitempty"`
	IsDefault  bool             `json:"is_default,omitempty"`
}

type UpdateDesignSystemRequest struct {
	Name      *string          `json:"name,omitempty"`
	Category  *string          `json:"category,omitempty"`
	Summary   *string          `json:"summary,omitempty"`
	DesignMD  *string          `json:"design_md,omitempty"`
	TokensCSS *string          `json:"tokens_css,omitempty"`
	Tokens    *DesignTokensDTO `json:"tokens,omitempty"`
	IsDefault *bool            `json:"is_default,omitempty"`
}

type ExtractDesignSystemRequest struct {
	Name     string   `json:"name,omitempty"`
	AssetIDs []string `json:"asset_ids,omitempty"`
	Query    string   `json:"query,omitempty"`
	DesignMD string   `json:"design_md,omitempty"`
	Locale   string   `json:"locale,omitempty"`
}

type PrototypeFlowEdgeDTO struct {
	ID           string `json:"id"`
	FromScreenID string `json:"from_screen_id"`
	ToScreenID   string `json:"to_screen_id"`
	Trigger      string `json:"trigger,omitempty"`
	Label        string `json:"label,omitempty"`
}

type TweakFieldDTO struct {
	Key     string   `json:"key"`
	Label   string   `json:"label"`
	Kind    string   `json:"kind"`
	CSSVar  string   `json:"css_var,omitempty"`
	Default any      `json:"default"`
	Min     *float64 `json:"min,omitempty"`
	Max     *float64 `json:"max,omitempty"`
	Step    *float64 `json:"step,omitempty"`
	Unit    string   `json:"unit,omitempty"`
	Options []string `json:"options,omitempty"`
}

type CritiqueIssueDTO struct {
	Axis       string `json:"axis"`
	Severity   string `json:"severity"`
	Selector   string `json:"selector,omitempty"`
	Message    string `json:"message"`
	Suggestion string `json:"suggestion,omitempty"`
}

type CritiqueReportDTO struct {
	Mode        string             `json:"mode"`
	Composite   float64            `json:"composite"`
	Scores      map[string]float64 `json:"scores"`
	Issues      []CritiqueIssueDTO `json:"issues"`
	Summary     string             `json:"summary,omitempty"`
	EvaluatedAt time.Time          `json:"evaluated_at"`
}

type PrototypeScreenDTO struct {
	ID             string             `json:"id"`
	PrototypeID    string             `json:"prototype_id"`
	ParentScreenID string             `json:"parent_screen_id,omitempty"`
	VariantKind    string             `json:"variant_kind,omitempty"`
	Title          string             `json:"title"`
	Slug           string             `json:"slug"`
	DeviceType     string             `json:"device_type"`
	Position       float64            `json:"position"`
	X              float64            `json:"x"`
	Y              float64            `json:"y"`
	W              float64            `json:"w"`
	H              float64            `json:"h"`
	HTMLBlobSHA256 string             `json:"html_blob_sha256,omitempty"`
	HTML           string             `json:"html,omitempty"`
	TweaksSchema   []TweakFieldDTO    `json:"tweaks_schema"`
	States         []string           `json:"states"`
	Critique       *CritiqueReportDTO `json:"critique,omitempty"`
	Revision       int64              `json:"revision"`
	CreatedAt      time.Time          `json:"created_at"`
	UpdatedAt      time.Time          `json:"updated_at"`
}

type PrototypeDTO struct {
	ID               string                 `json:"id"`
	Slug             string                 `json:"slug"`
	Title            string                 `json:"title"`
	Summary          string                 `json:"summary"`
	ArtifactKind     string                 `json:"artifact_kind"`
	DeviceType       string                 `json:"device_type"`
	DesignSystemID   string                 `json:"design_system_id,omitempty"`
	ProjectID        string                 `json:"project_id,omitempty"`
	TopicID          string                 `json:"topic_id,omitempty"`
	CanvasBoardID    string                 `json:"canvas_board_id,omitempty"`
	EntryScreenID    string                 `json:"entry_screen_id,omitempty"`
	LinkedAssetIDs   []string               `json:"linked_asset_ids"`
	LinkedPatternIDs []string               `json:"linked_pattern_ids"`
	Flow             []PrototypeFlowEdgeDTO `json:"flow"`
	TweaksState      map[string]any         `json:"tweaks_state"`
	AgentID          string                 `json:"agent_id"`
	Tags             []string               `json:"tags"`
	ActiveRevision   int64                  `json:"active_revision"`
	Screens          []PrototypeScreenDTO   `json:"screens,omitempty"`
	CreatedAt        time.Time              `json:"created_at"`
	UpdatedAt        time.Time              `json:"updated_at"`
}

type PrototypeRevisionDTO struct {
	ID             string    `json:"id"`
	PrototypeID    string    `json:"prototype_id"`
	ScreenID       string    `json:"screen_id"`
	RevisionNo     int64     `json:"revision_no"`
	HTMLBlobSHA256 string    `json:"html_blob_sha256"`
	HTML           string    `json:"html,omitempty"`
	Prompt         string    `json:"prompt,omitempty"`
	AgentSlug      string    `json:"agent_slug,omitempty"`
	DiffSummary    string    `json:"diff_summary,omitempty"`
	CreatedAt      time.Time `json:"created_at"`
}

type PrototypeAnnotationDTO struct {
	ID                 string    `json:"id"`
	PrototypeID        string    `json:"prototype_id"`
	ScreenID           string    `json:"screen_id"`
	Selector           string    `json:"selector"`
	ElementLabel       string    `json:"element_label"`
	XPct               float64   `json:"x_pct"`
	YPct               float64   `json:"y_pct"`
	Author             string    `json:"author"`
	Body               string    `json:"body"`
	Status             string    `json:"status"`
	ResolvedRevisionID string    `json:"resolved_revision_id,omitempty"`
	CreatedAt          time.Time `json:"created_at"`
	UpdatedAt          time.Time `json:"updated_at"`
}

type CreatePrototypeRequest struct {
	Title            string   `json:"title"`
	Summary          string   `json:"summary,omitempty"`
	ArtifactKind     string   `json:"artifact_kind,omitempty"`
	DeviceType       string   `json:"device_type,omitempty"`
	DesignSystemID   string   `json:"design_system_id,omitempty"`
	ProjectID        string   `json:"project_id,omitempty"`
	TopicID          string   `json:"topic_id,omitempty"`
	LinkedAssetIDs   []string `json:"linked_asset_ids,omitempty"`
	LinkedPatternIDs []string `json:"linked_pattern_ids,omitempty"`
	Prompt           string   `json:"prompt,omitempty"`
	AgentID          string   `json:"agent_id,omitempty"`
	Tags             []string `json:"tags,omitempty"`
	Locale           string   `json:"locale,omitempty"`
	SeedStarter      *bool    `json:"seed_starter,omitempty"`
}

type UpdatePrototypeRequest struct {
	Title            *string                 `json:"title,omitempty"`
	Summary          *string                 `json:"summary,omitempty"`
	ArtifactKind     *string                 `json:"artifact_kind,omitempty"`
	DeviceType       *string                 `json:"device_type,omitempty"`
	DesignSystemID   *string                 `json:"design_system_id,omitempty"`
	EntryScreenID    *string                 `json:"entry_screen_id,omitempty"`
	LinkedAssetIDs   []string                `json:"linked_asset_ids,omitempty"`
	LinkedPatternIDs []string                `json:"linked_pattern_ids,omitempty"`
	Flow             *[]PrototypeFlowEdgeDTO `json:"flow,omitempty"`
	TweaksState      map[string]any          `json:"tweaks_state,omitempty"`
	Tags             []string                `json:"tags,omitempty"`
}

type CreatePrototypeScreenRequest struct {
	Title          string `json:"title"`
	Slug           string `json:"slug,omitempty"`
	DeviceType     string `json:"device_type,omitempty"`
	ParentScreenID string `json:"parent_screen_id,omitempty"`
	VariantKind    string `json:"variant_kind,omitempty"`
	HTML           string `json:"html,omitempty"`
	Prompt         string `json:"prompt,omitempty"`
}

type UpdatePrototypeScreenRequest struct {
	Title      *string  `json:"title,omitempty"`
	DeviceType *string  `json:"device_type,omitempty"`
	HTML       *string  `json:"html,omitempty"`
	Position   *float64 `json:"position,omitempty"`
	X          *float64 `json:"x,omitempty"`
	Y          *float64 `json:"y,omitempty"`
	W          *float64 `json:"w,omitempty"`
	H          *float64 `json:"h,omitempty"`
	Prompt     string   `json:"prompt,omitempty"`
}

type GeneratePrototypeRequest struct {
	Prompt         string   `json:"prompt"`
	ScreenCount    int      `json:"screen_count,omitempty"`
	AgentID        string   `json:"agent_id,omitempty"`
	Locale         string   `json:"locale,omitempty"`
	IncludeTaste   *bool    `json:"include_taste,omitempty"`
	PatternCardIDs []string `json:"pattern_card_ids,omitempty"`
	PromptRecipeID string   `json:"prompt_recipe_id,omitempty"`
}

type ScreenEditPatchDTO struct {
	OldText    string `json:"old_text"`
	NewText    string `json:"new_text"`
	ReplaceAll bool   `json:"replace_all,omitempty"`
}

type EditPrototypeScreenRequest struct {
	Prompt          string               `json:"prompt"`
	HTML            string               `json:"html,omitempty"`
	Edits           []ScreenEditPatchDTO `json:"edits,omitempty"`
	ApplyQueuedPins bool                 `json:"apply_queued_pins,omitempty"`
	AgentID         string               `json:"agent_id,omitempty"`
	Locale          string               `json:"locale,omitempty"`
}

type RestorePrototypeRevisionRequest struct {
	RevisionID string `json:"revision_id,omitempty"`
	RevisionNo int64  `json:"revision_no,omitempty"`
}

type AutoFixPrototypeScreenRequest struct {
	ResolveQueuedPins bool `json:"resolve_queued_pins,omitempty"`
}

type ScreenRuntimeErrorDTO struct {
	Kind    string `json:"kind"`
	Message string `json:"message"`
	Line    int    `json:"line,omitempty"`
	Col     int    `json:"col,omitempty"`
}

type ScreenElementRefDTO struct {
	Selector string `json:"selector"`
	Label    string `json:"label,omitempty"`
	Detail   string `json:"detail,omitempty"`
}

type ScreenContrastSampleDTO struct {
	Selector   string  `json:"selector"`
	Text       string  `json:"text,omitempty"`
	Foreground string  `json:"foreground"`
	Background string  `json:"background"`
	Ratio      float64 `json:"ratio"`
	PassesAA   bool    `json:"passes_aa"`
}

type ScreenObservationDTO struct {
	Device             string                    `json:"device,omitempty"`
	PreviewState       string                    `json:"preview_state,omitempty"`
	ViewportWidth      int                       `json:"viewport_width"`
	ViewportHeight     int                       `json:"viewport_height"`
	ScrollWidth        int                       `json:"scroll_width"`
	ScrollHeight       int                       `json:"scroll_height"`
	HorizontalOverflow bool                      `json:"horizontal_overflow"`
	OverflowSelectors  []string                  `json:"overflow_selectors,omitempty"`
	RuntimeErrors      []ScreenRuntimeErrorDTO   `json:"runtime_errors,omitempty"`
	BrokenImages       []ScreenElementRefDTO     `json:"broken_images,omitempty"`
	UnlabeledControls  []ScreenElementRefDTO     `json:"unlabeled_controls,omitempty"`
	ContrastSamples    []ScreenContrastSampleDTO `json:"contrast_samples,omitempty"`
	NavTargets         []string                  `json:"nav_targets,omitempty"`
	Headings           []string                  `json:"headings,omitempty"`
	InteractiveCount   int                       `json:"interactive_count"`
	VisibleTextSample  string                    `json:"visible_text_sample,omitempty"`
	ObservedAt         time.Time                 `json:"observed_at,omitempty"`
}

type ScreenStaticSummaryDTO struct {
	HTMLBytes            int      `json:"html_bytes"`
	HasViewportMeta      bool     `json:"has_viewport_meta"`
	UsesDesignTokens     bool     `json:"uses_design_tokens"`
	ExternalScriptCount  int      `json:"external_script_count"`
	ExternalStyleCount   int      `json:"external_style_count"`
	ImageCount           int      `json:"image_count"`
	MissingAltCount      int      `json:"missing_alt_count"`
	UnlabeledButtonCount int      `json:"unlabeled_button_count"`
	Headings             []string `json:"headings,omitempty"`
	NavTargets           []string `json:"nav_targets,omitempty"`
	TweaksCount          int      `json:"tweaks_count"`
}

type ScreenObservationReportDTO struct {
	PrototypeID          string                   `json:"prototype_id"`
	ScreenID             string                   `json:"screen_id"`
	ScreenTitle          string                   `json:"screen_title"`
	ScreenSlug           string                   `json:"screen_slug"`
	Revision             int64                    `json:"revision"`
	LiveObservation      *ScreenObservationDTO    `json:"live_observation,omitempty"`
	LiveObservationRev   int64                    `json:"live_observation_revision,omitempty"`
	LiveObservationStale bool                     `json:"live_observation_stale,omitempty"`
	StaticSummary        ScreenStaticSummaryDTO   `json:"static_summary"`
	Critique             CritiqueReportDTO        `json:"critique"`
	QueuedAnnotations    []PrototypeAnnotationDTO `json:"queued_annotations,omitempty"`
}

type ScreenAutoFixResponse struct {
	Screen              PrototypeScreenDTO   `json:"screen"`
	Revision            PrototypeRevisionDTO `json:"revision"`
	BeforeScore         float64              `json:"before_score"`
	AfterScore          float64              `json:"after_score"`
	BeforeCritique      CritiqueReportDTO    `json:"before_critique"`
	AfterCritique       CritiqueReportDTO    `json:"after_critique"`
	AppliedFixes        []string             `json:"applied_fixes"`
	RemainingIssues     []CritiqueIssueDTO   `json:"remaining_issues"`
	ResolvedAnnotations int64                `json:"resolved_annotations,omitempty"`
}

type ScreenDiffLineDTO struct {
	Kind    string `json:"kind"`
	OldLine int    `json:"old_line,omitempty"`
	NewLine int    `json:"new_line,omitempty"`
	Text    string `json:"text"`
}

type ScreenRevisionDiffResponse struct {
	PrototypeID  string              `json:"prototype_id"`
	ScreenID     string              `json:"screen_id"`
	FromRevNo    int64               `json:"from_revision_no"`
	ToRevNo      int64               `json:"to_revision_no"`
	AddedLines   int                 `json:"added_lines"`
	RemovedLines int                 `json:"removed_lines"`
	Truncated    bool                `json:"truncated,omitempty"`
	Lines        []ScreenDiffLineDTO `json:"lines"`
}

type SynthesizePrototypeFromProjectRequest struct {
	Title          string `json:"title,omitempty"`
	DeviceType     string `json:"device_type,omitempty"`
	ArtifactKind   string `json:"artifact_kind,omitempty"`
	DesignSystemID string `json:"design_system_id,omitempty"`
	Locale         string `json:"locale,omitempty"`
}

type GenerateVariantsRequest struct {
	Prompt        string   `json:"prompt,omitempty"`
	Count         int      `json:"count,omitempty"`
	CreativeRange string   `json:"creative_range,omitempty"` // refine | explore | reimagine
	Aspects       []string `json:"aspects,omitempty"`        // layout | color_scheme | typography | density | copy
	AgentID       string   `json:"agent_id,omitempty"`
	Locale        string   `json:"locale,omitempty"`
}

type CreateAnnotationRequest struct {
	Selector     string  `json:"selector"`
	ElementLabel string  `json:"element_label,omitempty"`
	XPct         float64 `json:"x_pct"`
	YPct         float64 `json:"y_pct"`
	Author       string  `json:"author,omitempty"`
	Body         string  `json:"body"`
	Status       string  `json:"status,omitempty"`
}

type UpdateAnnotationRequest struct {
	Body   *string `json:"body,omitempty"`
	Status *string `json:"status,omitempty"`
}

type PrototypePreviewCapResponse struct {
	URL                     string    `json:"url"`
	BridgeNonce             string    `json:"bridge_nonce"`
	ExpiresAt               time.Time `json:"expires_at"`
	StrippedExternalScripts int       `json:"stripped_external_scripts"`
	CompatCSSActive         bool      `json:"compat_css_active"`
}

type PrototypeHandoffResponse struct {
	PrototypeID string            `json:"prototype_id"`
	Title       string            `json:"title"`
	OutputDir   string            `json:"output_dir,omitempty"`
	Files       map[string]string `json:"files"`
}
