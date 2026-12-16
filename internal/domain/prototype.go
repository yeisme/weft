package domain

import "time"

// ArtifactKind classifies the creative output surface of a Prototype Studio project.
type ArtifactKind string

const (
	ArtifactPrototype    ArtifactKind = "prototype"
	ArtifactDeck         ArtifactKind = "deck"
	ArtifactDecisionRoom ArtifactKind = "decision_room"
	ArtifactVisualKit    ArtifactKind = "visual_kit"
	ArtifactMicroTool    ArtifactKind = "micro_tool"
)

func (k ArtifactKind) Valid() bool {
	switch k {
	case ArtifactPrototype, ArtifactDeck, ArtifactDecisionRoom, ArtifactVisualKit, ArtifactMicroTool:
		return true
	default:
		return false
	}
}

// DeviceType identifies the primary target viewport or aspect frame of a prototype screen.
type DeviceType string

const (
	DeviceDesktop    DeviceType = "desktop"
	DeviceMobile     DeviceType = "mobile"
	DeviceTablet     DeviceType = "tablet"
	DeviceResponsive DeviceType = "responsive"
	DeviceSlide16x9  DeviceType = "slide_16_9"
	DeviceSocial4x5  DeviceType = "social_4_5"
	DeviceSquare1x1  DeviceType = "square_1_1"
	DeviceEmail600   DeviceType = "email_600"
)

func (d DeviceType) Valid() bool {
	switch d {
	case DeviceDesktop, DeviceMobile, DeviceTablet, DeviceResponsive, DeviceSlide16x9, DeviceSocial4x5, DeviceSquare1x1, DeviceEmail600:
		return true
	default:
		return false
	}
}

// VariantKind classifies Google Stitch-style design exploration branches.
type VariantKind string

const (
	VariantNone      VariantKind = ""
	VariantRefine    VariantKind = "refine"
	VariantExplore   VariantKind = "explore"
	VariantReimagine VariantKind = "reimagine"
	VariantCustom    VariantKind = "custom"
)

func (v VariantKind) Valid() bool {
	switch v {
	case VariantNone, VariantRefine, VariantExplore, VariantReimagine, VariantCustom:
		return true
	default:
		return false
	}
}

// DesignSystemSource classifies how a portable DESIGN.md system was created.
type DesignSystemSource string

const (
	DesignSourceBuiltin   DesignSystemSource = "builtin"
	DesignSourceMoodboard DesignSystemSource = "moodboard"
	DesignSourceURL       DesignSystemSource = "url"
	DesignSourceManual    DesignSystemSource = "manual"
	DesignSourceImport    DesignSystemSource = "import"
)

func (s DesignSystemSource) Valid() bool {
	switch s {
	case DesignSourceBuiltin, DesignSourceMoodboard, DesignSourceURL, DesignSourceManual, DesignSourceImport:
		return true
	default:
		return false
	}
}

// AnnotationStatus tracks the lifecycle of an element-pinned review annotation.
type AnnotationStatus string

const (
	AnnotationOpen     AnnotationStatus = "open"
	AnnotationQueued   AnnotationStatus = "queued"
	AnnotationResolved AnnotationStatus = "resolved"
)

func (s AnnotationStatus) Valid() bool {
	switch s {
	case AnnotationOpen, AnnotationQueued, AnnotationResolved:
		return true
	default:
		return false
	}
}

// DesignTokens holds structured design tokens aligned with Stitch DesignTheme and OpenDesign tokens.css.
type DesignTokens struct {
	ColorMode    string            `json:"color_mode"`              // "light" | "dark"
	ColorVariant string            `json:"color_variant,omitempty"` // "tonal_spot" | "neutral" | "monochrome" | "vibrant"
	Colors       map[string]string `json:"colors"`                  // bg, surface, surface_alt, ink, ink_muted, line, primary, primary_fg, accent, ok, warn, danger
	Typography   map[string]string `json:"typography"`              // display_font, body_font, mono_font, scale
	Shape        map[string]string `json:"shape"`                   // radius_sm, radius_md, radius_lg, radius_pill
	Spacing      map[string]string `json:"spacing"`                 // unit, density
}

