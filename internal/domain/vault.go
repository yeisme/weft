package domain

import (
	"encoding/json"
	"time"
)

// AssetKind classifies the semantic role of a vaulted media asset.
type AssetKind string

const (
	AssetKindReference   AssetKind = "reference"
	AssetKindSlot        AssetKind = "slot"
	AssetKindStyleAnchor AssetKind = "style_anchor"
	AssetKindPose        AssetKind = "pose"
	AssetKindAudioSample AssetKind = "audio_sample"
	AssetKindRender      AssetKind = "render"
)

// Valid reports whether k is a legal Vault asset kind.
func (k AssetKind) Valid() bool {
	switch k {
	case AssetKindReference, AssetKindSlot, AssetKindStyleAnchor, AssetKindPose, AssetKindAudioSample, AssetKindRender:
		return true
	default:
		return false
	}
}

// AssetSlot identifies one of the 9 modular visual asset slots.
type AssetSlot string

const (
	SlotHeadCore         AssetSlot = "head_core"
	SlotBodyCore         AssetSlot = "body_core"
	SlotSurfaceCoat      AssetSlot = "surface_coat"
	SlotWearable         AssetSlot = "wearable"
	SlotAccessory        AssetSlot = "accessory"
	SlotExtensionPart    AssetSlot = "extension_part"
	SlotSemanticObject   AssetSlot = "semantic_object"
	SlotEnvironmentRef   AssetSlot = "environment_ref"
	SlotEnvironmentShell AssetSlot = "environment_shell"
	SlotPreview          AssetSlot = "preview"
)

// Valid reports whether s is empty or one of the 9 supported asset slots.
func (s AssetSlot) Valid() bool {
	switch s {
	case "",
		SlotHeadCore,
		SlotBodyCore,
		SlotSurfaceCoat,
		SlotWearable,
		SlotAccessory,
		SlotExtensionPart,
		SlotSemanticObject,
		SlotEnvironmentShell, SlotEnvironmentRef,
		SlotPreview:
		return true
	default:
		return false
	}
}

// AssetViewID identifies one of the 6 contact-sheet camera angles.
type AssetViewID string

const (
	ViewDetailFront            AssetViewID = "detail_front"
	ViewFrontLeftThreeQuarter  AssetViewID = "front_left_three_quarter"
	ViewLeftProfile            AssetViewID = "left_profile"
	ViewBack                   AssetViewID = "back"
	ViewRightProfile           AssetViewID = "right_profile"
	ViewFrontRightThreeQuarter AssetViewID = "front_right_three_quarter"
)

// Valid reports whether v is empty or one of the 6 legal view identifiers.
func (v AssetViewID) Valid() bool {
	switch v {
	case "",
		ViewDetailFront,
		ViewFrontLeftThreeQuarter,
		ViewLeftProfile,
		ViewBack,
		ViewRightProfile,
		ViewFrontRightThreeQuarter:
		return true
	default:
		return false
	}
}

// AssetRights controls export and sharing eligibility of an asset.
type AssetRights string

const (
	RightsInternal    AssetRights = "internal"
	RightsPublicEval  AssetRights = "public-eval"
	RightsLicensed    AssetRights = "licensed"
	RightsUserPrivate AssetRights = "user-private"
)

// Valid reports whether r is a valid AssetRights value.
func (r AssetRights) Valid() bool {
	switch r {
	case RightsInternal, RightsPublicEval, RightsLicensed, RightsUserPrivate:
		return true
	default:
		return false
	}
}

// AssetSensitivity governs exposure in MCP search and floating Capsule previews.
type AssetSensitivity string

const (
	SensitivityNormal     AssetSensitivity = "normal"
	SensitivityPersonal   AssetSensitivity = "personal"
	SensitivityRestricted AssetSensitivity = "restricted"
)

// Valid reports whether s is a valid AssetSensitivity value.
func (s AssetSensitivity) Valid() bool {
	switch s {
	case SensitivityNormal, SensitivityPersonal, SensitivityRestricted:
		return true
	default:
		return false
	}
}

// QAStatus represents the review state of an asset or render evidence item.
type QAStatus string

const (
	QAPending  QAStatus = "pending"
	QAApproved QAStatus = "approved"
	QARejected QAStatus = "rejected"
)

// Valid reports whether q is a valid QAStatus value.
func (q QAStatus) Valid() bool {
	switch q {
	case QAPending, QAApproved, QARejected:
		return true
	default:
		return false
	}
}

// CollectionKind distinguishes moodboards from subject kits.
type CollectionKind string

const (
	CollectionBoard      CollectionKind = "board"
	CollectionSubjectKit CollectionKind = "subject_kit"
)

// Valid reports whether k is a valid CollectionKind value.
func (k CollectionKind) Valid() bool {
	switch k {
	case CollectionBoard, CollectionSubjectKit:
		return true
	default:
		return false
	}
}

// LinkPurpose defines how a vaulted asset relates to a prompt template.
type LinkPurpose string

const (
	LinkCover            LinkPurpose = "cover"
	LinkExample          LinkPurpose = "example"
	LinkReferenceBinding LinkPurpose = "reference_binding"
	LinkFixtureVisual    LinkPurpose = "fixture_visual"
)

// Valid reports whether p is a valid LinkPurpose value.
func (p LinkPurpose) Valid() bool {
	switch p {
	case LinkCover, LinkExample, LinkReferenceBinding, LinkFixtureVisual:
		return true
	default:
		return false
	}
}

