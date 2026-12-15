-- 014: export-only share ledger
CREATE TABLE IF NOT EXISTS share_series (
  id TEXT PRIMARY KEY,
  source_kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL CHECK(visibility IN ('public','unlisted','sealed')),
  locale TEXT NOT NULL DEFAULT 'bilingual',
  teaser_json TEXT NOT NULL DEFAULT '{}',
  site_url TEXT NOT NULL DEFAULT '',
  latest_version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS share_versions (
  series_id TEXT NOT NULL REFERENCES share_series(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK(version > 0),
  exported_at TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  asset_count INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(series_id, version)
);
CREATE TABLE IF NOT EXISTS share_codes (
  id TEXT PRIMARY KEY,
  series_id TEXT NOT NULL REFERENCES share_series(id) ON DELETE CASCADE,
  code BLOB NOT NULL,
  code_id TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  revoked_at TEXT NOT NULL DEFAULT '',
  UNIQUE(series_id, code_id)
);
CREATE TABLE IF NOT EXISTS imported_shares (
  pack_id TEXT PRIMARY KEY,
  creator_public_key BLOB NOT NULL,
  fingerprint TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  imported_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_share_versions_series ON share_versions(series_id, version DESC);
CREATE INDEX IF NOT EXISTS idx_share_codes_series ON share_codes(series_id, created_at DESC);
