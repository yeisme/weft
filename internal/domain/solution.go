package domain

import (
	"encoding/json"
	"fmt"
	"time"
)

// Revision represents an optimistic concurrency revision for a solution or file.
type Revision struct {
	Value  string `json:"value"`            // Canonical revision string, e.g. "rev:<merkle>"
	Merkle string `json:"merkle,omitempty"` // Hex-encoded Merkle hash of sorted(relpath, sha256)
	ETag   string `json:"etag"`             // HTTP ETag: `"rev:<merkle>"` or `"sha256:<hex>"`
}

// RepoSummary describes a registered prompt template repository without
// exposing any host absolute filesystem path.
type RepoSummary struct {
	ID              string    `json:"id"`
	DisplayLabel    string    `json:"display_label"`
	Description     string    `json:"description,omitempty"`
	DefaultLocale   string    `json:"default_locale,omitempty"`
	TaxonomyVersion string    `json:"taxonomy_version,omitempty"`
	RemoteHost      string    `json:"remote_host,omitempty"`
	GitBranch       string    `json:"git_branch,omitempty"`
	CreatedAt       time.Time `json:"created_at,omitempty"`
	UpdatedAt       time.Time `json:"updated_at,omitempty"`
}

// RepoStatus summarizes cached git and catalog validation state for a repository.
type RepoStatus struct {
	RepoID         string    `json:"repo_id"`
	DisplayLabel   string    `json:"display_label"`
	CatalogExists  bool      `json:"catalog_exists"`
	CatalogDigest  string    `json:"catalog_digest,omitempty"`
	SolutionCount  int       `json:"solution_count"`
	GitBranch      string    `json:"git_branch,omitempty"`
	GitHead        string    `json:"git_head,omitempty"`
	GitDirty       bool      `json:"git_dirty"`
	ChangedFiles   []string  `json:"changed_files,omitempty"` // Repo-relative paths only.
	ValidationOK   bool      `json:"validation_ok"`
	ValidationNote string    `json:"validation_note,omitempty"`
	CheckedAt      time.Time `json:"checked_at,omitempty"`
}

// FacetBucket counts items matching a single facet value.
type FacetBucket struct {
	Value string `json:"value"`
	Count int    `json:"count"`
}

// RepoFacets holds data-driven facet aggregations computed from the catalog.
type RepoFacets struct {
	Categories   []FacetBucket `json:"categories"`
	Maturities   []FacetBucket `json:"maturities"`
	Tags         []FacetBucket `json:"tags"`
	Capabilities []FacetBucket `json:"capabilities"`
	Rights       []FacetBucket `json:"rights"`
	Locales      []FacetBucket `json:"locales"`
}

// SolutionKey uniquely identifies a template solution within a repository.
// It maps to solutions/<package>/<id> inside the repository.
type SolutionKey struct {
	Repo    string `json:"repo"`
	Package string `json:"package"`
	ID      string `json:"id"`
}

// Ref formats a versioned promptrepo:// reference for this solution.
func (k SolutionKey) Ref(version string) string {
	if version == "" {
		return fmt.Sprintf("promptrepo://%s/%s/%s", k.Repo, k.Package, k.ID)
	}
	return fmt.Sprintf("promptrepo://%s/%s/%s@%s", k.Repo, k.Package, k.ID, version)
}

// LocaleText holds localized presentation fields for a solution.
type LocaleText struct {
	Title   string   `json:"title"`
	Summary string   `json:"summary"`
	Usage   string   `json:"usage,omitempty"`
	Aliases []string `json:"aliases,omitempty"`
}

// Solution is the canonical read model for a prompt solution aggregated by role.
type Solution struct {
	Key          SolutionKey                `json:"key"`
	Version      string                     `json:"version"`
	Digest       string                     `json:"digest,omitempty"`
	Category     string                     `json:"category"`
	Maturity     string                     `json:"maturity"`
	Rights       string                     `json:"rights"`
	Tags         []string                   `json:"tags,omitempty"`
	Capabilities []string                   `json:"capabilities,omitempty"`
	Locales      map[string]LocaleText      `json:"locales"`
	Roles        []Role                     `json:"roles"`
	Extensions   map[string]json.RawMessage `json:"extensions,omitempty"`
	Revision     Revision                   `json:"revision"`
}

// Role groups all template variants, contract, fixtures, tutorials, and mirror
// status belonging to a single role within a solution.
type Role struct {
	Name        string            `json:"name"`
	Templates   []TemplateVariant `json:"templates"`
	Contract    *ContractView     `json:"contract,omitempty"`
	Consistency Consistency       `json:"consistency"`
	Fixtures    FixtureSummary    `json:"fixtures"`
	Tutorials   []TutorialRef     `json:"tutorials,omitempty"`
	Mirror      LocaleMirror      `json:"mirror"`
}

// TemplateVariant describes one locale variant of a role prompt file.
type TemplateVariant struct {
	Locale         string   `json:"locale"`
	RelPath        string   `json:"rel_path"`
	Title          string   `json:"title,omitempty"`
	Summary        string   `json:"summary,omitempty"`
	Media          []string `json:"media,omitempty"`
	Consumers      []string `json:"consumers,omitempty"`
	TemplateDigest string   `json:"template_digest,omitempty"`
}

// InputType is restricted strictly to the 5 legal promptrepo input types.
type InputType string

const (
	InputTypeString  InputType = "string"
	InputTypeInteger InputType = "integer"
	InputTypeNumber  InputType = "number"
	InputTypeBoolean InputType = "boolean"
	InputTypeEnum    InputType = "enum"
)

