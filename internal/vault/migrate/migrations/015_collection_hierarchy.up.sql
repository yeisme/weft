-- 015: hierarchical manual folders (parent_id on collections)
ALTER TABLE collections ADD COLUMN parent_id TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_collections_parent_id ON collections(parent_id);
