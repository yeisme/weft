package apitypes

// --- M14 Spatial Canvas Power Endpoint DTOs ---

type AutoLayoutCanvasBoardResponse struct {
	BoardID string          `json:"board_id"`
	Nodes   []CanvasNodeDTO `json:"nodes"`
	Edges   []CanvasEdgeDTO `json:"edges"`
	Updated int             `json:"updated"`
}

type ExportCanvasMarkdownResponse struct {
	BoardID   string `json:"board_id"`
	Title     string `json:"title"`
	Markdown  string `json:"markdown"`
	NodeCount int    `json:"node_count"`
}

type ExportCanvasProjectRequest struct {
	Title string `json:"title,omitempty"`
	Stage string `json:"stage,omitempty"`
}

type ExportCanvasProjectResponse struct {
	Project          CreatorProjectDTO `json:"project"`
	LinkedAssetCount int               `json:"linked_asset_count"`
	Markdown         string            `json:"markdown"`
}

type HydrateTopicCanvasRequest struct {
	TopicID string `json:"topic_id"`
	Locale  string `json:"locale,omitempty"`
}

type HydrateTopicCanvasResponse struct {
	BoardID      string          `json:"board_id"`
	Nodes        []CanvasNodeDTO `json:"nodes"`
	Edges        []CanvasEdgeDTO `json:"edges"`
	CreatedCount int             `json:"created_count"`
}

// --- M14 Perceptual & Tag Visual Similarity DTOs ---

type SimilarAssetItemDTO struct {
	Asset           AssetDTO `json:"asset"`
	SimilarityScore float64  `json:"similarity_score"`
	Reason          string   `json:"reason"` // visual_phash | shared_tags | same_kind_palette
}

type SimilarAssetsResponse struct {
	AssetID string                `json:"asset_id"`
	Items   []SimilarAssetItemDTO `json:"items"`
}
