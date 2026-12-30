package domain

import (
	"regexp"
	"strings"
	"time"
)

// ProjectStage tracks a Creator Project from idea through monetization.
type ProjectStage string

const (
	ProjectIdea      ProjectStage = "idea"
	ProjectBuilding  ProjectStage = "building"
	ProjectRealized  ProjectStage = "realized"
	ProjectMonetized ProjectStage = "monetized"
)

func (s ProjectStage) Valid() bool {
	switch s {
	case ProjectIdea, ProjectBuilding, ProjectRealized, ProjectMonetized:
		return true
	default:
		return false
	}
}

// LicenseTier controls how a Creator Pack is licensed and showcased.
type LicenseTier string

const (
	LicensePrivate    LicenseTier = "private"
	LicenseFree       LicenseTier = "free"
	LicensePaid       LicenseTier = "paid"
	LicenseCommercial LicenseTier = "commercial"
)

func (l LicenseTier) Valid() bool {
	switch l {
	case LicensePrivate, LicenseFree, LicensePaid, LicenseCommercial:
		return true
	default:
		return false
	}
}

// ProjectAssetRole classifies an asset linked into a Creator Project.
type ProjectAssetRole string

const (
	RoleInspiration ProjectAssetRole = "inspiration"
	RolePrototype   ProjectAssetRole = "prototype"
	RoleDeliverable ProjectAssetRole = "deliverable"
	RolePackItem    ProjectAssetRole = "pack_item"
)

func (r ProjectAssetRole) Valid() bool {
	switch r {
	case RoleInspiration, RolePrototype, RoleDeliverable, RolePackItem:
		return true
	default:
		return false
	}
}

// CreatorProject is a Build / Realize & Monetize workbench project or pack.
type CreatorProject struct {
	ID           string         `json:"id"`
	Slug         string         `json:"slug"`
	Title        string         `json:"title"`
	Summary      string         `json:"summary"`
	Stage        ProjectStage   `json:"stage"`
	MarkdownDoc  string         `json:"markdown_doc"`
	CoverAssetID string         `json:"cover_asset_id,omitempty"`
	LicenseTier  LicenseTier    `json:"license_tier"`
	PriceCents   int64          `json:"price_cents"`
	Currency     string         `json:"currency"`
	SalesCount   int64          `json:"sales_count"`
	RevenueCents int64          `json:"revenue_cents"`
	ExportCount  int64          `json:"export_count"`
	ShowcaseURL  string         `json:"showcase_url,omitempty"`
	HideBranding bool           `json:"hide_branding,omitempty"`
	CustomFooter string         `json:"custom_footer,omitempty"`
	Tags         []string       `json:"tags"`
	Assets       []ProjectAsset `json:"assets,omitempty"`
	Revision     int64          `json:"revision"`
	CreatedAt    time.Time      `json:"created_at"`
	UpdatedAt    time.Time      `json:"updated_at"`
}

// ProjectAsset binds a vaulted Asset into a CreatorProject with a role & order.
type ProjectAsset struct {
	ProjectID string           `json:"project_id"`
	AssetID   string           `json:"asset_id"`
	Role      ProjectAssetRole `json:"role"`
	Position  float64          `json:"position"`
	AddedAt   time.Time        `json:"added_at"`
	Asset     *Asset           `json:"asset,omitempty"`
}

// TagGroup organizes tags into creator-defined groups with a subtle swatch dot.
type TagGroup struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Color     string    `json:"color"`
	Position  int       `json:"position"`
	CreatedAt time.Time `json:"created_at"`
}

// TagMeta stores optional group membership, color, and pinned state for a tag.
type TagMeta struct {
	TagKey    string    `json:"tag_key"`
	GroupID   string    `json:"group_id,omitempty"`
	Color     string    `json:"color,omitempty"`
	Pinned    bool      `json:"pinned"`
	UpdatedAt time.Time `json:"updated_at"`
}

