package apitypes

import (
	"encoding/json"
	"time"
)

// BlobMetaDTO exposes content-addressed media properties and analysis metrics.
type BlobMetaDTO struct {
	SHA256           string    `json:"sha256"`
	Size             int64     `json:"size"`
	MIME             string    `json:"mime"`
	MediaKind        string    `json:"media_kind,omitempty"`
	Width            int       `json:"width,omitempty"`
	Height           int       `json:"height,omitempty"`
	DurationMS       int64     `json:"duration_ms,omitempty"`
	HasAlpha         *bool     `json:"has_alpha,omitempty"`
	AlphaCoverage    *float64  `json:"alpha_coverage,omitempty"`
	EdgeFringeRatio  *float64  `json:"edge_fringe_ratio,omitempty"`
	FakeAlphaSuspect *bool     `json:"fake_alpha_suspect,omitempty"`
	Palette          []string  `json:"palette,omitempty"`
	AnalysisVersion  int       `json:"analysis_version"`
	CreatedAt        time.Time `json:"created_at"`

	// Format and Family come from the one format list (internal/vault/format). Preview is pending, ready, client or none.
	Format        string          `json:"format,omitempty"`
	Family        string          `json:"family,omitempty"`
	Preview       string          `json:"preview,omitempty"`
	PreviewWidth  int             `json:"preview_width,omitempty"`
	PreviewHeight int             `json:"preview_height,omitempty"`
	PreviewNote   string          `json:"preview_note,omitempty"`
	HasText       bool            `json:"has_text,omitempty"`
	Facts         json.RawMessage `json:"facts,omitempty"` // domain.BlobFacts, passed through as stored
}

// AssetTagDTO is a flat (ns="tag") or namespaced tag attached to an asset.
type AssetTagDTO struct {
	NS    string `json:"ns"`
	Value string `json:"value"`
}

// FlexTagList accepts either ["ai", "site:github"] or [{"ns":"tag","value":"ai"}]
// in JSON request bodies while serializing canonically as []string.
type FlexTagList []string

func (f *FlexTagList) UnmarshalJSON(data []byte) error {
	var strs []string
	if err := json.Unmarshal(data, &strs); err == nil {
		*f = strs
		return nil
	}
	var objs []AssetTagDTO
	if err := json.Unmarshal(data, &objs); err != nil {
		return err
	}
	out := make([]string, 0, len(objs))
	for _, t := range objs {
		if t.NS == "" || t.NS == "tag" {
			out = append(out, t.Value)
		} else {
			out = append(out, t.NS+":"+t.Value)
		}
	}
	*f = out
	return nil
}

// AssetDTO is the canonical creator asset representation across HTTP, CLI & MCP.
type AssetDTO struct {
	ID            string        `json:"id"`
	BlobSHA256    string        `json:"blob_sha256"`
	Title         string        `json:"title"`
	Note          string        `json:"note,omitempty"`
	Summary       string        `json:"summary,omitempty"`
	Excerpt       string        `json:"excerpt,omitempty"`
	Language      string        `json:"language,omitempty"`
	Stage         string        `json:"stage"`
	Rating        int           `json:"rating"`
	SourceType    string        `json:"source_type"`
	SourceURL     string        `json:"source_url,omitempty"`
	SourceLabel   string        `json:"source_label,omitempty"`
	Rights        string        `json:"rights"`
	Sensitivity   string        `json:"sensitivity"`
	QAStatus      string        `json:"qa_status"`
	Tags          []AssetTagDTO `json:"tags"`
	CollectionIDs []string      `json:"collection_ids"`
	ProjectIDs    []string      `json:"project_ids"`
	Blob          *BlobMetaDTO  `json:"blob,omitempty"`
	OriginalName  string        `json:"original_name,omitempty"`
	ContentURL    string        `json:"content_url"`
	ThumbURL      string        `json:"thumb_url"`
	PreviewURL    string        `json:"preview_url"`
	// DisplayURL is the largest version a browser can show or play: the original when it can, a derived copy when it cannot.
	// Empty when there is neither.
	DisplayURL string     `json:"display_url,omitempty"`
	Revision   int64      `json:"revision"`
	ETag       string     `json:"etag,omitempty"`
	CreatedAt  time.Time  `json:"created_at"`
	UpdatedAt  time.Time  `json:"updated_at"`
	LastUsedAt *time.Time `json:"last_used_at,omitempty"`
}