// DesignSystem represents a portable DESIGN.md + tokens.css package.
type DesignSystem struct {
	ID         string             `json:"id"`
	Slug       string             `json:"slug"`
	Name       string             `json:"name"`
	Category   string             `json:"category"`
	Summary    string             `json:"summary"`
	SourceKind DesignSystemSource `json:"source_kind"`
	SourceRef  map[string]any     `json:"source_ref,omitempty"`
	DesignMD   string             `json:"design_md"`
	TokensCSS  string             `json:"tokens_css"`
	Tokens     DesignTokens       `json:"tokens"`
	IsDefault  bool               `json:"is_default"`
	Revision   int64              `json:"revision"`
	CreatedAt  time.Time          `json:"created_at"`
	UpdatedAt  time.Time          `json:"updated_at"`
}

// PrototypeFlowEdge connects a trigger in one screen to a destination screen for Play Mode.
type PrototypeFlowEdge struct {
	ID           string `json:"id"`
	FromScreenID string `json:"from_screen_id"`
	ToScreenID   string `json:"to_screen_id"`
	Trigger      string `json:"trigger,omitempty"` // CSS selector or data-weft-nav key
	Label        string `json:"label,omitempty"`
}

// TweakField defines one live zero-reload slider/color/select/toggle exposed by an artifact.
type TweakField struct {
	Key     string   `json:"key"`
	Label   string   `json:"label"`
	Kind    string   `json:"kind"` // "range" | "color" | "select" | "toggle" | "text"
	CSSVar  string   `json:"css_var,omitempty"`
	Default any      `json:"default"`
	Min     *float64 `json:"min,omitempty"`
	Max     *float64 `json:"max,omitempty"`
	Step    *float64 `json:"step,omitempty"`
	Unit    string   `json:"unit,omitempty"`
	Options []string `json:"options,omitempty"`
}

// CritiqueIssue records a single deterministic or LLM critique finding on a screen.
type CritiqueIssue struct {
	Axis       string `json:"axis"`     // "contrast" | "a11y" | "links" | "security" | "layout" | "brand" | "copy"
	Severity   string `json:"severity"` // "error" | "warn" | "info"
	Selector   string `json:"selector,omitempty"`
	Message    string `json:"message"`
	Suggestion string `json:"suggestion,omitempty"`
}

// CritiqueReport stores the hybrid 5-lens + deterministic quality audit for a screen.
type CritiqueReport struct {
	Mode        string             `json:"mode"` // "deterministic" | "hybrid_llm"
	Composite   float64            `json:"composite"`
	Scores      map[string]float64 `json:"scores"`
	Issues      []CritiqueIssue    `json:"issues"`
	Summary     string             `json:"summary,omitempty"`
	EvaluatedAt time.Time          `json:"evaluated_at"`
}

// Prototype represents an interactive multi-screen prototype, deck, decision room, visual kit, or micro-tool.
type Prototype struct {
	ID               string              `json:"id"`
	Slug             string              `json:"slug"`
	Title            string              `json:"title"`
	Summary          string              `json:"summary"`
	ArtifactKind     ArtifactKind        `json:"artifact_kind"`
	DeviceType       DeviceType          `json:"device_type"`
	DesignSystemID   string              `json:"design_system_id,omitempty"`
	ProjectID        string              `json:"project_id,omitempty"`
	TopicID          string              `json:"topic_id,omitempty"`
	CanvasBoardID    string              `json:"canvas_board_id,omitempty"`
	EntryScreenID    string              `json:"entry_screen_id,omitempty"`
	LinkedAssetIDs   []string            `json:"linked_asset_ids"`
	LinkedPatternIDs []string            `json:"linked_pattern_ids"`
	Flow             []PrototypeFlowEdge `json:"flow"`
	TweaksState      map[string]any      `json:"tweaks_state"`
	AgentID          string              `json:"agent_id"`
	Tags             []string            `json:"tags"`
	ActiveRevision   int64               `json:"active_revision"`
	Screens          []PrototypeScreen   `json:"screens,omitempty"`
	CreatedAt        time.Time           `json:"created_at"`
	UpdatedAt        time.Time           `json:"updated_at"`
	DeletedAt        *time.Time          `json:"deleted_at,omitempty"`
}

