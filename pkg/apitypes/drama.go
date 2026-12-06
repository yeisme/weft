package apitypes

import (
	"encoding/json"
	"time"
)

type DramaStageItemDTO struct {
	ID              string          `json:"id"`
	ProjectID       string          `json:"project_id"`
	Stage           string          `json:"stage"`
	Position        int             `json:"position"`
	Title           string          `json:"title"`
	Icon            string          `json:"icon"`
	SolutionRef     string          `json:"solution_ref"`
	Role            string          `json:"role"`
	Locale          string          `json:"locale"`
	VariablesJSON   json.RawMessage `json:"variables_json"`
	CompiledOutput  string          `json:"compiled_output"`
	KitCollectionID string          `json:"kit_collection_id"`
	LinkedAssetIDs  []string        `json:"linked_asset_ids"`
	Status          string          `json:"status"`
	UpdatedAt       time.Time       `json:"updated_at"`
}

type DramaProjectDTO struct {
	ID          string                        `json:"id"`
	Title       string                        `json:"title"`
	Genre       string                        `json:"genre"`
	Icon        string                        `json:"icon"`
	AccentColor string                        `json:"accent_color"`
	RecipeID    string                        `json:"recipe_id"`
	RepoID      string                        `json:"repo_id"`
	Summary     string                        `json:"summary"`
	BibleJSON   json.RawMessage               `json:"bible_json"`
	Revision    int64                         `json:"revision"`
	CreatedAt   time.Time                     `json:"created_at"`
	UpdatedAt   time.Time                     `json:"updated_at"`
	Items       []DramaStageItemDTO           `json:"items"`
	StageCounts map[string]DramaStageCountDTO `json:"stage_counts"`
	ETag        string                        `json:"etag"`
}

type DramaStageCountDTO struct {
	Total    int `json:"total"`
	Ready    int `json:"ready"`
	Approved int `json:"approved"`
}

type CreateDramaProjectRequest struct {
	Title                  string          `json:"title"`
	Genre                  string          `json:"genre"`
	Icon                   string          `json:"icon"`
	AccentColor            string          `json:"accent_color"`
	RecipeID               string          `json:"recipe_id"`
	RepoID                 string          `json:"repo_id"`
	Summary                string          `json:"summary"`
	BibleJSON              json.RawMessage `json:"bible_json"`
	BootstrapFromBlueprint bool            `json:"bootstrap_from_blueprint"`
}

type UpdateDramaProjectRequest struct {
	Title       *string          `json:"title"`
	Genre       *string          `json:"genre"`
	Icon        *string          `json:"icon"`
	AccentColor *string          `json:"accent_color"`
	Summary     *string          `json:"summary"`
	BibleJSON   *json.RawMessage `json:"bible_json"`
}

type CreateDramaStageItemRequest struct {
	Stage           string          `json:"stage"`
	Position        int             `json:"position"`
	Title           string          `json:"title"`
	Icon            string          `json:"icon"`
	SolutionRef     string          `json:"solution_ref"`
	Role            string          `json:"role"`
	Locale          string          `json:"locale"`
	VariablesJSON   json.RawMessage `json:"variables_json"`
	CompiledOutput  string          `json:"compiled_output"`
	KitCollectionID string          `json:"kit_collection_id"`
	LinkedAssetIDs  []string        `json:"linked_asset_ids"`
	Status          string          `json:"status"`
}

type UpdateDramaStageItemRequest struct {
	Stage           *string          `json:"stage"`
	Position        *int             `json:"position"`
	Title           *string          `json:"title"`
	Icon            *string          `json:"icon"`
	SolutionRef     *string          `json:"solution_ref"`
	Role            *string          `json:"role"`
	Locale          *string          `json:"locale"`
	VariablesJSON   *json.RawMessage `json:"variables_json"`
	CompiledOutput  *string          `json:"compiled_output"`
	KitCollectionID *string          `json:"kit_collection_id"`
	LinkedAssetIDs  *[]string        `json:"linked_asset_ids"`
	Status          *string          `json:"status"`
}

type ListDramaProjectsResponse struct {
	Items []DramaProjectDTO `json:"items"`
}

type SeedDramaDemoResponse struct {
	Project DramaProjectDTO `json:"project"`
	Reused  bool            `json:"reused"`
}

type CompileExportRequest struct {
	Target  string   `json:"target"`
	ItemIDs []string `json:"item_ids"`
}

type CompileExportResponse struct {
	ProjectID string   `json:"project_id"`
	Target    string   `json:"target"`
	Format    string   `json:"format"`
	Filename  string   `json:"filename"`
	Content   string   `json:"content"`
	ItemCount int      `json:"item_count"`
	Warnings  []string `json:"warnings"`
}

type ExportDramaPackRequest struct {
	Name           string `json:"name"`
	Author         string `json:"author"`
	License        string `json:"license"`
	Tier           string `json:"tier"`
	Version        string `json:"version"`
	IncludePrivate bool   `json:"include_private"`
}

type ImportPackResponse struct {
	Schema              string   `json:"schema"`
	DryRun              bool     `json:"dry_run"`
	ImportedAssets      int      `json:"imported_assets"`
	DeduplicatedAssets  int      `json:"deduplicated_assets"`
	ImportedCollections int      `json:"imported_collections"`
	ImportedProjects    int      `json:"imported_projects"`
	ImportedItems       int      `json:"imported_items"`
	Issues              []string `json:"issues"`
}