// QueryTokenDTO describes one parsed SOOTY query syntax token for UI chips.
type QueryTokenDTO struct {
	Raw     string `json:"raw"`
	Field   string `json:"field"`
	Value   string `json:"value"`
	Negated bool   `json:"negated"`
}

// ListAssetsResponse is returned by GET /api/v1/vault/assets.
type ListAssetsResponse struct {
	Items        []AssetDTO      `json:"items"`
	Total        int             `json:"total"`
	NextCursor   string          `json:"next_cursor,omitempty"`
	QueryMS      float64         `json:"query_ms"`
	ParsedTokens []QueryTokenDTO `json:"parsed_tokens"`
}

// IngestAssetResponse is returned by POST /api/v1/vault/assets:ingest.
type IngestAssetResponse struct {
	Asset        AssetDTO `json:"asset"`
	Deduplicated bool     `json:"deduplicated"`
}

// UpdateAssetRequest is the body for PATCH /api/v1/vault/assets/{id}.
type UpdateAssetRequest struct {
	Title       *string      `json:"title,omitempty"`
	Note        *string      `json:"note,omitempty"`
	Summary     *string      `json:"summary,omitempty"`
	Stage       *string      `json:"stage,omitempty"`
	Rating      *int         `json:"rating,omitempty"`
	SourceURL   *string      `json:"source_url,omitempty"`
	Language    *string      `json:"language,omitempty"`
	QAStatus    *string      `json:"qa_status,omitempty"`
	Rights      *string      `json:"rights,omitempty"`
	Sensitivity *string      `json:"sensitivity,omitempty"`
	Tags        *FlexTagList `json:"tags,omitempty"`
	TouchUsed   bool         `json:"touch_used,omitempty"`
}

// BatchAssetsRequest is the body for POST /api/v1/vault/assets:batch.
type BatchAssetsRequest struct {
	AssetIDs           []string    `json:"asset_ids"`
	Stage              *string     `json:"stage,omitempty"`
	Rating             *int        `json:"rating,omitempty"`
	QAStatus           *string     `json:"qa_status,omitempty"`
	AddTags            FlexTagList `json:"add_tags,omitempty"`
	RemoveTags         FlexTagList `json:"remove_tags,omitempty"`
	AddCollectionID    string      `json:"add_collection_id,omitempty"`
	RemoveCollectionID string      `json:"remove_collection_id,omitempty"`
	Delete             bool        `json:"delete,omitempty"`
}

// BatchAssetsResponse is returned by POST /api/v1/vault/assets:batch.
type BatchAssetsResponse struct {
	Updated  int    `json:"updated"`
	Deleted  int    `json:"deleted"`
	ChangeID string `json:"change_id,omitempty"`
}

// AssetAutoTagRequest is the body for POST /api/v1/vault/assets/{id}:auto-tag.
type AssetAutoTagRequest struct {
	Apply      bool   `json:"apply,omitempty"`
	UseLLM     bool   `json:"use_llm,omitempty"`
	ProviderID string `json:"provider_id,omitempty"`
}

// AssetAutoTagResponse is returned by POST /api/v1/vault/assets/{id}:auto-tag.
type AssetAutoTagResponse struct {
	AssetID          string    `json:"asset_id"`
	SuggestedTags    []string  `json:"suggested_tags"`
	SuggestedSummary string    `json:"suggested_summary"`
	Mode             string    `json:"mode"` // "local" | "live_llm"
	Applied          bool      `json:"applied"`
	Asset            *AssetDTO `json:"asset,omitempty"`
}

