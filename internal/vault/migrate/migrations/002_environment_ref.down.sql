-- Preserve asset rowids (FTS), foreign keys and all dependent records.
DROP INDEX assets_slot_qa;
ALTER TABLE assets RENAME COLUMN slot TO previous_slot;
ALTER TABLE assets ADD COLUMN slot TEXT CHECK(slot IN(
     'head_core','body_core','surface_coat','wearable','accessory',
     'extension_part','semantic_object','environment_shell','preview'));
UPDATE assets SET slot = CASE previous_slot WHEN 'environment_ref' THEN 'environment_shell' ELSE previous_slot END;
ALTER TABLE assets DROP COLUMN previous_slot;
CREATE INDEX assets_slot_qa ON assets(slot, qa_status) WHERE deleted_at IS NULL;
