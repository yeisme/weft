DROP INDEX IF EXISTS idx_collections_parent_id;
ALTER TABLE collections DROP COLUMN parent_id;
