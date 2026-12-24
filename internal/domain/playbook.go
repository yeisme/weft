package domain

import "time"

// PlaybookVisibility controls whether a precipitated knowledge card may be included in share packs.
type PlaybookVisibility string

const (
	PlaybookShareable PlaybookVisibility = "shareable"
	PlaybookPrivate   PlaybookVisibility = "private"
)

func (v PlaybookVisibility) Valid() bool {
	return v == PlaybookShareable || v == PlaybookPrivate
}

// PromptCategory classifies reusable prompt recipes.
type PromptCategory string

const (
	PromptCatPrototype PromptCategory = "prototype"
	PromptCatVisual    PromptCategory = "visual"
	PromptCatDeck      PromptCategory = "deck"
	PromptCatCopy      PromptCategory = "copy"
	PromptCatCritique  PromptCategory = "critique"
	PromptCatReverse   PromptCategory = "reverse"
	PromptCatSynthesis PromptCategory = "synthesis"
	PromptCatGeneral   PromptCategory = "general"
)

func (c PromptCategory) Valid() bool {
	switch c {
	case PromptCatPrototype, PromptCatVisual, PromptCatDeck, PromptCatCopy, PromptCatCritique, PromptCatReverse, PromptCatSynthesis, PromptCatGeneral:
		return true
	default:
		return false
	}
}

// PromptSourceKind tracks how a prompt recipe entered the playbook.
type PromptSourceKind string

const (
	PromptSourceBuiltin         PromptSourceKind = "builtin"
	PromptSourceManual          PromptSourceKind = "manual"
	PromptSourceDistilled       PromptSourceKind = "distilled"
	PromptSourceReversePrompt   PromptSourceKind = "reverse_prompt"
	PromptSourcePrototypeWinner PromptSourceKind = "prototype_winner"
)

func (s PromptSourceKind) Valid() bool {
	switch s {
	case PromptSourceBuiltin, PromptSourceManual, PromptSourceDistilled, PromptSourceReversePrompt, PromptSourcePrototypeWinner:
		return true
	default:
		return false
	}
}

// TasteRuleKind categorizes personal designer taste rules.
type TasteRuleKind string

const (
	TastePrefer TasteRuleKind = "prefer"
	TasteAvoid  TasteRuleKind = "avoid"
	TasteCraft  TasteRuleKind = "craft"
)

func (k TasteRuleKind) Valid() bool {
	return k == TastePrefer || k == TasteAvoid || k == TasteCraft
}

// DistillProposalKind enumerates Approve-Before-Apply knowledge distillation proposal types.
type DistillProposalKind string

const (
	DistillPatternCard  DistillProposalKind = "pattern_card"
	DistillPromptRecipe DistillProposalKind = "prompt_recipe"
	DistillTasteRule    DistillProposalKind = "taste_rule"
	DistillTagNormalize DistillProposalKind = "tag_normalize"
	DistillDesignSystem DistillProposalKind = "design_system"
)

func (k DistillProposalKind) Valid() bool {
	switch k {
	case DistillPatternCard, DistillPromptRecipe, DistillTasteRule, DistillTagNormalize, DistillDesignSystem:
		return true
	default:
		return false
	}
}

// DistillStatus tracks review state of an inbox proposal.
type DistillStatus string

const (
	DistillPending   DistillStatus = "pending"
	DistillApproved  DistillStatus = "approved"
	DistillDismissed DistillStatus = "dismissed"
)

func (s DistillStatus) Valid() bool {
	return s == DistillPending || s == DistillApproved || s == DistillDismissed
}

// DesignerTaxonomyNamespaces defines the 6 canonical scoped tag dimensions for designers.
var DesignerTaxonomyNamespaces = []string{
	"feature",
	"pattern",
	"component",
	"style",
	"domain",
	"platform",
}

