package domain

import (
	"fmt"
	"math"
	"regexp"
	"strings"
	"time"
)

const (
	EventVaultRegion             EventType = "vault.region"
	EventCompanionPairRequested  EventType = "companion.pair_requested"
	EventCompanionClientsUpdated EventType = "companion.clients"
)

// AssetRegionKind distinguishes a rectangular region box from a single point pin.
type AssetRegionKind string

const (
	RegionKindRect AssetRegionKind = "rect"
	RegionKindPin  AssetRegionKind = "pin"
)

func (k AssetRegionKind) Valid() bool {
	return k == RegionKindRect || k == RegionKindPin
}

// AssetRegion stores a normalized [0..1] spatial annotation anchored to an asset.
type AssetRegion struct {
	ID        string          `json:"id"`
	AssetID   string          `json:"asset_id"`
	Kind      AssetRegionKind `json:"kind"`
	X         float64         `json:"x"`
	Y         float64         `json:"y"`
	W         float64         `json:"w"`
	H         float64         `json:"h"`
	Label     string          `json:"label"`
	Note      string          `json:"note,omitempty"`
	ColorHex  string          `json:"color_hex,omitempty"`
	Tags      []string        `json:"tags,omitempty"`
	LinkedRef string          `json:"linked_ref,omitempty"`
	Revision  int64           `json:"revision"`
	CreatedAt time.Time       `json:"created_at"`
	UpdatedAt time.Time       `json:"updated_at"`
	DeletedAt *time.Time      `json:"deleted_at,omitempty"`
}

// AssetRegionUndoSnapshot captures pre/post state for global change_log undo/redo.
type AssetRegionUndoSnapshot struct {
	Region  AssetRegion `json:"region"`
	Deleted bool        `json:"deleted,omitempty"`
}

// CompanionClientKind classifies paired external companion tools.
type CompanionClientKind string

const (
	CompanionClipper   CompanionClientKind = "clipper"
	CompanionRaycast   CompanionClientKind = "raycast"
	CompanionShortcuts CompanionClientKind = "shortcuts"
	CompanionCustom    CompanionClientKind = "custom"
)

func (k CompanionClientKind) Valid() bool {
	switch k {
	case CompanionClipper, CompanionRaycast, CompanionShortcuts, CompanionCustom:
		return true
	default:
		return false
	}
}

// CompanionScope controls what operations a paired companion client token may perform.
type CompanionScope string

const (
	ScopeRead    CompanionScope = "read"
	ScopeCapture CompanionScope = "capture"
	ScopeTag     CompanionScope = "tag"
	ScopeFull    CompanionScope = "full"
)

func (s CompanionScope) Valid() bool {
	switch s {
	case ScopeRead, ScopeCapture, ScopeTag, ScopeFull:
		return true
	default:
		return false
	}
}

// CompanionClient represents a locally paired external client.
// TokenHash is never serialized to JSON and this entity is strictly host-local.
type CompanionClient struct {
	ID            string              `json:"id"`
	Name          string              `json:"name"`
	Kind          CompanionClientKind `json:"kind"`
	AllowedOrigin string              `json:"allowed_origin,omitempty"`
	Scopes        []CompanionScope    `json:"scopes"`
	TokenHash     string              `json:"-"`
	CreatedAt     time.Time           `json:"created_at"`
	LastUsedAt    *time.Time          `json:"last_used_at,omitempty"`
	RevokedAt     *time.Time          `json:"revoked_at,omitempty"`
}

// HasScope reports whether the client holds the required scope (or full access).
func (c CompanionClient) HasScope(required CompanionScope) bool {
	for _, s := range c.Scopes {
		if s == ScopeFull || s == required {
			return true
		}
	}
	return false
}

// FormatAssetRegionRef returns the canonical deep reference for a region on an asset.
func FormatAssetRegionRef(assetID, regionID string) string {
	return AssetRefPrefix + strings.TrimSpace(assetID) + "#region=" + strings.TrimSpace(regionID)
}

var colorHexRe = regexp.MustCompile(`^#?(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$`)

// NormalizeColorHex validates and normalizes an optional CSS hex color (#RRGGBB or #RRGGBBAA).
func NormalizeColorHex(raw string) (string, bool) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", true
	}
	if !colorHexRe.MatchString(s) {
		return "", false
	}
	s = strings.TrimPrefix(s, "#")
	if len(s) == 3 {
		s = string([]byte{s[0], s[0], s[1], s[1], s[2], s[2]})
	}
	return "#" + strings.ToUpper(s), true
}

// ValidateRegionGeometry checks normalized [0,1] bounds for rect and pin regions.
func ValidateRegionGeometry(kind AssetRegionKind, x, y, w, h float64) error {
	if !kind.Valid() {
		return NewError(ErrInvalidArgument, fmt.Sprintf("invalid region kind %q", kind))
	}
	for _, v := range []float64{x, y, w, h} {
		if math.IsNaN(v) || math.IsInf(v, 0) {
			return NewError(ErrInvalidArgument, "region coordinates must be finite numbers")
		}
	}
	if x < 0 || x > 1 || y < 0 || y > 1 || w < 0 || w > 1 || h < 0 || h > 1 {
		return NewError(ErrInvalidArgument, "region coordinates must be normalized within [0, 1]")
	}
	if kind == RegionKindRect && (w <= 0 || h <= 0) {
		return NewError(ErrInvalidArgument, "rect region requires positive width and height")
	}
	return nil
}
