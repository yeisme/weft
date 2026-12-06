package domain

import (
	"encoding/json"
	"time"
)

var DramaStages = [...]string{"story", "character", "scene", "shot", "audio"}

type DramaStageItem struct {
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

type DramaProject struct {
	ID          string           `json:"id"`
	Title       string           `json:"title"`
	Genre       string           `json:"genre"`
	Icon        string           `json:"icon"`
	AccentColor string           `json:"accent_color"`
	RecipeID    string           `json:"recipe_id"`
	RepoID      string           `json:"repo_id"`
	Summary     string           `json:"summary"`
	BibleJSON   json.RawMessage  `json:"bible_json"`
	Revision    int64            `json:"revision"`
	CreatedAt   time.Time        `json:"created_at"`
	UpdatedAt   time.Time        `json:"updated_at"`
	Items       []DramaStageItem `json:"items,omitempty"`
}

type DramaProjectPatch struct {
	Title       *string          `json:"title"`
	Genre       *string          `json:"genre"`
	Icon        *string          `json:"icon"`
	AccentColor *string          `json:"accent_color"`
	Summary     *string          `json:"summary"`
	BibleJSON   *json.RawMessage `json:"bible_json"`
}

type DramaStageItemPatch struct {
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

type EvidenceDay struct {
	Date            string
	Total, Approved int
}
