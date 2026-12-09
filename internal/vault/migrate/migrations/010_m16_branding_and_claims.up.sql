ALTER TABLE creator_projects ADD COLUMN hide_branding INTEGER NOT NULL DEFAULT 0;
ALTER TABLE creator_projects ADD COLUMN custom_footer TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS identity_claims (
  id TEXT PRIMARY KEY,
  from_user_id TEXT NOT NULL,
  to_user_id TEXT NOT NULL,
  migrated_workspaces INTEGER NOT NULL DEFAULT 0,
  migrated_devices INTEGER NOT NULL DEFAULT 0,
  migrated_oplog INTEGER NOT NULL DEFAULT 0,
  claimed_at TEXT NOT NULL
);
