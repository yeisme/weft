package apitypes

import "time"

type PatternCardDTO struct {
	SourcePrototypeID     string            `json:"source_prototype_id,omitempty"`
	Builtin               bool              `json:"builtin"`
	Modified              bool              `json:"modified"`
	ID                    string            `json:"id"`
	Slug                  string            `json:"slug"`
	Title                 string            `json:"title"`
	Summary               string            `json:"summary"`
	UserFlow              []string          `json:"user_flow"`
	StatesMatrix          map[string]string `json:"states_matrix"`
	LayoutNotesMD         string            `json:"layout_notes_md"`
	Acceptance            []string          `json:"acceptance"`
	SnippetHTMLBlobSHA256 string            `json:"snippet_html_blob_sha256,omitempty"`
	SnippetHTML           string            `json:"snippet_html,omitempty"`
	SourceAssetIDs        []string          `json:"source_asset_ids"`
	SourceScreenID        string            `json:"source_screen_id,omitempty"`
	Tags                  []string          `json:"tags"`
	Rating                int               `json:"rating"`
	UseCount              int64             `json:"use_count"`
	Visibility            string            `json:"visibility"`
	CreatedAt             time.Time         `json:"created_at"`
	UpdatedAt             time.Time         `json:"updated_at"`
}

type CreatePatternCardRequest struct {
	Title          string            `json:"title"`
	Slug           string            `json:"slug,omitempty"`
	Summary        string            `json:"summary,omitempty"`
	UserFlow       []string          `json:"user_flow,omitempty"`
	StatesMatrix   map[string]string `json:"states_matrix,omitempty"`
	LayoutNotesMD  string            `json:"layout_notes_md,omitempty"`
	Acceptance     []string          `json:"acceptance,omitempty"`
	SnippetHTML    string            `json:"snippet_html,omitempty"`
	SourceAssetIDs []string          `json:"source_asset_ids,omitempty"`
	SourceScreenID string            `json:"source_screen_id,omitempty"`
	Tags           []string          `json:"tags,omitempty"`
	Rating         int               `json:"rating,omitempty"`
	Visibility     string            `json:"visibility,omitempty"`
}

type UpdatePatternCardRequest struct {
	SourceAssetIDs []string          `json:"source_asset_ids,omitempty"`
	Title          *string           `json:"title,omitempty"`
	Summary        *string           `json:"summary,omitempty"`
	UserFlow       []string          `json:"user_flow,omitempty"`
	StatesMatrix   map[string]string `json:"states_matrix,omitempty"`
	LayoutNotesMD  *string           `json:"layout_notes_md,omitempty"`
	Acceptance     []string          `json:"acceptance,omitempty"`
	SnippetHTML    *string           `json:"snippet_html,omitempty"`
	Tags           []string          `json:"tags,omitempty"`
	Rating         *int              `json:"rating,omitempty"`
	Visibility     *string           `json:"visibility,omitempty"`
}

type PromptVariableDTO struct {
	Name        string   `json:"name"`
	Label       string   `json:"label,omitempty"`
	Default     string   `json:"default,omitempty"`
	Options     []string `json:"options,omitempty"`
	Description string   `json:"description,omitempty"`
}

type PromptRecipeDTO struct {
	Builtin             bool                `json:"builtin"`
	Modified            bool                `json:"modified"`
	ID                  string              `json:"id"`
	Slug                string              `json:"slug"`
	Title               string              `json:"title"`
	Summary             string              `json:"summary"`
	Category            string              `json:"category"`
	TemplateBody        string              `json:"template_body"`
	Variables           []PromptVariableDTO `json:"variables"`
	NegativeConstraints string              `json:"negative_constraints,omitempty"`
	TargetSurface       string              `json:"target_surface"`
	ModelHint           string              `json:"model_hint,omitempty"`
	ProofAssetID        string              `json:"proof_asset_id,omitempty"`
	ProofScreenID       string              `json:"proof_screen_id,omitempty"`
	SourceKind          string              `json:"source_kind"`
	Tags                []string            `json:"tags"`
	Rating              int                 `json:"rating"`
	UseCount            int64               `json:"use_count"`
	Visibility          string              `json:"visibility"`
	LastUsedAt          string              `json:"last_used_at,omitempty"`
	CreatedAt           time.Time           `json:"created_at"`
	UpdatedAt           time.Time           `json:"updated_at"`
}

type CreatePromptRecipeRequest struct {
	Title               string              `json:"title"`
	Slug                string              `json:"slug,omitempty"`
	Summary             string              `json:"summary,omitempty"`
	Category            string              `json:"category,omitempty"`
	TemplateBody        string              `json:"template_body"`
	Variables           []PromptVariableDTO `json:"variables,omitempty"`
	NegativeConstraints string              `json:"negative_constraints,omitempty"`
	TargetSurface       string              `json:"target_surface,omitempty"`
	ModelHint           string              `json:"model_hint,omitempty"`
	ProofAssetID        string              `json:"proof_asset_id,omitempty"`
	ProofScreenID       string              `json:"proof_screen_id,omitempty"`
	SourceKind          string              `json:"source_kind,omitempty"`
	Tags                []string            `json:"tags,omitempty"`
	Rating              int                 `json:"rating,omitempty"`
	Visibility          string              `json:"visibility,omitempty"`
}

