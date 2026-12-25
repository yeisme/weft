package domain

import (
	"fmt"
	"strings"
	"time"
	"unicode"
)

// AssetStage tracks an item's progress along the Creator Workbench lifecycle.
type AssetStage string

const (
	StageSpark     AssetStage = "spark"
	StageCurated   AssetStage = "curated"
	StageBuilding  AssetStage = "building"
	StageRealized  AssetStage = "realized"
	StageMonetized AssetStage = "monetized"
)

func (s AssetStage) Valid() bool {
	switch s {
	case StageSpark, StageCurated, StageBuilding, StageRealized, StageMonetized:
		return true
	default:
		return false
	}
}

// SourceType identifies which of the 3-source capture pipelines produced an asset.
type SourceType string

const (
	SourceLocal  SourceType = "local"
	SourceWeb    SourceType = "web"
	SourceAIChat SourceType = "ai_chat"
	SourceCLI    SourceType = "cli"
	SourceMCP    SourceType = "mcp"
	SourceSkill  SourceType = "skill"
)

func (s SourceType) Valid() bool {
	switch s {
	case SourceLocal, SourceWeb, SourceAIChat, SourceCLI, SourceMCP, SourceSkill:
		return true
	default:
		return false
	}
}

// AssetRights controls export and sharing eligibility of an asset.
type AssetRights string

const (
	RightsInternal    AssetRights = "internal"
	RightsPublicEval  AssetRights = "public-eval"
	RightsLicensed    AssetRights = "licensed"
	RightsUserPrivate AssetRights = "user-private"
)

func (r AssetRights) Valid() bool {
	switch r {
	case RightsInternal, RightsPublicEval, RightsLicensed, RightsUserPrivate:
		return true
	default:
		return false
	}
}

// AssetSensitivity governs exposure in MCP search and portable packs.
type AssetSensitivity string

const (
	SensitivityNormal     AssetSensitivity = "normal"
	SensitivityPersonal   AssetSensitivity = "personal"
	SensitivityRestricted AssetSensitivity = "restricted"
)

func (s AssetSensitivity) Valid() bool {
	switch s {
	case SensitivityNormal, SensitivityPersonal, SensitivityRestricted:
		return true
	default:
		return false
	}
}

// QAStatus represents the review state of an asset.
type QAStatus string

const (
	QAPending  QAStatus = "pending"
	QAApproved QAStatus = "approved"
	QARejected QAStatus = "rejected"
)

func (q QAStatus) Valid() bool {
	switch q {
	case QAPending, QAApproved, QARejected:
		return true
	default:
		return false
	}
}

// CollectionKind distinguishes folders from SOOTY Smart Folders.
type CollectionKind string

const (
	CollectionFolder CollectionKind = "folder"
	CollectionSmart  CollectionKind = "smart"
	CollectionBoard  CollectionKind = "board"
)

func (k CollectionKind) Valid() bool {
	switch k {
	case CollectionFolder, CollectionSmart, CollectionBoard:
		return true
	default:
		return false
	}
}

// BlobMeta records content-addressed blob properties and pure-Go media analysis.
type BlobMeta struct {
	SHA256           string    `json:"sha256"`
	Size             int64     `json:"size"`
	MIME             string    `json:"mime"`
	MediaKind        string    `json:"media_kind,omitempty"`
	DurationMS       int64     `json:"duration_ms,omitempty"`
	Width            int       `json:"width,omitempty"`
	Height           int       `json:"height,omitempty"`
	HasAlpha         *bool     `json:"has_alpha,omitempty"`
	AlphaCoverage    *float64  `json:"alpha_coverage,omitempty"`
	EdgeFringeRatio  *float64  `json:"edge_fringe_ratio,omitempty"`
	FakeAlphaSuspect *bool     `json:"fake_alpha_suspect,omitempty"`
	Palette          []string  `json:"palette,omitempty"`
	PHash            *uint64   `json:"phash,omitempty"`
	AnalysisVersion  int       `json:"analysis_version"`
	CreatedAt        time.Time `json:"created_at"`

	// From blob_facts. Empty for a file stored before migration 019 until it has been looked at again.
	Format        string       `json:"format,omitempty"` // an ID from internal/vault/format
	Family        string       `json:"family,omitempty"`
	Preview       PreviewState `json:"preview,omitempty"`
	PreviewWidth  int          `json:"preview_width,omitempty"`
	PreviewHeight int          `json:"preview_height,omitempty"`
	PreviewNote   string       `json:"preview_note,omitempty"`
	HasText       bool         `json:"has_text,omitempty"`
	Facts         *BlobFacts   `json:"facts,omitempty"`
}

// AssetTag is a flat (ns="tag") or scoped (ns:value) Unicode/CJK-native tag.
type AssetTag struct {
	NS    string `json:"ns"`
	Value string `json:"value"`
}

// Key returns the canonical display/filter key (strips default "tag:" prefix).
func (t AssetTag) Key() string {
	if t.NS == "" || t.NS == "tag" {
		return t.Value
	}
	return t.NS + ":" + t.Value
}