// AssetSummarizeRequest is the body for POST /api/v1/vault/assets/{id}:summarize.
type AssetSummarizeRequest struct {
	Apply      bool   `json:"apply,omitempty"`
	ProviderID string `json:"provider_id,omitempty"`
}

// AssetSummarizeResponse is returned by POST /api/v1/vault/assets/{id}:summarize.
type AssetSummarizeResponse struct {
	AssetID string    `json:"asset_id"`
	Summary string    `json:"summary"`
	Mode    string    `json:"mode"` // "local" | "live_llm"
	Applied bool      `json:"applied"`
	Asset   *AssetDTO `json:"asset,omitempty"`
}

// VaultFacetsResponse is served O(1) from the in-memory bitset index.
type VaultFacetsResponse struct {
	Total             int              `json:"total"`
	UntaggedCount     int              `json:"untagged_count"`
	UnfiledCount      int              `json:"unfiled_count"`
	ByStage           map[string]int   `json:"by_stage"`
	ByMediaKind       map[string]int   `json:"by_media_kind"`
	BySourceType      map[string]int   `json:"by_source_type"`
	ByAspect          map[string]int   `json:"by_aspect"`
	ByQA              map[string]int   `json:"by_qa"`
	Tags              []FacetBucketDTO `json:"tags"`
	TopColors         []string         `json:"top_colors"`
	SmartFolderCounts map[string]int   `json:"smart_folder_counts"`
	TrashCount        int              `json:"trash_count"` // what lies in the trash on its own
}

// CollectionItemDTO places an asset inside a manual folder.
type CollectionItemDTO struct {
	AssetID  string  `json:"asset_id"`
	Position float64 `json:"position"`
}

// CollectionDTO represents a manual Folder or live SOOTY Smart Folder.
type CollectionDTO struct {
	ID              string              `json:"id"`
	Kind            string              `json:"kind"` // "folder" | "smart" | "board"
	Name            string              `json:"name"`
	ParentID        string              `json:"parent_id,omitempty"`
	QueryExpr       string              `json:"query_expr,omitempty"`
	Icon            string              `json:"icon,omitempty"`
	Color           string              `json:"color,omitempty"`
	Note            string              `json:"note,omitempty"`
	Position        float64             `json:"position"` // among its siblings
	Pinned          bool                `json:"pinned"`
	PinPosition     float64             `json:"pin_position,omitempty"`
	ItemCount       int                 `json:"item_count"` // assets in use that lie directly in it
	DeepCount       int                 `json:"deep_count"` // the same for it and everything below, each asset once
	PreviewAssetIDs []string            `json:"preview_asset_ids,omitempty"`
	Items           []CollectionItemDTO `json:"items"`
	Revision        int64               `json:"revision"`
	CreatedAt       time.Time           `json:"created_at"`
	UpdatedAt       time.Time           `json:"updated_at"`
}

// ListCollectionsResponse is returned by GET /api/v1/vault/collections.
type ListCollectionsResponse struct {
	Items []CollectionDTO `json:"items"`
}

// CreateCollectionRequest is the body for POST /api/v1/vault/collections.
type CreateCollectionRequest struct {
	Name      string `json:"name"`
	Kind      string `json:"kind"`
	ParentID  string `json:"parent_id,omitempty"`
	QueryExpr string `json:"query_expr,omitempty"`
	Icon      string `json:"icon,omitempty"`
	Color     string `json:"color,omitempty"`
}

// UpdateCollectionRequest is the body for PATCH /api/v1/vault/collections/{id}.
type UpdateCollectionRequest struct {
	Name      *string `json:"name,omitempty"`
	ParentID  *string `json:"parent_id,omitempty"`
	QueryExpr *string `json:"query_expr,omitempty"`
	Icon      *string `json:"icon,omitempty"`
	Color     *string `json:"color,omitempty"`
	Note      *string `json:"note,omitempty"`
}

// UpsertCollectionItemRequest is the body for POST/PUT /api/v1/vault/collections/{id}/items.
type UpsertCollectionItemRequest struct {
	AssetID  string  `json:"asset_id"`
	Position float64 `json:"position,omitempty"`
}