type UpdatePromptRecipeRequest struct {
	Title               *string             `json:"title,omitempty"`
	Summary             *string             `json:"summary,omitempty"`
	Category            *string             `json:"category,omitempty"`
	TemplateBody        *string             `json:"template_body,omitempty"`
	Variables           []PromptVariableDTO `json:"variables,omitempty"`
	NegativeConstraints *string             `json:"negative_constraints,omitempty"`
	TargetSurface       *string             `json:"target_surface,omitempty"`
	ModelHint           *string             `json:"model_hint,omitempty"`
	ProofAssetID        *string             `json:"proof_asset_id,omitempty"`
	ProofScreenID       *string             `json:"proof_screen_id,omitempty"`
	Tags                []string            `json:"tags,omitempty"`
	Rating              *int                `json:"rating,omitempty"`
	Visibility          *string             `json:"visibility,omitempty"`
}

type RenderPromptRecipeRequest struct {
	Values map[string]string `json:"values,omitempty"`
}

type RenderPromptRecipeResponse struct {
	RecipeID string            `json:"recipe_id"`
	Rendered string            `json:"rendered"`
	UsedVars map[string]string `json:"used_vars"`
	UseCount int64             `json:"use_count"`
}

type TasteRuleDTO struct {
	Builtin      bool      `json:"builtin"`
	Modified     bool      `json:"modified"`
	ID           string    `json:"id"`
	Kind         string    `json:"kind"`
	Scope        string    `json:"scope"`
	Title        string    `json:"title"`
	RuleText     string    `json:"rule_text"`
	Rationale    string    `json:"rationale,omitempty"`
	EvidenceRefs []string  `json:"evidence_refs"`
	Confidence   float64   `json:"confidence"`
	Enabled      bool      `json:"enabled"`
	PrivateOnly  bool      `json:"private_only"`
	CreatedAt    time.Time `json:"created_at"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type CreateTasteRuleRequest struct {
	Kind         string   `json:"kind"`
	Scope        string   `json:"scope,omitempty"`
	Title        string   `json:"title"`
	RuleText     string   `json:"rule_text"`
	Rationale    string   `json:"rationale,omitempty"`
	EvidenceRefs []string `json:"evidence_refs,omitempty"`
	Confidence   float64  `json:"confidence,omitempty"`
	Enabled      *bool    `json:"enabled,omitempty"`
	PrivateOnly  *bool    `json:"private_only,omitempty"`
}

type UpdateTasteRuleRequest struct {
	Kind        *string `json:"kind,omitempty"`
	Scope       *string `json:"scope,omitempty"`
	Title       *string `json:"title,omitempty"`
	RuleText    *string `json:"rule_text,omitempty"`
	Rationale   *string `json:"rationale,omitempty"`
	Enabled     *bool   `json:"enabled,omitempty"`
	PrivateOnly *bool   `json:"private_only,omitempty"`
}

type DistillInboxItemDTO struct {
	ID             string         `json:"id"`
	ProposalKind   string         `json:"proposal_kind"`
	TriggerSource  string         `json:"trigger_source"`
	Title          string         `json:"title"`
	Summary        string         `json:"summary"`
	Payload        map[string]any `json:"payload"`
	SourceRefs     []string       `json:"source_refs"`
	Status         string         `json:"status"`
	CommittedRefID string         `json:"committed_ref_id,omitempty"`
	CreatedAt      time.Time      `json:"created_at"`
	UpdatedAt      time.Time      `json:"updated_at"`
}

type DistillRequest struct {
	AssetIDs      []string `json:"asset_ids,omitempty"`
	PrototypeID   string   `json:"prototype_id,omitempty"`
	ScreenID      string   `json:"screen_id,omitempty"`
	Query         string   `json:"query,omitempty"`
	Kinds         []string `json:"kinds,omitempty"` // pattern_card | prompt_recipe | taste_rule | tag_normalize
	TriggerSource string   `json:"trigger_source,omitempty"`
	Locale        string   `json:"locale,omitempty"`
}

type ReversePromptRequest struct {
	AssetID      string `json:"asset_id,omitempty"`
	PrototypeID  string `json:"prototype_id,omitempty"`
	ScreenID     string `json:"screen_id,omitempty"`
	CommitDirect bool   `json:"commit_direct,omitempty"`
	Locale       string `json:"locale,omitempty"`
}

type SynthesizePlaybookRequest struct {
	Title       string   `json:"title,omitempty"`
	Tag         string   `json:"tag,omitempty"`
	TopicID     string   `json:"topic_id,omitempty"`
	Query       string   `json:"query,omitempty"`
	AssetIDs    []string `json:"asset_ids,omitempty"`
	SaveAsBuild bool     `json:"save_as_build,omitempty"`
	Locale      string   `json:"locale,omitempty"`
}

type SynthesizePlaybookResponse struct {
	Title        string                `json:"title"`
	Markdown     string                `json:"markdown"`
	AssetCount   int                   `json:"asset_count"`
	PatternCount int                   `json:"pattern_count"`
	ProjectID    string                `json:"project_id,omitempty"`
	InboxItems   []DistillInboxItemDTO `json:"inbox_items,omitempty"`
}

type TagAliasDTO struct {
	AliasKey     string    `json:"alias_key"`
	CanonicalKey string    `json:"canonical_key"`
	Locale       string    `json:"locale,omitempty"`
	CreatedAt    time.Time `json:"created_at"`
}

type UpsertTagAliasRequest struct {
	AliasKey     string `json:"alias_key"`
	CanonicalKey string `json:"canonical_key"`
	Locale       string `json:"locale,omitempty"`
}

type TaxonomyOverviewResponse struct {
	Namespaces []string      `json:"namespaces"`
	Aliases    []TagAliasDTO `json:"aliases"`
}