// SelfWrittenTagNamespaces are the tag namespaces Weft writes itself while capturing and importing: where a thing
// came from, what language it is in, what made it. They say nothing about what somebody collected, so a summary of a
// place leaves them out. Keep this the one list.
var SelfWrittenTagNamespaces = []string{"lang", "site", "source", "kind", "model", "tool", "related"}

// IsSelfWrittenTagKey says whether a lower-case tag key such as "lang:go" or "site:github" is one Weft wrote itself.
func IsSelfWrittenTagKey(key string) bool {
	ns, _, _ := strings.Cut(key, ":")
	if ns == key {
		return false
	}
	for _, n := range SelfWrittenTagNamespaces {
		if ns == n {
			return true
		}
	}
	return false
}

// ParseTag normalizes either a flat tag ("ai", "#灵感") or scoped tag ("site:github").
func ParseTag(raw string) (AssetTag, error) {
	s := strings.TrimSpace(raw)
	s = strings.TrimPrefix(s, "#")
	s = strings.TrimSpace(s)
	if s == "" {
		return AssetTag{}, NewError(ErrInvalidArgument, "tag cannot be empty")
	}
	ns := "tag"
	val := s
	if p, rest, ok := strings.Cut(s, ":"); ok {
		ns = strings.ToLower(strings.TrimSpace(p))
		val = strings.TrimSpace(rest)
	}
	val = strings.ToLower(val)
	if !validTagSegment(ns, true) || !validTagSegment(val, false) {
		return AssetTag{}, NewError(ErrInvalidArgument, fmt.Sprintf("invalid tag %q", raw))
	}
	return AssetTag{NS: ns, Value: val}, nil
}

func validTagSegment(s string, asciiOnly bool) bool {
	if s == "" {
		return false
	}
	runes := []rune(s)
	if len(runes) > 64 {
		return false
	}
	for i, r := range runes {
		if i == 0 && !(unicode.IsLetter(r) || unicode.IsDigit(r)) {
			return false
		}
		if asciiOnly {
			if !((r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '_' || r == '-') {
				return false
			}
			continue
		}
		if unicode.IsLetter(r) || unicode.IsDigit(r) || r == '_' || r == '-' || r == '.' || r == '/' {
			continue
		}
		return false
	}
	return true
}

// Asset represents a Vault item backed by an immutable CAS blob.
type Asset struct {
	ID            string           `json:"id"`
	BlobSHA256    string           `json:"blob_sha256"`
	Blob          *BlobMeta        `json:"blob,omitempty"`
	Title         string           `json:"title"`
	Note          string           `json:"note,omitempty"`
	Summary       string           `json:"summary,omitempty"`
	Excerpt       string           `json:"excerpt,omitempty"`
	Language      string           `json:"language,omitempty"`
	Stage         AssetStage       `json:"stage"`
	Rating        int              `json:"rating"`
	SourceType    SourceType       `json:"source_type"`
	SourceURL     string           `json:"source_url,omitempty"`
	SourceLabel   string           `json:"source_label,omitempty"`
	OriginalName  string           `json:"original_name,omitempty"` // the file name it arrived with, no folders
	Rights        AssetRights      `json:"rights"`
	Sensitivity   AssetSensitivity `json:"sensitivity"`
	QAStatus      QAStatus         `json:"qa_status"`
	Tags          []AssetTag       `json:"tags,omitempty"`
	CollectionIDs []string         `json:"collection_ids,omitempty"`
	ProjectIDs    []string         `json:"project_ids,omitempty"`
	Revision      int64            `json:"revision"`
	CreatedAt     time.Time        `json:"created_at"`
	UpdatedAt     time.Time        `json:"updated_at"`
	LastUsedAt    *time.Time       `json:"last_used_at,omitempty"`
	DeletedAt     *time.Time       `json:"deleted_at,omitempty"`
}

// Collection groups assets into a manual Folder or a live SOOTY Smart Folder.
type Collection struct {
	ID        string         `json:"id"`
	Kind      CollectionKind `json:"kind"`
	Name      string         `json:"name"`
	ParentID  string         `json:"parent_id,omitempty"`
	QueryExpr string         `json:"query_expr,omitempty"`
	Icon      string         `json:"icon,omitempty"`
	Color     string         `json:"color,omitempty"`
	Note      string         `json:"note,omitempty"`
	// Position orders the folder among its siblings, PinPosition among the pinned ones (0 when not pinned).
	Position    float64          `json:"position"`
	PinPosition float64          `json:"pin_position,omitempty"`
	ItemCount   int              `json:"item_count"`
	Items       []CollectionItem `json:"items,omitempty"`
	Revision    int64            `json:"revision"`
	CreatedAt   time.Time        `json:"created_at"`
	UpdatedAt   time.Time        `json:"updated_at"`
	// DeletedAt is set while the folder lies in the trash; TrashRoot names the folder it went in with.
	DeletedAt *time.Time `json:"deleted_at,omitempty"`
	TrashRoot string     `json:"-"`
}

// CollectionItem places an asset inside a manual folder with fractional ordering.
type CollectionItem struct {
	CollectionID string  `json:"collection_id"`
	AssetID      string  `json:"asset_id"`
	Position     float64 `json:"position"`
}