// BlobMeta records content-addressed blob properties and pure-Go media QA results.
type BlobMeta struct {
	MediaKind        string    `json:"media_kind,omitempty"`
	DurationMS       int64     `json:"duration_ms,omitempty"`
	SHA256           string    `json:"sha256"`
	Size             int64     `json:"size"`
	MIME             string    `json:"mime"`
	Width            int       `json:"width,omitempty"`
	Height           int       `json:"height,omitempty"`
	HasAlpha         *bool     `json:"has_alpha,omitempty"`
	AlphaCoverage    *float64  `json:"alpha_coverage,omitempty"`
	EdgeFringeRatio  *float64  `json:"edge_fringe_ratio,omitempty"`
	FakeAlphaSuspect *bool     `json:"fake_alpha_suspect,omitempty"`
	Palette          []string  `json:"palette,omitempty"`
	PHash            *uint64   `json:"phash,omitempty"`
	AnalysisVersion  int       `json:"analysis_version"`
	CreatedAt        time.Time `json:"created_at"`
}

// AssetTag is a namespaced snake_case tag attached to an asset.
type AssetTag struct {
	NS    string `json:"ns"`
	Value string `json:"value"`
}

// Asset represents a Vault asset record backed by an immutable CAS blob.
// SourceLabel holds only non-path provenance labels (e.g. "clipboard", "Finder import").
type Asset struct {
	ID          string           `json:"id"` // "ast_" + ULID
	BlobSHA256  string           `json:"blob_sha256"`
	Blob        *BlobMeta        `json:"blob,omitempty"`
	Kind        AssetKind        `json:"kind"`
	Slot        AssetSlot        `json:"slot,omitempty"`
	ViewID      AssetViewID      `json:"view_id,omitempty"`
	Title       string           `json:"title"`
	Note        string           `json:"note,omitempty"`
	Rights      AssetRights      `json:"rights"`
	Sensitivity AssetSensitivity `json:"sensitivity"`
	QAStatus    QAStatus         `json:"qa_status"`
	SourceLabel string           `json:"source_label,omitempty"`
	Tags        []AssetTag       `json:"tags,omitempty"`
	Revision    int64            `json:"revision"`
	CreatedAt   time.Time        `json:"created_at"`
	UpdatedAt   time.Time        `json:"updated_at"`
	DeletedAt   *time.Time       `json:"deleted_at,omitempty"`
}

// Collection groups assets into either a visual board or a 9-slot subject kit.
type Collection struct {
	ID           string           `json:"id"`
	Kind         CollectionKind   `json:"kind"`
	Name         string           `json:"name"`
	DefaultsJSON json.RawMessage  `json:"defaults_json,omitempty"`
	Items        []CollectionItem `json:"items,omitempty"`
	Revision     int64            `json:"revision"`
	CreatedAt    time.Time        `json:"created_at"`
	UpdatedAt    time.Time        `json:"updated_at"`
}

// CollectionItem places an asset inside a collection using fractional positioning
// and optional inherit/forbid binding rules.
type CollectionItem struct {
	CollectionID string          `json:"collection_id"`
	AssetID      string          `json:"asset_id"`
	Position     float64         `json:"position"`
	BindingRole  string          `json:"binding_role,omitempty"`
	InheritJSON  json.RawMessage `json:"inherit_json,omitempty"`
	ForbidJSON   json.RawMessage `json:"forbid_json,omitempty"`
}

// TemplateAssetLink associates a Vault asset with a versioned promptrepo:// ref
// inside the Vault overlay (never stored in the Git template repository).
type TemplateAssetLink struct {
	ID                   string          `json:"id"`
	AssetID              string          `json:"asset_id"`
	RepoID               string          `json:"repo_id"`
	SolutionRef          string          `json:"solution_ref"`
	Role                 string          `json:"role"`
	Locale               string          `json:"locale"`
	Purpose              LinkPurpose     `json:"purpose"`
	PinnedTemplateDigest string          `json:"pinned_template_digest,omitempty"`
	TemplateDrifted      bool            `json:"template_drifted,omitempty"`
	BindingJSON          json.RawMessage `json:"binding_json,omitempty"`
	CreatedAt            time.Time       `json:"created_at"`
}

// RenderEvidence is an append-only lineage record linking an output asset to
// the exact template digest, contract digest, and redacted variables that
// produced it.
type RenderEvidence struct {
	ID                    string          `json:"id"`
	OutputAssetID         string          `json:"output_asset_id"`
	SolutionRef           string          `json:"solution_ref"`
	Role                  string          `json:"role"`
	Locale                string          `json:"locale"`
	TemplateDigest        string          `json:"template_digest"`
	ContractDigest        string          `json:"contract_digest,omitempty"`
	VariablesRedactedJSON json.RawMessage `json:"variables_redacted_json"`
	VariablesDigest       string          `json:"variables_digest"`
	InputAssetIDs         []string        `json:"input_asset_ids,omitempty"`
	Provider              string          `json:"provider,omitempty"`
	Model                 string          `json:"model,omitempty"`
	Seed                  string          `json:"seed,omitempty"`
	RunID                 string          `json:"run_id,omitempty"`
	ResultID              string          `json:"result_id,omitempty"`
	RegistrySessionRef    string          `json:"registry_session_ref,omitempty"`
	Canonical             bool            `json:"canonical"`
	QAStatus              QAStatus        `json:"qa_status"`
	FailureTags           []string        `json:"failure_tags,omitempty"`
	ParentEvidenceID      string          `json:"parent_evidence_id,omitempty"`
	StaleDigest           bool            `json:"stale_digest,omitempty"`
	CreatedAt             time.Time       `json:"created_at"`
}

// SolutionEvidenceSummary keeps the preferred cover separate from the most recent activity.
type SolutionEvidenceSummary struct {
	SolutionRef         string
	TotalCount          int
	ApprovedCount       int
	LatestOutputAssetID string
	LatestCreatedAt     time.Time
	RecentAssetIDs      []string
}