// ChangeLogEntry stores an undoable batch mutation (retains last 20 changes).
type ChangeLogEntry struct {
	ID              string    `json:"id"`
	Actor           string    `json:"actor"`
	Summary         string    `json:"summary"`
	AffectedCount   int       `json:"affected_count"`
	UndoPayloadJSON string    `json:"-"`
	RedoPayloadJSON string    `json:"-"`
	EntityKind      string    `json:"entity_kind,omitempty"`
	Undone          bool      `json:"undone"`
	UndoneAt        time.Time `json:"undone_at,omitempty"`
	CreatedAt       time.Time `json:"created_at"`
}

// FolderPlace is where an asset sits in a folder.
type FolderPlace struct {
	CollectionID string  `json:"collection_id"`
	Position     float64 `json:"position"`
}

// AssetUndoSnapshot captures the exact pre-mutation state of one asset for atomic undo.
type AssetUndoSnapshot struct {
	DeleteRevision int64      `json:"delete_revision,omitempty"`
	AssetID        string     `json:"asset_id"`
	Stage          AssetStage `json:"stage"`
	Rating         int        `json:"rating"`
	QA             QAStatus   `json:"qa_status"`
	Tags           []AssetTag `json:"tags"`
	Deleted        bool       `json:"deleted,omitempty"`
	// Join and Leave are what applying the snapshot does to folders. Only what a change really did is listed.
	Join  []FolderPlace `json:"join,omitempty"`
	Leave []string      `json:"leave,omitempty"`
	// FoldersOnly leaves the asset's own fields alone, because the change did not touch them.
	FoldersOnly bool `json:"folders_only,omitempty"`
}

const (
	AssetRefPrefix  = "weft://asset/"
	TaskRefPrefix   = "weft://task/"
	TopicRefPrefix  = "weft://topic/"
	ModuleRefPrefix = "weft://module/"
)

var (
	markdownReadableAssetRef = regexp.MustCompile(`@\[([^\]\n]*)\]\(` + AssetRefPrefix + `([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)\)`)
	markdownAnyAssetRef      = regexp.MustCompile(`@\[[^\]\n]*\]\(` + AssetRefPrefix + `[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\)|` + AssetRefPrefix + `[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*`)
	markdownOtherEntityRef   = regexp.MustCompile(`@\[([^\]\n]*)\]\(weft://(?:task|topic|module)/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\)`)
)

// FormatAssetRef produces a readable `@[Label](weft://asset/<id>)` mention link.
func FormatAssetRef(label, id string) string {
	clean := strings.TrimSpace(strings.NewReplacer("[", "(", "]", ")", "\r", " ", "\n", " ").Replace(label))
	if clean == "" {
		return AssetRefPrefix + id
	}
	return "@[" + clean + "](" + AssetRefPrefix + id + ")"
}

// ReplaceAssetRefs rewrites both readable `@[label](weft://asset/<id>)` mentions
// and bare `weft://asset/<id>` references in a single pass. When replace returns
// a string starting with AssetRefPrefix, readable mentions preserve their label
// while updating the URI; otherwise the entire token is replaced.
func ReplaceAssetRefs(doc string, replace func(id string) string) string {
	return markdownAnyAssetRef.ReplaceAllStringFunc(doc, func(m string) string {
		if sub := markdownReadableAssetRef.FindStringSubmatch(m); len(sub) == 3 {
			label, id := sub[1], sub[2]
			rep := replace(id)
			if strings.HasPrefix(rep, AssetRefPrefix) {
				return "@[" + label + "](" + rep + ")"
			}
			return rep
		}
		return replace(strings.TrimPrefix(m, AssetRefPrefix))
	})
}

// ReplaceNonAssetEntityLabels converts readable `@[Label](weft://task|topic|module/<id>)`
// tokens to their plain human-readable labels for static HTML storefront rendering.
func ReplaceNonAssetEntityLabels(doc string) string {
	return markdownOtherEntityRef.ReplaceAllString(doc, "$1")
}

func (a Asset) PackExclusionReason() string {
	if a.Rights == RightsUserPrivate {
		return string(a.Rights)
	}
	if a.Sensitivity == "" {
		return "unknown sensitivity"
	}
	if a.Sensitivity != SensitivityNormal {
		return string(a.Sensitivity)
	}
	return ""
}