// PatternCard represents a reusable feature/interaction pattern distilled from assets or prototypes.
type PatternCard struct {
	ID                    string             `json:"id"`
	Slug                  string             `json:"slug"`
	Title                 string             `json:"title"`
	Summary               string             `json:"summary"`
	UserFlow              []string           `json:"user_flow"`
	StatesMatrix          map[string]string  `json:"states_matrix"` // default, loading, empty, error, edge_cases
	LayoutNotesMD         string             `json:"layout_notes_md"`
	Acceptance            []string           `json:"acceptance"`
	SnippetHTMLBlobSHA256 string             `json:"snippet_html_blob_sha256,omitempty"`
	SnippetHTML           string             `json:"snippet_html,omitempty"`
	SourceAssetIDs        []string           `json:"source_asset_ids"`
	SourceScreenID        string             `json:"source_screen_id,omitempty"`
	Tags                  []string           `json:"tags"`
	Rating                int                `json:"rating"`
	UseCount              int64              `json:"use_count"`
	Visibility            PlaybookVisibility `json:"visibility"`
	CreatedAt             time.Time          `json:"created_at"`
	UpdatedAt             time.Time          `json:"updated_at"`
	DeletedAt             *time.Time         `json:"deleted_at,omitempty"`
}

// PromptVariable defines a {{slot}} parameter inside a PromptRecipe.
type PromptVariable struct {
	Name        string   `json:"name"`
	Label       string   `json:"label,omitempty"`
	Default     string   `json:"default,omitempty"`
	Options     []string `json:"options,omitempty"`
	Description string   `json:"description,omitempty"`
}

// PromptRecipe is a SQLite-persisted parameterized prompt with visual proof and negative constraints.
type PromptRecipe struct {
	ID                  string             `json:"id"`
	Slug                string             `json:"slug"`
	Title               string             `json:"title"`
	Summary             string             `json:"summary"`
	Category            PromptCategory     `json:"category"`
	TemplateBody        string             `json:"template_body"`
	Variables           []PromptVariable   `json:"variables"`
	NegativeConstraints string             `json:"negative_constraints,omitempty"`
	TargetSurface       string             `json:"target_surface"`
	ModelHint           string             `json:"model_hint,omitempty"`
	ProofAssetID        string             `json:"proof_asset_id,omitempty"`
	ProofScreenID       string             `json:"proof_screen_id,omitempty"`
	SourceKind          PromptSourceKind   `json:"source_kind"`
	Tags                []string           `json:"tags"`
	Rating              int                `json:"rating"`
	UseCount            int64              `json:"use_count"`
	Visibility          PlaybookVisibility `json:"visibility"`
	LastUsedAt          string             `json:"last_used_at,omitempty"`
	CreatedAt           time.Time          `json:"created_at"`
	UpdatedAt           time.Time          `json:"updated_at"`
	DeletedAt           *time.Time         `json:"deleted_at,omitempty"`
}

// TasteRule captures one explicit designer preference or anti-pattern rule compiled into TASTE.md.
type TasteRule struct {
	ID           string        `json:"id"`
	Kind         TasteRuleKind `json:"kind"`
	Scope        string        `json:"scope"` // "global" | "domain:<v>" | "artifact:<k>" | "design_system:<id>"
	Title        string        `json:"title"`
	RuleText     string        `json:"rule_text"`
	Rationale    string        `json:"rationale,omitempty"`
	EvidenceRefs []string      `json:"evidence_refs"`
	Confidence   float64       `json:"confidence"`
	Enabled      bool          `json:"enabled"`
	PrivateOnly  bool          `json:"private_only"`
	CreatedAt    time.Time     `json:"created_at"`
	UpdatedAt    time.Time     `json:"updated_at"`
}

// DistillInboxItem is a reviewable Approve-Before-Apply knowledge extraction proposal.
type DistillInboxItem struct {
	ID             string              `json:"id"`
	ProposalKind   DistillProposalKind `json:"proposal_kind"`
	TriggerSource  string              `json:"trigger_source"`
	Title          string              `json:"title"`
	Summary        string              `json:"summary"`
	Payload        map[string]any      `json:"payload"`
	SourceRefs     []string            `json:"source_refs"`
	Status         DistillStatus       `json:"status"`
	CommittedRefID string              `json:"committed_ref_id,omitempty"`
	CreatedAt      time.Time           `json:"created_at"`
	UpdatedAt      time.Time           `json:"updated_at"`
}

// TagAlias maps a localized or shorthand alias (e.g. "定价页") to a canonical scoped tag ("feature:pricing").
type TagAlias struct {
	AliasKey     string    `json:"alias_key"`
	CanonicalKey string    `json:"canonical_key"`
	Locale       string    `json:"locale,omitempty"`
	CreatedAt    time.Time `json:"created_at"`
}
