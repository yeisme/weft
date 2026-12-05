package apitypes

// RecipeBindingDTO describes how a recipe step input is populated.
type RecipeBindingDTO struct {
	Input      string `json:"input"`
	SourceKind string `json:"source_kind"`
	FromStep   string `json:"from_step,omitempty"`
	FromField  string `json:"from_field,omitempty"`
	Literal    any    `json:"literal,omitempty"`
}

// RecipeStepDTO models one step in the read-only recipe pipeline.
type RecipeStepDTO struct {
	ID        string             `json:"id"`
	Ref       string             `json:"ref"`
	Role      string             `json:"role,omitempty"`
	Locale    string             `json:"locale,omitempty"`
	DependsOn []string           `json:"depends_on,omitempty"`
	Bindings  []RecipeBindingDTO `json:"bindings,omitempty"`
	Layer     int                `json:"layer"`
}

// RecipeEdgeDTO models a directed explicit or implicit dependency edge.
type RecipeEdgeDTO struct {
	From  string `json:"from"`
	To    string `json:"to"`
	Kind  string `json:"kind"` // "explicit" | "implicit"
	Field string `json:"field,omitempty"`
}

// RecipeFindingDTO represents one conformance finding.
type RecipeFindingDTO struct {
	Code     string `json:"code"`
	Severity string `json:"severity"`
	Step     string `json:"step,omitempty"`
	Field    string `json:"field,omitempty"`
	Ref      string `json:"ref,omitempty"`
	Message  string `json:"message"`
}

// RecipeConformanceDTO carries authoritative recipe conformance results.
type RecipeConformanceDTO struct {
	SchemaVersion string             `json:"schema_version,omitempty"`
	Conformant    bool               `json:"conformant"`
	Valid         bool               `json:"valid"`
	Order         []string           `json:"order,omitempty"`
	Findings      []RecipeFindingDTO `json:"findings,omitempty"`
}

// RecipeSummaryDTO is returned in GET /api/v1/repos/{r}/recipes.
type RecipeSummaryDTO struct {
	ID            string `json:"id"`
	SchemaVersion string `json:"schema_version,omitempty"`
	RelPath       string `json:"rel_path"`
	Title         string `json:"title,omitempty"`
	Summary       string `json:"summary,omitempty"`
	StepCount     int    `json:"step_count"`
	EdgeCount     int    `json:"edge_count"`
	HasCycle      bool   `json:"has_cycle"`
}

// ListRecipesResponse is returned by GET /api/v1/repos/{r}/recipes.
type ListRecipesResponse struct {
	Items []RecipeSummaryDTO `json:"items"`
}

// RecipeDetailDTO is returned by GET /api/v1/repos/{r}/recipes/{id}.
type RecipeDetailDTO struct {
	ID            string                    `json:"id"`
	SchemaVersion string                    `json:"schema_version,omitempty"`
	RelPath       string                    `json:"rel_path"`
	Title         string                    `json:"title,omitempty"`
	Summary       string                    `json:"summary,omitempty"`
	Steps         []RecipeStepDTO           `json:"steps"`
	Edges         []RecipeEdgeDTO           `json:"edges"`
	Layers        [][]string                `json:"layers,omitempty"`
	Presets       map[string]map[string]any `json:"presets,omitempty"`
	HasCycle      bool                      `json:"has_cycle"`
	Conformance   *RecipeConformanceDTO     `json:"conformance,omitempty"`
}

// CheckRecipeResponse is returned by POST /api/v1/repos/{r}/recipes/{id}:check.
type CheckRecipeResponse struct {
	RecipeID    string               `json:"recipe_id"`
	Conformance RecipeConformanceDTO `json:"conformance"`
}
