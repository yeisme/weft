-- Wave 1: Asset Region Annotations & Paired Companion Clients
-- companion_clients stores ONLY SHA-256 token hashes (never plaintext tokens)
-- and is strictly host-local (excluded from .weftpack and LAN/Cloud sync).

CREATE TABLE IF NOT EXISTS asset_regions (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'rect' CHECK(kind IN ('rect','pin')),
  x REAL NOT NULL CHECK(x >= 0.0 AND x <= 1.0),
  y REAL NOT NULL CHECK(y >= 0.0 AND y <= 1.0),
  w REAL NOT NULL DEFAULT 0 CHECK(w >= 0.0 AND w <= 1.0),
  h REAL NOT NULL DEFAULT 0 CHECK(h >= 0.0 AND h <= 1.0),
  label TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  color_hex TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  linked_ref TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_asset_regions_asset ON asset_regions(asset_id, created_at ASC);

CREATE TABLE IF NOT EXISTS companion_clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'custom' CHECK(kind IN ('clipper','raycast','shortcuts','custom')),
  allowed_origin TEXT NOT NULL DEFAULT '',
  scopes_json TEXT NOT NULL DEFAULT '["capture","read"]',
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_companion_clients_origin ON companion_clients(allowed_origin);
