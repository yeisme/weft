package domain

const MediaAudio = "audio"

type AudioTrack struct {
	AssetID                                                                               string `json:"asset_id"`
	Title, Artist, Album, AlbumArtist, Genre, Codec, CoverAssetID, AccentColor, LyricsLRC string
	TrackNum, DiscNum, ReleaseYear, SampleRate, BitDepth, BitrateKbps, Channels           int
	IsHiRes                                                                               bool
	DurationMS                                                                            int64
	WaveformPeaks                                                                         []float64
	PlayCount                                                                             int
	LastPositionMS                                                                        int64
	LastPlayedAt                                                                          string
	UpdatedAt                                                                             string
}

type AudioPlaylist struct {
	ID, Name, Description, CoverAssetID, AccentColor, CreatedAt, UpdatedAt string
	TrackIDs                                                               []string
}

type ProjectRevision struct {
	ID, ProjectID, Title, Summary, MarkdownDoc, Actor, Reason, CreatedAt string
	CharCount                                                            int
}
