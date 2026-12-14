CREATE TABLE IF NOT EXISTS project_shares (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES creator_projects(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  title_override TEXT NOT NULL DEFAULT '',
  locale TEXT NOT NULL DEFAULT 'auto',
  show_toc INTEGER NOT NULL DEFAULT 1,
  allow_download INTEGER NOT NULL DEFAULT 1,
  passcode_hash TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL DEFAULT '',
  revoked_at TEXT NOT NULL DEFAULT '',
  view_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_project_shares_project ON project_shares(project_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_project_shares_token ON project_shares(token);
