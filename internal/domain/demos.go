package domain

import "time"

type TemplateDemo struct {
	ID              string         `json:"id"`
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
	CreatedAt       time.Time      `json:"created_at"`
	UpdatedAt       time.Time      `json:"updated_at"`
}
