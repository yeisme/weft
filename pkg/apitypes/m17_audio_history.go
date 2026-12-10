package apitypes

type AudioTrackDTO struct {
	AssetID        string    `json:"asset_id"`
	Title          string    `json:"title"`
	Artist         string    `json:"artist"`
	Album          string    `json:"album"`
	AlbumArtist    string    `json:"album_artist"`
	TrackNum       int       `json:"track_num"`
	DiscNum        int       `json:"disc_num"`
	Genre          string    `json:"genre"`
	ReleaseYear    int       `json:"release_year"`
	Codec          string    `json:"codec"`
	SampleRate     int       `json:"sample_rate"`
	BitDepth       int       `json:"bit_depth"`
	BitrateKbps    int       `json:"bitrate_kbps"`
	Channels       int       `json:"channels"`
	IsHiRes        bool      `json:"is_hires"`
	DurationMS     int64     `json:"duration_ms"`
	CoverAssetID   string    `json:"cover_asset_id,omitempty"`
	CoverURL       string    `json:"cover_url,omitempty"`
	AudioURL       string    `json:"audio_url"`
	AccentColor    string    `json:"accent_color"`
	Palette        []string  `json:"palette,omitempty"`
	WaveformPeaks  []float64 `json:"waveform_peaks"`
	LyricsLRC      string    `json:"lyrics_lrc"`
	PlayCount      int       `json:"play_count"`
	LastPositionMS int64     `json:"last_position_ms"`
	LastPlayedAt   string    `json:"last_played_at,omitempty"`
	Rating         int       `json:"rating"`
	Tags           []string  `json:"tags"`
	SyncedDevices  []string  `json:"synced_devices,omitempty"`
	UpdatedAt      string    `json:"updated_at"`
}

type AudioAlbumDTO struct {
	ID              string   `json:"id"`
	Name            string   `json:"name"`
	Artist          string   `json:"artist"`
	Year            int      `json:"year"`
	CoverURL        string   `json:"cover_url,omitempty"`
	AccentColor     string   `json:"accent_color"`
	TrackIDs        []string `json:"track_ids"`
	TrackCount      int      `json:"track_count"`
	TotalDurationMS int64    `json:"total_duration_ms"`
	IsHiRes         bool     `json:"is_hires"`
}

type AudioArtistDTO struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	CoverURL    string   `json:"cover_url,omitempty"`
	AccentColor string   `json:"accent_color"`
	AlbumCount  int      `json:"album_count"`
	TrackCount  int      `json:"track_count"`
	TrackIDs    []string `json:"track_ids"`
}

type AudioPlaylistDTO struct {
	ID              string   `json:"id"`
	Name            string   `json:"name"`
	Description     string   `json:"description"`
	CoverAssetID    string   `json:"cover_asset_id,omitempty"`
	CoverURL        string   `json:"cover_url,omitempty"`
	AccentColor     string   `json:"accent_color"`
	TrackIDs        []string `json:"track_ids"`
	TrackCount      int      `json:"track_count"`
	TotalDurationMS int64    `json:"total_duration_ms"`
	CreatedAt       string   `json:"created_at"`
	UpdatedAt       string   `json:"updated_at"`
}

type AudioLibraryResponse struct {
	Tracks        []AudioTrackDTO    `json:"tracks"`
	Albums        []AudioAlbumDTO    `json:"albums"`
	Artists       []AudioArtistDTO   `json:"artists"`
	Playlists     []AudioPlaylistDTO `json:"playlists"`
	SyncedDevices []string           `json:"synced_devices"`
	HiResCount    int                `json:"hires_count"`
}

type PatchAudioTrackRequest struct {
	Title        *string `json:"title,omitempty"`
	Artist       *string `json:"artist,omitempty"`
	Album        *string `json:"album,omitempty"`
	AlbumArtist  *string `json:"album_artist,omitempty"`
	TrackNum     *int    `json:"track_num,omitempty"`
	DiscNum      *int    `json:"disc_num,omitempty"`
	Genre        *string `json:"genre,omitempty"`
	ReleaseYear  *int    `json:"release_year,omitempty"`
	CoverAssetID *string `json:"cover_asset_id,omitempty"`
	AccentColor  *string `json:"accent_color,omitempty"`
	LyricsLRC    *string `json:"lyrics_lrc,omitempty"`
}

type RecordTrackPlayRequest struct {
	PositionMS    *int64 `json:"position_ms,omitempty"`
	IncrementPlay bool   `json:"increment_play,omitempty"`
}

type CreateAudioPlaylistRequest struct {
	Name         string   `json:"name"`
	Description  string   `json:"description,omitempty"`
	CoverAssetID string   `json:"cover_asset_id,omitempty"`
	AccentColor  string   `json:"accent_color,omitempty"`
	TrackIDs     []string `json:"track_ids,omitempty"`
}

type PatchAudioPlaylistRequest struct {
	Name         *string `json:"name,omitempty"`
	Description  *string `json:"description,omitempty"`
	CoverAssetID *string `json:"cover_asset_id,omitempty"`
	AccentColor  *string `json:"accent_color,omitempty"`
}

type ReplacePlaylistItemsRequest struct {
	TrackIDs []string `json:"track_ids"`
}

type ChangesRedoRequest struct {
	ChangeID string `json:"change_id,omitempty"`
}

type ChangesRedoResponse struct {
	ChangeID      string `json:"change_id"`
	RestoredCount int    `json:"restored_count"`
}

type TrashAssetDTO struct {
	ID                string   `json:"id"`
	Title             string   `json:"title"`
	MediaKind         string   `json:"media_kind"`
	Stage             string   `json:"stage"`
	ThumbURL          string   `json:"thumb_url,omitempty"`
	Tags              []string `json:"tags"`
	DeletedAt         string   `json:"deleted_at"`
	RetentionDaysLeft int      `json:"retention_days_left"`
}

type ListTrashResponse struct {
	Items []TrashAssetDTO `json:"items"`
	Total int             `json:"total"`
}

type RestoreTrashRequest struct {
	AssetIDs []string `json:"asset_ids"`
}

type RestoreTrashResponse struct {
	RestoredIDs   []string `json:"restored_ids"`
	RestoredCount int      `json:"restored_count"`
}

type ProjectRevisionDTO struct {
	ID          string `json:"id"`
	ProjectID   string `json:"project_id"`
	Title       string `json:"title"`
	Summary     string `json:"summary"`
	MarkdownDoc string `json:"markdown_doc"`
	Actor       string `json:"actor"`
	Reason      string `json:"reason"`
	CharCount   int    `json:"char_count"`
	CreatedAt   string `json:"created_at"`
}

type ListProjectRevisionsResponse struct {
	Items []ProjectRevisionDTO `json:"items"`
}

type ProjectBacklinkDTO struct {
	SourceKind string `json:"source_kind"`
	SourceID   string `json:"source_id"`
	Title      string `json:"title"`
	Excerpt    string `json:"excerpt"`
	Route      string `json:"route"`
	Relation   string `json:"relation"`
	UpdatedAt  string `json:"updated_at,omitempty"`
}

type ProjectBacklinksResponse struct {
	ProjectID string               `json:"project_id"`
	Items     []ProjectBacklinkDTO `json:"items"`
	Total     int                  `json:"total"`
}
