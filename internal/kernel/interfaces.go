// Package kernel defines the lean interface contracts between Weft's control
// plane (httpapi, daemon, mcpserver, app) and its Creator Vault & EventHub.
package kernel

import (
	"context"
	"io"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
)

// Subscription represents an active SSE consumer stream on EventHub.
type Subscription = events.Subscription

// EventHub broadcasts sequenced domain events with Last-Event-ID replay.
type EventHub interface {
	Publish(ctx context.Context, eventType domain.EventType, payload any) (domain.Event, error)
	Subscribe(ctx context.Context, lastEventID uint64) (Subscription, error)
}

// IngestAssetInput provides stream and creator metadata for CAS asset ingestion.
type IngestAssetInput struct {
	FilenameHint string
	Reader       io.Reader
	Title        string
	Note         string
	Summary      string
	Excerpt      string
	Language     string
	Stage        domain.AssetStage
	Rating       int
	SourceType   domain.SourceType
	SourceURL    string
	SourceLabel  string
	Rights       domain.AssetRights
	Sensitivity  domain.AssetSensitivity
	QAStatus     domain.QAStatus
	Tags         []domain.AssetTag
	CollectionID string
}

// ListAssetsQuery filters vaulted assets when querying SQLite directly.
type ListAssetsQuery struct {
	Query              string
	Stage              domain.AssetStage
	SourceType         domain.SourceType
	QAStatus           domain.QAStatus
	TagNS              string
	TagValue           string
	IncludeRestricted  bool
	IncludeUserPrivate bool
	Cursor             string
	Limit              int
}

// AssetPage holds a single page of vaulted assets.
type AssetPage struct {
	Items      []domain.Asset
	Total      int
	NextCursor string
}

// UpdateAssetPatch specifies partial mutable fields for an asset update.
type UpdateAssetPatch struct {
	Title       *string
	Note        *string
	Summary     *string
	Excerpt     *string
	Language    *string
	Stage       *domain.AssetStage
	Rating      *int
	SourceURL   *string
	Rights      *domain.AssetRights
	Sensitivity *domain.AssetSensitivity
	QAStatus    *domain.QAStatus
	Tags        []domain.AssetTag
	ReplaceTags bool
	TouchUsed   bool
}

// UpdateCollectionPatch specifies mutable collection fields. Nil preserves current values.
type UpdateCollectionPatch struct {
	Name      *string
	Kind      *domain.CollectionKind
	ParentID  *string
	QueryExpr *string
	Icon      *string
	Color     *string
	Note      *string
}

// AssetStore is the core Vault asset & collection interface.
type AssetStore interface {
	IngestAsset(ctx context.Context, in IngestAssetInput) (domain.Asset, bool, error)
	GetAsset(ctx context.Context, id string) (domain.Asset, error)
	ListAssets(ctx context.Context, q ListAssetsQuery) (AssetPage, error)
	UpdateAsset(ctx context.Context, id string, expectedRev int64, patch UpdateAssetPatch) (domain.Asset, error)
	DeleteAsset(ctx context.Context, id string, expectedRev int64) error
	OpenAssetContent(ctx context.Context, id string, variant string) (io.ReadSeekCloser, string, int64, error)

	ListCollections(ctx context.Context, kind domain.CollectionKind) ([]domain.Collection, error)
	GetCollection(ctx context.Context, id string) (domain.Collection, error)
	CreateCollection(ctx context.Context, col domain.Collection) (domain.Collection, error)
	UpdateCollection(ctx context.Context, id string, expectedRev int64, patch UpdateCollectionPatch) (domain.Collection, error)
	DeleteCollection(ctx context.Context, id string, expectedRev int64) error
	UpsertCollectionItem(ctx context.Context, item domain.CollectionItem) error
	RemoveCollectionItem(ctx context.Context, collectionID, assetID string) error
}

// VaultStore is an alias kept for clear control-plane typing.
type VaultStore interface {
	AssetStore
}

// HealthInfo summarizes daemon control-plane readiness and mode.
type HealthInfo struct {
	Version    string
	API        int
	Role       string // "leader" | "client" | "readonly"
	Mode       string // "rw" | "ro"
	ActiveJobs int
	StartedAt  time.Time
}

// Service is the unified lean kernel facade consumed by httpapi and daemon.
type Service interface {
	Health(ctx context.Context) (HealthInfo, error)
	Vault() VaultStore
	Events() EventHub
}
