package apitypes

import (
	"encoding/json"
	"time"
)

// BlobMetaDTO exposes content-addressed media properties and QA metrics.
type BlobMetaDTO struct {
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
	AnalysisVersion  int       `json:"analysis_version"`
	CreatedAt        time.Time `json:"created_at"`
}

// AssetTagDTO is a namespaced snake_case tag.
type AssetTagDTO struct {
	NS    string `json:"ns"`
	Value string `json:"value"`
}

// AssetDTO represents a Vault asset in /api/v1 responses. Media locations are
// exposed exclusively via opaque relative/capability URLs — never host paths.
type AssetDTO struct {
	ID          string        `json:"id"`
	BlobSHA256  string        `json:"blob_sha256"`
	Blob        *BlobMetaDTO  `json:"blob,omitempty"`
	Kind        string        `json:"kind"`
	Slot        string        `json:"slot,omitempty"`
	ViewID      string        `json:"view_id,omitempty"`
	Title       string        `json:"title"`
	Note        string        `json:"note,omitempty"`
	Rights      string        `json:"rights"`
	Sensitivity string        `json:"sensitivity"`
	QAStatus    string        `json:"qa_status"`
	SourceLabel string        `json:"source_label,omitempty"`
	Tags        []AssetTagDTO `json:"tags,omitempty"`
	ThumbURL    string        `json:"thumb_url,omitempty"`
	PreviewURL  string        `json:"preview_url,omitempty"`
	MediaURL    string        `json:"media_url,omitempty"`
	Revision    int64         `json:"revision"`
	ETag        string        `json:"etag"`
	CreatedAt   time.Time     `json:"created_at"`
	UpdatedAt   time.Time     `json:"updated_at"`
}

// ListAssetsResponse is returned by GET /api/v1/vault/assets.
type ListAssetsResponse struct {
	Items      []AssetDTO `json:"items"`
	Total      int        `json:"total"`
	NextCursor string     `json:"next_cursor,omitempty"`
}

// IngestAssetResponse is returned by POST /api/v1/vault/assets:ingest.
type IngestAssetResponse struct {
	Asset      AssetDTO `json:"asset"`
	DedupeHit  bool     `json:"dedupe_hit"`
	AnalyzeJob *JobDTO  `json:"analyze_job,omitempty"`
}

// UpdateAssetRequest is the body for PATCH /api/v1/vault/assets/{id} (requires If-Match).
type UpdateAssetRequest struct {
	Title       *string       `json:"title,omitempty"`
	Note        *string       `json:"note,omitempty"`
	Kind        *string       `json:"kind,omitempty"`
	Slot        *string       `json:"slot,omitempty"`
	ViewID      *string       `json:"view_id,omitempty"`
	Rights      *string       `json:"rights,omitempty"`
	Sensitivity *string       `json:"sensitivity,omitempty"`
	QAStatus    *string       `json:"qa_status,omitempty"`
	Tags        []AssetTagDTO `json:"tags,omitempty"`
}

// CollectionItemDTO places an asset inside a board or subject_kit.
type CollectionItemDTO struct {
	CollectionID string          `json:"collection_id"`
	AssetID      string          `json:"asset_id"`
	Position     float64         `json:"position"`
	BindingRole  string          `json:"binding_role,omitempty"`
	InheritJSON  json.RawMessage `json:"inherit_json,omitempty"`
	ForbidJSON   json.RawMessage `json:"forbid_json,omitempty"`
}

// CollectionDTO represents a Vault board or subject_kit.
type CollectionDTO struct {
	ID           string              `json:"id"`
	Kind         string              `json:"kind"`
	Name         string              `json:"name"`
	DefaultsJSON json.RawMessage     `json:"defaults_json,omitempty"`
	Items        []CollectionItemDTO `json:"items"`
	Revision     int64               `json:"revision"`
	ETag         string              `json:"etag"`
	CreatedAt    time.Time           `json:"created_at"`
	UpdatedAt    time.Time           `json:"updated_at"`
}

// ListCollectionsResponse is returned by GET /api/v1/vault/collections.
type ListCollectionsResponse struct {
	Items []CollectionDTO `json:"items"`
}

// CreateCollectionRequest is the body for POST /api/v1/vault/collections.
type CreateCollectionRequest struct {
	Kind         string          `json:"kind"`
	Name         string          `json:"name"`
	DefaultsJSON json.RawMessage `json:"defaults_json,omitempty"`
}

// UpsertCollectionItemRequest is the body for PUT /api/v1/vault/collections/{id}/items.
type UpsertCollectionItemRequest struct {
	AssetID     string          `json:"asset_id"`
	Position    float64         `json:"position"`
	BindingRole string          `json:"binding_role,omitempty"`
	InheritJSON json.RawMessage `json:"inherit_json,omitempty"`
	ForbidJSON  json.RawMessage `json:"forbid_json,omitempty"`
}

// TemplateAssetLinkDTO links a vaulted asset to a versioned promptrepo:// ref.
type TemplateAssetLinkDTO struct {
	ID                   string          `json:"id"`
	AssetID              string          `json:"asset_id"`
	RepoID               string          `json:"repo_id"`
	SolutionRef          string          `json:"solution_ref"`
	Role                 string          `json:"role"`
	Locale               string          `json:"locale"`
	Purpose              string          `json:"purpose"`
	PinnedTemplateDigest string          `json:"pinned_template_digest,omitempty"`
	TemplateDrifted      bool            `json:"template_drifted,omitempty"`
	BindingJSON          json.RawMessage `json:"binding_json,omitempty"`
	CreatedAt            time.Time       `json:"created_at"`
}

