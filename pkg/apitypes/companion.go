package apitypes

import "time"

// AssetRegionDTO represents one normalized spatial annotation on a vault asset.
type AssetRegionDTO struct {
	ID        string    `json:"id"`
	AssetID   string    `json:"asset_id"`
	Kind      string    `json:"kind"` // "rect" | "pin"
	X         float64   `json:"x"`
	Y         float64   `json:"y"`
	W         float64   `json:"w"`
	H         float64   `json:"h"`
	Label     string    `json:"label"`
	Note      string    `json:"note,omitempty"`
	ColorHex  string    `json:"color_hex,omitempty"`
	Tags      []string  `json:"tags"`
	LinkedRef string    `json:"linked_ref,omitempty"`
	Revision  int64     `json:"revision"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// ListAssetRegionsResponse is returned by GET /api/v1/vault/assets/{id}/regions.
type ListAssetRegionsResponse struct {
	Items []AssetRegionDTO `json:"items"`
}

// CreateAssetRegionRequest is the body for POST /api/v1/vault/assets/{id}/regions.
type CreateAssetRegionRequest struct {
	Kind      string   `json:"kind,omitempty"`
	X         float64  `json:"x"`
	Y         float64  `json:"y"`
	W         float64  `json:"w,omitempty"`
	H         float64  `json:"h,omitempty"`
	Label     string   `json:"label,omitempty"`
	Note      string   `json:"note,omitempty"`
	ColorHex  string   `json:"color_hex,omitempty"`
	Tags      []string `json:"tags,omitempty"`
	LinkedRef string   `json:"linked_ref,omitempty"`
}

// UpdateAssetRegionRequest is the body for PATCH /api/v1/vault/assets/{id}/regions/{rid}.
type UpdateAssetRegionRequest struct {
	Kind      *string   `json:"kind,omitempty"`
	X         *float64  `json:"x,omitempty"`
	Y         *float64  `json:"y,omitempty"`
	W         *float64  `json:"w,omitempty"`
	H         *float64  `json:"h,omitempty"`
	Label     *string   `json:"label,omitempty"`
	Note      *string   `json:"note,omitempty"`
	ColorHex  *string   `json:"color_hex,omitempty"`
	Tags      *[]string `json:"tags,omitempty"`
	LinkedRef *string   `json:"linked_ref,omitempty"`
}

// DeleteAssetRegionResponse is returned by DELETE /api/v1/vault/assets/{id}/regions/{rid}.
type DeleteAssetRegionResponse struct {
	Deleted  bool   `json:"deleted"`
	ID       string `json:"id"`
	ChangeID string `json:"change_id,omitempty"`
}

// CompanionClientDTO exposes metadata about a paired external companion client.
// Plaintext tokens and token hashes are never exposed in this DTO.
type CompanionClientDTO struct {
	ID            string     `json:"id"`
	Name          string     `json:"name"`
	Kind          string     `json:"kind"` // "clipper" | "raycast" | "shortcuts" | "custom"
	AllowedOrigin string     `json:"allowed_origin,omitempty"`
	Scopes        []string   `json:"scopes"`
	CreatedAt     time.Time  `json:"created_at"`
	LastUsedAt    *time.Time `json:"last_used_at,omitempty"`
	RevokedAt     *time.Time `json:"revoked_at,omitempty"`
}

// ListCompanionClientsResponse is returned by GET /api/v1/companion/clients.
type ListCompanionClientsResponse struct {
	Items []CompanionClientDTO `json:"items"`
}

// CreatePairingChallengeRequest is the body for POST /api/v1/companion/pair:start.
type CreatePairingChallengeRequest struct {
	Name   string   `json:"name"`
	Kind   string   `json:"kind,omitempty"`
	Scopes []string `json:"scopes,omitempty"`
}

// PairingChallengeDTO describes an in-flight or resolved companion pairing challenge.
// Token is populated at most once on GET /api/v1/companion/pair/{challenge_id} after approval.
type PairingChallengeDTO struct {
	ChallengeID   string              `json:"challenge_id"`
	Code          string              `json:"code"`
	Name          string              `json:"name"`
	Kind          string              `json:"kind"`
	AllowedOrigin string              `json:"allowed_origin,omitempty"`
	Scopes        []string            `json:"scopes"`
	Status        string              `json:"status"` // "pending" | "approved" | "denied" | "expired" | "claimed"
	Approved      bool                `json:"approved,omitempty"`
	Denied        bool                `json:"denied,omitempty"`
	ExpiresAt     time.Time           `json:"expires_at"`
	CreatedAt     time.Time           `json:"created_at"`
	Token         string              `json:"token,omitempty"`
	ClientID      string              `json:"client_id,omitempty"`
	Client        *CompanionClientDTO `json:"client,omitempty"`
}

// ApprovePairingRequest is the body for POST /api/v1/companion/pair/{challenge_id}:approve.
type ApprovePairingRequest struct {
	Code     string   `json:"code,omitempty"`
	Approved *bool    `json:"approved,omitempty"`
	Deny     bool     `json:"deny,omitempty"`
	Name     string   `json:"name,omitempty"`
	Scopes   []string `json:"scopes,omitempty"`
}

// WatchFolderConfigDTO describes a host-local auto-ingest watch folder rule.
type WatchFolderConfigDTO struct {
	ID            string     `json:"id"`
	Path          string     `json:"path"`
	CollectionID  string     `json:"collection_id,omitempty"`
	Tags          []string   `json:"tags"`
	Stage         string     `json:"stage,omitempty"`
	Recursive     bool       `json:"recursive"`
	Enabled       bool       `json:"enabled"`
	Paused        bool       `json:"paused"`
	CreatedAt     time.Time  `json:"created_at"`
	LastScanAt    *time.Time `json:"last_scan_at,omitempty"`
	ImportedCount int        `json:"imported_count,omitempty"`
}

// ListWatchFoldersResponse is returned by GET /api/v1/watch/folders.
type ListWatchFoldersResponse struct {
	Items []WatchFolderConfigDTO `json:"items"`
}

// CreateWatchFolderRequest is the body for POST /api/v1/watch/folders.
type CreateWatchFolderRequest struct {
	Path         string   `json:"path"`
	CollectionID string   `json:"collection_id,omitempty"`
	Tags         []string `json:"tags,omitempty"`
	Stage        string   `json:"stage,omitempty"`
	Recursive    bool     `json:"recursive,omitempty"`
	Enabled      *bool    `json:"enabled,omitempty"`
}

// UpdateWatchFolderRequest is the body for PATCH /api/v1/watch/folders/{id}.
type UpdateWatchFolderRequest struct {
	CollectionID *string   `json:"collection_id,omitempty"`
	Tags         *[]string `json:"tags,omitempty"`
	Stage        *string   `json:"stage,omitempty"`
	Recursive    *bool     `json:"recursive,omitempty"`
	Enabled      *bool     `json:"enabled,omitempty"`
	Paused       *bool     `json:"paused,omitempty"`
}

// WatchScanResultDTO reports the outcome of one watch-folder scan pass.
type WatchScanResultDTO struct {
	FolderID     string   `json:"folder_id,omitempty"`
	Scanned      int      `json:"scanned"`
	Ingested     int      `json:"ingested"`
	Deduplicated int      `json:"deduplicated"`
	Skipped      int      `json:"skipped"`
	Rejected     int      `json:"rejected"`
	Errors       int      `json:"errors"`
	AssetIDs     []string `json:"asset_ids,omitempty"`
}

// DiagnosticBundleSummaryDTO summarizes a redacted `weft doctor --bundle` archive.
type DiagnosticBundleSummaryDTO struct {
	GeneratedAt    time.Time `json:"generated_at"`
	Version        string    `json:"version"`
	SchemaVersion  int       `json:"schema_version"`
	Platform       string    `json:"platform"`
	RedactedFields int       `json:"redacted_fields"`
	IncludedFiles  []string  `json:"included_files"`
}
