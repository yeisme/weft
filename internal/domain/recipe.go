package domain

// RecipeEdgeKind classifies how one recipe step depends on another.
type RecipeEdgeKind string

const (
	RecipeEdgeExplicit RecipeEdgeKind = "explicit" // Declared via depends_on.
	RecipeEdgeImplicit RecipeEdgeKind = "implicit" // Derived from step_output binding.
)

// RecipeBinding describes how a recipe step input is supplied.
type RecipeBinding struct {
	Input      string `json:"input"`
	SourceKind string `json:"source_kind"` // "step_output" | "preset" | "runtime_input" | "literal"
	FromStep   string `json:"from_step,omitempty"`
	FromField  string `json:"from_field,omitempty"`
	Literal    any    `json:"literal,omitempty"`
}

// RecipeStep represents a single step inside a multi-step prompt recipe.
type RecipeStep struct {
	ID        string          `json:"id"`
	Ref       string          `json:"ref"`
	Role      string          `json:"role,omitempty"`
	Locale    string          `json:"locale,omitempty"`
	DependsOn []string        `json:"depends_on,omitempty"`
	Bindings  []RecipeBinding `json:"bindings,omitempty"`
	Layer     int             `json:"layer"`
}

// RecipeEdge represents a directed dependency from one recipe step to another.
type RecipeEdge struct {
	From  string         `json:"from"`
	To    string         `json:"to"`
	Kind  RecipeEdgeKind `json:"kind"`
	Field string         `json:"field,omitempty"`
}

// RecipeFinding is a conformance or topological validation diagnostic.
type RecipeFinding struct {
	Code     string `json:"code"`
	Severity string `json:"severity"` // "error" | "warning" | "info"
	Step     string `json:"step,omitempty"`
	Field    string `json:"field,omitempty"`
	Ref      string `json:"ref,omitempty"`
	Message  string `json:"message"`
}

// RecipeConformance summarizes authoritative conformance check output.
type RecipeConformance struct {
	SchemaVersion string          `json:"schema_version,omitempty"`
	Conformant    bool            `json:"conformant"`
	Valid         bool            `json:"valid"`
	Order         []string        `json:"order,omitempty"`
	Findings      []RecipeFinding `json:"findings,omitempty"`
}

// Recipe is the read-only pipeline representation of a prompt recipe,
// combining explicit depends_on edges and implicit step_output bindings.
type Recipe struct {
	ID            string                    `json:"id"`
	SchemaVersion string                    `json:"schema_version,omitempty"`
	RelPath       string                    `json:"rel_path"`
	Title         string                    `json:"title,omitempty"`
	Summary       string                    `json:"summary,omitempty"`
	Steps         []RecipeStep              `json:"steps"`
	Edges         []RecipeEdge              `json:"edges"`
	Layers        [][]string                `json:"layers,omitempty"`
	Presets       map[string]map[string]any `json:"presets,omitempty"`
	HasCycle      bool                      `json:"has_cycle"`
	Conformance   *RecipeConformance        `json:"conformance,omitempty"`
}
