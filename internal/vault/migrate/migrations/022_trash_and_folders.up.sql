-- 022: folders keep an order, a pin and a note, and lie in the trash as they are: row, members and subfolders.
-- Until now a deleted folder lived only in the last 100 entries of the change log.
ALTER TABLE collections ADD COLUMN position     REAL NOT NULL DEFAULT 0;  -- among its siblings
ALTER TABLE collections ADD COLUMN pin_position REAL NOT NULL DEFAULT 0;  -- among the pinned ones, 0 when it is not pinned
ALTER TABLE collections ADD COLUMN note         TEXT NOT NULL DEFAULT '';
ALTER TABLE collections ADD COLUMN deleted_at   TEXT NOT NULL DEFAULT ''; -- empty while the folder is in use
ALTER TABLE collections ADD COLUMN trash_root   TEXT NOT NULL DEFAULT ''; -- the folder it went into the trash with, itself for that folder
ALTER TABLE assets      ADD COLUMN trash_root   TEXT NOT NULL DEFAULT ''; -- the folder it went into the trash with, empty when it went alone

-- The order people see today: smart folders and folders by the time they were made.
UPDATE collections SET position = 1024.0 * (
  SELECT COUNT(*) FROM collections s
  WHERE s.parent_id = collections.parent_id
    AND (s.kind = 'smart') = (collections.kind = 'smart')
    AND (s.created_at < collections.created_at OR (s.created_at = collections.created_at AND s.id <= collections.id))
);

CREATE INDEX IF NOT EXISTS collections_in_trash ON collections(trash_root) WHERE deleted_at != '';
CREATE INDEX IF NOT EXISTS assets_in_trash ON assets(deleted_at) WHERE deleted_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS trash_settings (
  id              INTEGER PRIMARY KEY CHECK (id = 1),
  auto_clear_days INTEGER NOT NULL DEFAULT 0 CHECK (auto_clear_days IN (0, 7, 30, 90)),  -- 0: nothing is ever cleared on its own
  updated_at      TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO trash_settings (id) VALUES (1);
