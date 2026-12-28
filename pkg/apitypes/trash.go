package apitypes

import "time"

// TrashPlaceDTO is a folder a trashed thing goes back into.
type TrashPlaceDTO struct {
	ID   string `json:"id"`
	Path string `json:"path"` // "Objects / Bronze"
	// Live is false while that folder lies in the trash itself. The thing then goes back to the library only.
	Live bool `json:"live"`
}

// TrashAssetDTO is one asset in the trash.
type TrashAssetDTO struct {
	ID        string   `json:"id"`
	Title     string   `json:"title"`
	MediaKind string   `json:"media_kind"`
	Stage     string   `json:"stage"`
	ThumbURL  string   `json:"thumb_url,omitempty"`
	Tags      []string `json:"tags"`
	DeletedAt string   `json:"deleted_at"`
	// RetentionDaysLeft is missing when nothing clears the trash on its own.
	RetentionDaysLeft *int            `json:"retention_days_left,omitempty"`
	From              []TrashPlaceDTO `json:"from"`
	// Asset is the whole asset as it was. Its addresses carry trashed=1 and work while it lies here.
	Asset AssetDTO `json:"asset"`
}

// TrashFolderDTO is a folder in the trash, with everything that went along.
type TrashFolderDTO struct {
	ID    string `json:"id"`
	Kind  string `json:"kind"` // "folder" | "smart"
	Name  string `json:"name"`
	Icon  string `json:"icon,omitempty"`
	Color string `json:"color,omitempty"`
	Note  string `json:"note,omitempty"`
	// ParentPath is where it goes back to, "" for the top level.
	ParentPath string `json:"parent_path,omitempty"`
	DeletedAt  string `json:"deleted_at"`
	// AssetCount and FolderCount count what went into the trash with it, at any depth below it. ItemCount counts the assets
	// filed there that stayed in the library.
	ItemCount         int      `json:"item_count"`
	AssetCount        int      `json:"asset_count"`
	FolderCount       int      `json:"folder_count"`
	PreviewURLs       []string `json:"preview_urls"` // up to 4 small pictures, newest first
	RetentionDaysLeft *int     `json:"retention_days_left,omitempty"`
}

// TrashStepDTO is a folder on the way to the one that is shown.
type TrashStepDTO struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// ListTrashResponse is returned by GET /api/v1/vault/trash. Things that went in with a folder are not listed one by one:
// ?in=<folder id> lists what lies right inside that folder, which may itself lie in another one.
type ListTrashResponse struct {
	Items      []TrashAssetDTO  `json:"items"`
	Folders    []TrashFolderDTO `json:"folders"` // all of them on the first page, none on later ones
	Total      int              `json:"total"`   // entries in this list: items and folders, not only this page
	NextCursor string           `json:"next_cursor,omitempty"`

	// With ?in= only: the folder itself, and those above it, from the entry of the trash down.
	Folder *TrashFolderDTO `json:"folder,omitempty"`
	Trail  []TrashStepDTO  `json:"trail,omitempty"`

	// About the whole trash, whatever part was asked for.
	EntryCount    int   `json:"entry_count"` // what lies here on its own; the number beside the trash in Studio
	AssetCount    int   `json:"asset_count"` // every asset, those inside folders included
	FolderCount   int   `json:"folder_count"`
	FreesBytes    int64 `json:"frees_bytes"` // what emptying it gives back on disk
	AutoClearDays int   `json:"auto_clear_days"`
}

// TrashRequest is the body for POST /api/v1/vault/trash. Everything in it moves in one step and is undone in one step.
type TrashRequest struct {
	AssetIDs  []string `json:"asset_ids,omitempty"`
	FolderIDs []string `json:"folder_ids,omitempty"`
	// WithAssets also takes the assets that lie in these folders and in no other one.
	WithAssets bool `json:"with_assets,omitempty"`
	// KeepSubfolders moves subfolders up to the parent instead of taking them along.
	KeepSubfolders bool `json:"keep_subfolders,omitempty"`
}

type TrashResponse struct {
	ChangeID  string   `json:"change_id,omitempty"` // for changes:undo and changes:redo; empty when nothing moved
	AssetIDs  []string `json:"asset_ids"`
	FolderIDs []string `json:"folder_ids"` // subfolders included
	// KeptAssets lie in the folders and in another one as well, so they stay. Only with WithAssets.
	KeptAssets int `json:"kept_assets"`
}

