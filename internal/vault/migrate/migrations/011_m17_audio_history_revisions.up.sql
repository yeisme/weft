CREATE TABLE IF NOT EXISTS audio_tracks (
  asset_id TEXT PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
  artist TEXT NOT NULL DEFAULT '', album TEXT NOT NULL DEFAULT '', album_artist TEXT NOT NULL DEFAULT '',
  track_num INTEGER NOT NULL DEFAULT 0, disc_num INTEGER NOT NULL DEFAULT 1, genre TEXT NOT NULL DEFAULT '',
  release_year INTEGER NOT NULL DEFAULT 0, codec TEXT NOT NULL DEFAULT '', sample_rate INTEGER NOT NULL DEFAULT 0,
  bit_depth INTEGER NOT NULL DEFAULT 0, bitrate_kbps INTEGER NOT NULL DEFAULT 0, channels INTEGER NOT NULL DEFAULT 0,
  is_hires INTEGER NOT NULL DEFAULT 0, cover_asset_id TEXT NOT NULL DEFAULT '', accent_color TEXT NOT NULL DEFAULT '',
  waveform_json TEXT NOT NULL DEFAULT '[]', lyrics_lrc TEXT NOT NULL DEFAULT '', play_count INTEGER NOT NULL DEFAULT 0,
  last_position_ms INTEGER NOT NULL DEFAULT 0, last_played_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audio_playlists (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', cover_asset_id TEXT NOT NULL DEFAULT '',
  accent_color TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audio_playlist_items (
  playlist_id TEXT NOT NULL REFERENCES audio_playlists(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  position REAL NOT NULL DEFAULT 0, added_at TEXT NOT NULL, PRIMARY KEY (playlist_id, asset_id)
);
CREATE TABLE IF NOT EXISTS project_revisions (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES creator_projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', markdown_doc TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT 'user', reason TEXT NOT NULL DEFAULT 'edit', char_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS project_revisions_proj_idx ON project_revisions(project_id, created_at DESC);
ALTER TABLE change_log ADD COLUMN entity_kind TEXT NOT NULL DEFAULT 'asset';
ALTER TABLE change_log ADD COLUMN redo_payload_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE change_log ADD COLUMN undone_at TEXT NOT NULL DEFAULT '';