// PrototypeScreen is a single screen, slide, artboard, or variant branch inside a Prototype.
type PrototypeScreen struct {
	ID             string          `json:"id"`
	PrototypeID    string          `json:"prototype_id"`
	ParentScreenID string          `json:"parent_screen_id,omitempty"`
	VariantKind    VariantKind     `json:"variant_kind,omitempty"`
	Title          string          `json:"title"`
	Slug           string          `json:"slug"`
	DeviceType     DeviceType      `json:"device_type"`
	Position       float64         `json:"position"`
	X              float64         `json:"x"`
	Y              float64         `json:"y"`
	W              float64         `json:"w"`
	H              float64         `json:"h"`
	HTMLBlobSHA256 string          `json:"html_blob_sha256,omitempty"`
	HTML           string          `json:"html,omitempty"`
	TweaksSchema   []TweakField    `json:"tweaks_schema"`
	States         []string        `json:"states"`
	Critique       *CritiqueReport `json:"critique,omitempty"`
	Revision       int64           `json:"revision"`
	CreatedAt      time.Time       `json:"created_at"`
	UpdatedAt      time.Time       `json:"updated_at"`
}

// PrototypeRevision stores an immutable CAS-backed HTML snapshot of a screen.
type PrototypeRevision struct {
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

// PrototypeAnnotation records an element-pinned review comment on a prototype screen.
type PrototypeAnnotation struct {
	ID                 string           `json:"id"`
	PrototypeID        string           `json:"prototype_id"`
	ScreenID           string           `json:"screen_id"`
	Selector           string           `json:"selector"`
	ElementLabel       string           `json:"element_label"`
	XPct               float64          `json:"x_pct"`
	YPct               float64          `json:"y_pct"`
	Author             string           `json:"author"`
	Body               string           `json:"body"`
	Status             AnnotationStatus `json:"status"`
	ResolvedRevisionID string           `json:"resolved_revision_id,omitempty"`
	CreatedAt          time.Time        `json:"created_at"`
	UpdatedAt          time.Time        `json:"updated_at"`
}

// ScreenRuntimeError records a real JS error or promise rejection captured inside the live preview stage.
type ScreenRuntimeError struct {
	Kind    string `json:"kind"` // "error" | "unhandledrejection"
	Message string `json:"message"`
	Line    int    `json:"line,omitempty"`
	Col     int    `json:"col,omitempty"`
}

// ScreenElementRef pinpoints a DOM element surfaced by live rendered observation.
type ScreenElementRef struct {
	Selector string `json:"selector"`
	Label    string `json:"label,omitempty"`
	Detail   string `json:"detail,omitempty"`
}

// ScreenContrastSample captures computed foreground/background WCAG contrast from the rendered DOM.
type ScreenContrastSample struct {
	Selector   string  `json:"selector"`
	Text       string  `json:"text,omitempty"`
	Foreground string  `json:"foreground"`
	Background string  `json:"background"`
	Ratio      float64 `json:"ratio"`
	PassesAA   bool    `json:"passes_aa"`
}

// ScreenObservation holds a real rendered DOM and runtime telemetry snapshot for a prototype screen.
type ScreenObservation struct {
	Device             string                 `json:"device,omitempty"`
	PreviewState       string                 `json:"preview_state,omitempty"`
	ViewportWidth      int                    `json:"viewport_width"`
	ViewportHeight     int                    `json:"viewport_height"`
	ScrollWidth        int                    `json:"scroll_width"`
	ScrollHeight       int                    `json:"scroll_height"`
	HorizontalOverflow bool                   `json:"horizontal_overflow"`
	OverflowSelectors  []string               `json:"overflow_selectors,omitempty"`
	RuntimeErrors      []ScreenRuntimeError   `json:"runtime_errors,omitempty"`
	BrokenImages       []ScreenElementRef     `json:"broken_images,omitempty"`
	UnlabeledControls  []ScreenElementRef     `json:"unlabeled_controls,omitempty"`
	ContrastSamples    []ScreenContrastSample `json:"contrast_samples,omitempty"`
	NavTargets         []string               `json:"nav_targets,omitempty"`
	Headings           []string               `json:"headings,omitempty"`
	InteractiveCount   int                    `json:"interactive_count"`
	VisibleTextSample  string                 `json:"visible_text_sample,omitempty"`
	ObservedAt         time.Time              `json:"observed_at"`
}

// ScreenStaticSummary summarizes structural properties extracted from screen HTML.
type ScreenStaticSummary struct {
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

// ScreenObservationReport combines static structure, live browser telemetry, critique, and open review pins.
type ScreenObservationReport struct {
	PrototypeID          string                `json:"prototype_id"`
	ScreenID             string                `json:"screen_id"`
	ScreenTitle          string                `json:"screen_title"`
	ScreenSlug           string                `json:"screen_slug"`
	Revision             int64                 `json:"revision"`
	LiveObservation      *ScreenObservation    `json:"live_observation,omitempty"`
	LiveObservationRev   int64                 `json:"live_observation_revision,omitempty"`
	LiveObservationStale bool                  `json:"live_observation_stale,omitempty"`
	StaticSummary        ScreenStaticSummary   `json:"static_summary"`
	Critique             CritiqueReport        `json:"critique"`
	QueuedAnnotations    []PrototypeAnnotation `json:"queued_annotations,omitempty"`
}

// ScreenEditPatch describes a single surgical text replacement inside a screen's HTML.
type ScreenEditPatch struct {
	OldText    string `json:"old_text"`
	NewText    string `json:"new_text"`
	ReplaceAll bool   `json:"replace_all,omitempty"`
}

// ScreenAutoFixResult reports the exact before/after proof of a deterministic self-healing pass.
type ScreenAutoFixResult struct {
	Screen              PrototypeScreen   `json:"screen"`
	Revision            PrototypeRevision `json:"revision"`
	BeforeScore         float64           `json:"before_score"`
	AfterScore          float64           `json:"after_score"`
	BeforeCritique      CritiqueReport    `json:"before_critique"`
	AfterCritique       CritiqueReport    `json:"after_critique"`
	AppliedFixes        []string          `json:"applied_fixes"`
	RemainingIssues     []CritiqueIssue   `json:"remaining_issues"`
	ResolvedAnnotations int64             `json:"resolved_annotations,omitempty"`
}

// ScreenDiffLine represents one unified diff row between two prototype screen revisions.
type ScreenDiffLine struct {
	Kind    string `json:"kind"` // "context" | "add" | "del"
	OldLine int    `json:"old_line,omitempty"`
	NewLine int    `json:"new_line,omitempty"`
	Text    string `json:"text"`
}

// ScreenRevisionDiff captures a compact line-level diff between two revisions of a screen.
type ScreenRevisionDiff struct {
	PrototypeID  string           `json:"prototype_id"`
	ScreenID     string           `json:"screen_id"`
	FromRevNo    int64            `json:"from_revision_no"`
	ToRevNo      int64            `json:"to_revision_no"`
	AddedLines   int              `json:"added_lines"`
	RemovedLines int              `json:"removed_lines"`
	Truncated    bool             `json:"truncated,omitempty"`
	Lines        []ScreenDiffLine `json:"lines"`
}
