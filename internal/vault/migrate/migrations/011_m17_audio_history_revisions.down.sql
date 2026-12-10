DROP INDEX IF EXISTS project_revisions_proj_idx;
DROP TABLE IF EXISTS project_revisions;
DROP TABLE IF EXISTS audio_playlist_items;
DROP TABLE IF EXISTS audio_playlists;
DROP TABLE IF EXISTS audio_tracks;
ALTER TABLE change_log DROP COLUMN undone_at;
ALTER TABLE change_log DROP COLUMN redo_payload_json;
ALTER TABLE change_log DROP COLUMN entity_kind;
