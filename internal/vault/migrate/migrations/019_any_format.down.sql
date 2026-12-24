ALTER TABLE assets DROP COLUMN original_name;
DROP TABLE IF EXISTS blob_text;
DROP INDEX IF EXISTS blob_facts_waiting;
DROP INDEX IF EXISTS blob_facts_family;
-- Dropping the table also removes preview_w and preview_h.
DROP TABLE IF EXISTS blob_facts;