// Valid reports whether t is one of the 5 supported promptrepo input types.
func (t InputType) Valid() bool {
	switch t {
	case InputTypeString, InputTypeInteger, InputTypeNumber, InputTypeBoolean, InputTypeEnum:
		return true
	default:
		return false
	}
}

// InputSpec models a single input field declared in a template contract.
type InputSpec struct {
	Name         string            `json:"name"`
	Type         InputType         `json:"type"`
	Required     bool              `json:"required"`
	Default      any               `json:"default,omitempty"`
	Examples     []any             `json:"examples,omitempty"`
	Enum         []any             `json:"enum,omitempty"`
	Regex        string            `json:"regex,omitempty"`
	Min          *float64          `json:"min,omitempty"`
	Max          *float64          `json:"max,omitempty"`
	MinLength    *int              `json:"min_length,omitempty"`
	MaxLength    *int              `json:"max_length,omitempty"`
	Labels       map[string]string `json:"labels,omitempty"`
	Descriptions map[string]string `json:"descriptions,omitempty"`
	Sensitive    bool              `json:"sensitive,omitempty"`
	Sensitivity  string            `json:"sensitivity,omitempty"` // "public" | "sensitive"
}

// ContractView represents the read projection of a role+locale contract file.
type ContractView struct {
	Role           string      `json:"role"`
	Locale         string      `json:"locale"`
	RelPath        string      `json:"rel_path,omitempty"`
	Inputs         []InputSpec `json:"inputs"`
	TemplateDigest string      `json:"template_digest,omitempty"`
	Digest         string      `json:"digest,omitempty"`
	DigestFresh    bool        `json:"digest_fresh"`
	License        string      `json:"license,omitempty"`
	Permissions    []string    `json:"permissions,omitempty"`
}

// MirrorState indicates the freshness state of a non-canonical locale review doc.
type MirrorState string

const (
	MirrorFresh              MirrorState = "fresh"
	MirrorStale              MirrorState = "stale"
	MirrorMissing            MirrorState = "missing"
	MirrorLegacyRegisteredZH MirrorState = "legacy_registered_zh"
)

// LocaleMirror tracks a canonical prompt against its localized review mirror.
type LocaleMirror struct {
	Canonical string      `json:"canonical"`
	MirrorRel string      `json:"mirror_rel,omitempty"`
	State     MirrorState `json:"state"`
	Basis     string      `json:"basis,omitempty"` // "git_commit_time" | "marker"
}

// Consistency reports bidirectional placeholder consistency between a prompt
// body and its paired contract inputs.
type Consistency struct {
	Declared     []string `json:"declared,omitempty"`
	Used         []string `json:"used,omitempty"`
	Undeclared   []string `json:"undeclared,omitempty"`
	Unused       []string `json:"unused,omitempty"`
	TypeWarnings []string `json:"type_warnings,omitempty"`
}

// FixtureCase represents a single contract fixture test case.
type FixtureCase struct {
	Name          string         `json:"name"`
	RelPath       string         `json:"rel_path"`
	Role          string         `json:"role,omitempty"`
	Locale        string         `json:"locale,omitempty"`
	Variables     map[string]any `json:"variables,omitempty"`
	ExpectedError string         `json:"expected_error,omitempty"`
}

// FixtureSummary aggregates fixture cases discovered for a role.
type FixtureSummary struct {
	Total int           `json:"total"`
	Cases []FixtureCase `json:"cases,omitempty"`
}

// TutorialRef references a tutorial verification file bound to template/contract digests.
type TutorialRef struct {
	ID             string `json:"id"`
	RelPath        string `json:"rel_path"`
	Locale         string `json:"locale,omitempty"`
	TemplateDigest string `json:"template_digest,omitempty"`
	ContractDigest string `json:"contract_digest,omitempty"`
	Stale          bool   `json:"stale"`
}

// FileContent holds the content and optimistic-locking ETag of a repo-relative file.
type FileContent struct {
	RelPath  string `json:"rel_path"`
	Content  string `json:"content"`
	SHA256   string `json:"sha256"`
	ETag     string `json:"etag"`
	ReadOnly bool   `json:"read_only"`
}

// Whitelisted authoring operations translated into template-registry CLI argv.
const (
	OpContractInputSet       = "contract.input.set"
	OpContractInputRemove    = "contract.input.remove"
	OpContractValidate       = "contract.validate"
	OpContractRefresh        = "contract.refresh"
	OpSolutionTagSet         = "solution.tag.set"
	OpSolutionCapabilitySet  = "solution.capability.set"
	OpSolutionLocaleDescribe = "solution.locale.describe"
	OpFixtureCaseAdd         = "fixture.case.add"
	OpFixtureValidate        = "fixture.validate"
)

// AuthoringCommand is a whitelisted metadata mutation translated by
// internal/registry into template-registry CLI argv without shell interpolation.
type AuthoringCommand struct {
	Op   string         `json:"op"`
	Args map[string]any `json:"args,omitempty"`
}

// IsAllowedAuthoringOp reports whether op is in the strict authoring whitelist.
func IsAllowedAuthoringOp(op string) bool {
	switch op {
	case OpContractInputSet,
		OpContractInputRemove,
		OpContractValidate,
		OpContractRefresh,
		OpSolutionTagSet,
		OpSolutionCapabilitySet,
		OpSolutionLocaleDescribe,
		OpFixtureCaseAdd,
		OpFixtureValidate:
		return true
	default:
		return false
	}
}