// CreateTemplateAssetLinkRequest is the body for POST /api/v1/vault/links.
type CreateTemplateAssetLinkRequest struct {
	AssetID              string          `json:"asset_id"`
	RepoID               string          `json:"repo_id"`
	SolutionRef          string          `json:"solution_ref"`
	Role                 string          `json:"role,omitempty"`
	Locale               string          `json:"locale,omitempty"`
	Purpose              string          `json:"purpose"`
	PinnedTemplateDigest string          `json:"pinned_template_digest,omitempty"`
	BindingJSON          json.RawMessage `json:"binding_json,omitempty"`
}

// ListTemplateAssetLinksResponse is returned by GET /api/v1/vault/links.
type ListTemplateAssetLinksResponse struct {
	Items []TemplateAssetLinkDTO `json:"items"`
}

// RenderEvidenceDTO is an immutable render lineage record.
type RenderEvidenceDTO struct {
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
	QAStatus              string          `json:"qa_status"`
	FailureTags           []string        `json:"failure_tags,omitempty"`
	ParentEvidenceID      string          `json:"parent_evidence_id,omitempty"`
	StaleDigest           bool            `json:"stale_digest,omitempty"`
	CreatedAt             time.Time       `json:"created_at"`
}

// RecordEvidenceRequest is the append-only body for POST /api/v1/vault/evidence.
type RecordEvidenceRequest struct {
	OutputAssetID      string         `json:"output_asset_id"`
	SolutionRef        string         `json:"solution_ref"`
	Role               string         `json:"role"`
	Locale             string         `json:"locale"`
	TemplateDigest     string         `json:"template_digest"`
	ContractDigest     string         `json:"contract_digest,omitempty"`
	Variables          map[string]any `json:"variables"`
	InputAssetIDs      []string       `json:"input_asset_ids,omitempty"`
	Provider           string         `json:"provider,omitempty"`
	Model              string         `json:"model,omitempty"`
	Seed               string         `json:"seed,omitempty"`
	RunID              string         `json:"run_id,omitempty"`
	ResultID           string         `json:"result_id,omitempty"`
	RegistrySessionRef string         `json:"registry_session_ref,omitempty"`
	Canonical          bool           `json:"canonical,omitempty"`
	QAStatus           string         `json:"qa_status,omitempty"`
	FailureTags        []string       `json:"failure_tags,omitempty"`
	ParentEvidenceID   string         `json:"parent_evidence_id,omitempty"`
	ForceStale         bool           `json:"force_stale,omitempty"`
}

// ListEvidenceResponse is returned by GET /api/v1/vault/evidence.
type ListEvidenceResponse struct {
	Items []RenderEvidenceDTO `json:"items"`
}

type BatchAssetErrorDTO struct {
	AssetID string `json:"asset_id"`
	Code    string `json:"code"`
	Message string `json:"message"`
}

type BatchAssetsRequest struct {
	AssetIDs          []string      `json:"asset_ids"`
	QAStatus          *string       `json:"qa_status,omitempty"`
	AddTags           []AssetTagDTO `json:"add_tags,omitempty"`
	RemoveTags        []AssetTagDTO `json:"remove_tags,omitempty"`
	AddToCollectionID string        `json:"add_to_collection_id,omitempty"`
	Delete            bool          `json:"delete,omitempty"`
}

type BatchAssetsResponse struct {
	UpdatedIDs []string             `json:"updated_ids"`
	DeletedIDs []string             `json:"deleted_ids"`
	Failed     []BatchAssetErrorDTO `json:"failed"`
}

type SeedSamplesResponse struct {
	CreatedAssets []AssetDTO     `json:"created_assets"`
	ReusedCount   int            `json:"reused_count"`
	Collection    *CollectionDTO `json:"collection"`
}

type UpdateCollectionRequest struct {
	Name         *string         `json:"name,omitempty"`
	Kind         *string         `json:"kind,omitempty"`
	DefaultsJSON json.RawMessage `json:"defaults_json,omitempty"`
}

type VaultQACountsDTO struct {
	Approved int `json:"approved"`
	Pending  int `json:"pending"`
	Rejected int `json:"rejected"`
}

type VaultAspectCountsDTO struct {
	Square    int `json:"square"`
	Landscape int `json:"landscape"`
	Wide      int `json:"wide"`
	Portrait  int `json:"portrait"`
}

type VaultAlphaCountsDTO struct {
	RGBA   int `json:"rgba"`
	Opaque int `json:"opaque"`
	Fake   int `json:"fake"`
}

type VaultFacetsResponse struct {
	Total     int                  `json:"total"`
	ByQA      VaultQACountsDTO     `json:"by_qa"`
	BySlot    []FacetBucketDTO     `json:"by_slot"`
	ByAspect  VaultAspectCountsDTO `json:"by_aspect"`
	ByAlpha   VaultAlphaCountsDTO  `json:"by_alpha"`
	TopColors []string             `json:"top_colors"`
	Tags      []FacetBucketDTO     `json:"tags"`
}

type SolutionEvidenceSummaryDTO struct {
	SolutionRef         string    `json:"solution_ref"`
	TotalCount          int       `json:"total_count"`
	ApprovedCount       int       `json:"approved_count"`
	LatestOutputAssetID string    `json:"latest_output_asset_id"`
	LatestCreatedAt     time.Time `json:"latest_created_at"`
	RecentAssetIDs      []string  `json:"recent_asset_ids"`
}

type EvidenceSummaryResponse struct {
	Items []SolutionEvidenceSummaryDTO `json:"items"`
}