// RestoreTrashRequest is the body for POST /api/v1/vault/trash:restore. A folder brings back all that went with it.
type RestoreTrashRequest struct {
	AssetIDs  []string `json:"asset_ids,omitempty"`
	FolderIDs []string `json:"folder_ids,omitempty"`
	All       bool     `json:"all,omitempty"`
	// Into files the assets in this folder as well, and puts the folders under it.
	Into string `json:"into,omitempty"`
}

type RestoreTrashResponse struct {
	RestoredIDs     []string `json:"restored_ids"`
	RestoredCount   int      `json:"restored_count"` // assets
	RestoredFolders []string `json:"restored_folder_ids"`
	ChangeID        string   `json:"change_id,omitempty"`
}

// EmptyTrashRequest is the body for POST /api/v1/vault/trash:empty. It cannot be undone.
type EmptyTrashRequest struct {
	AssetIDs  []string `json:"asset_ids,omitempty"`
	FolderIDs []string `json:"folder_ids,omitempty"`
	All       bool     `json:"all,omitempty"`
	// Before is required with All: the newest deleted_at the person has seen. What came in later stays.
	Before string `json:"before,omitempty"`
}

type EmptyTrashResponse struct {
	// Deleted is the entry that was asked for by its address, once it is gone: DELETE /api/v1/vault/trash/{id} only.
	Deleted     string         `json:"deleted,omitempty"`
	AssetCount  int            `json:"asset_count"`
	FolderCount int            `json:"folder_count"`
	FreedBytes  int64          `json:"freed_bytes"`
	Kept        []TrashKeptDTO `json:"kept"` // could not go, and why
}

type TrashKeptDTO struct {
	ID     string `json:"id"`
	Title  string `json:"title"`
	Reason string `json:"reason"` // "evidence": the recorded output of a render
}

// TrashSettingsDTO is read and written at /api/v1/vault/trash/settings.
type TrashSettingsDTO struct {
	AutoClearDays int `json:"auto_clear_days"` // 0 (never), 7, 30 or 90
}

// MoveCollectionsRequest is the body for POST /api/v1/vault/collections:move.
type MoveCollectionsRequest struct {
	IDs      []string `json:"ids"` // in the order they are to stand
	ParentID string   `json:"parent_id"`
	BeforeID string   `json:"before_id,omitempty"` // the sibling they go in front of; the end when empty
}

// PinCollectionsRequest is the body for POST /api/v1/vault/collections:pin. It also puts pinned ones in order.
type PinCollectionsRequest struct {
	IDs      []string `json:"ids"`
	Pinned   bool     `json:"pinned"`
	BeforeID string   `json:"before_id,omitempty"`
}

type CollectionsChangedResponse struct {
	Items    []CollectionDTO `json:"items"` // the ones that changed
	ChangeID string          `json:"change_id,omitempty"`
}

// PlaceShareDTO is one kind or format in a place.
type PlaceShareDTO struct {
	Value     string `json:"value"`
	Count     int    `json:"count"`
	SizeBytes int64  `json:"size_bytes"`
}

// PlaceSummaryResponse is returned by GET /api/v1/vault/summary, which takes the filters of GET /api/v1/vault/assets.
// It says what lies in one place: the library, a folder, a smart folder or a search.
type PlaceSummaryResponse struct {
	Total           int              `json:"total"`
	SizeBytes       int64            `json:"size_bytes"`
	Kinds           []PlaceShareDTO  `json:"kinds"`   // largest count first
	Formats         []PlaceShareDTO  `json:"formats"` // at most 8
	Tags            []FacetBucketDTO `json:"tags"`    // at most 12, without the ones Weft writes itself
	Sites           []FacetBucketDTO `json:"sites"`   // where links came from, at most 6
	Colors          []string         `json:"colors"`  // at most 8
	Untagged        int              `json:"untagged"`
	OldestAt        *time.Time       `json:"oldest_at,omitempty"`
	NewestAt        *time.Time       `json:"newest_at,omitempty"`
	ChangedAt       *time.Time       `json:"changed_at,omitempty"`
	PreviewAssetIDs []string         `json:"preview_asset_ids"` // at most 6 that have a picture, newest first
}
