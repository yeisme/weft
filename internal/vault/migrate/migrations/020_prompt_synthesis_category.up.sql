-- The form has offered the category "synthesis" all along, and the table refused it, so those prompts were filed under
-- "prototype". SQLite cannot change a CHECK in place, so the table is rebuilt with every row kept.
CREATE TABLE prompt_recipes_020 (
  id                   TEXT PRIMARY KEY,
  slug                 TEXT NOT NULL UNIQUE,
  title                TEXT NOT NULL,
  summary              TEXT NOT NULL DEFAULT '',
  category             TEXT NOT NULL DEFAULT 'prototype'
                       CHECK(category IN ('prototype','visual','deck','copy','critique','reverse','synthesis','general')),
  template_body        TEXT NOT NULL,
  variables_json       TEXT NOT NULL DEFAULT '[]',
  negative_constraints TEXT NOT NULL DEFAULT '',
  target_surface       TEXT NOT NULL DEFAULT 'prototype',
  model_hint           TEXT NOT NULL DEFAULT '',
  proof_asset_id       TEXT NOT NULL DEFAULT '',
  proof_screen_id      TEXT NOT NULL DEFAULT '',
  source_kind          TEXT NOT NULL DEFAULT 'manual'
                       CHECK(source_kind IN ('builtin','manual','distilled','reverse_prompt','prototype_winner')),
  tags_json            TEXT NOT NULL DEFAULT '[]',
  rating               INTEGER NOT NULL DEFAULT 0 CHECK(rating BETWEEN 0 AND 5),
  use_count            INTEGER NOT NULL DEFAULT 0,
  visibility           TEXT NOT NULL DEFAULT 'shareable'
                       CHECK(visibility IN ('shareable','private')),
  last_used_at         TEXT NOT NULL DEFAULT '',
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  deleted_at           TEXT
);
INSERT INTO prompt_recipes_020(id,slug,title,summary,category,template_body,variables_json,negative_constraints,target_surface,model_hint,proof_asset_id,proof_screen_id,source_kind,tags_json,rating,use_count,visibility,last_used_at,created_at,updated_at,deleted_at)
SELECT id,slug,title,summary,category,template_body,variables_json,negative_constraints,target_surface,model_hint,proof_asset_id,proof_screen_id,source_kind,tags_json,rating,use_count,visibility,last_used_at,created_at,updated_at,deleted_at FROM prompt_recipes;
DROP TABLE prompt_recipes;
ALTER TABLE prompt_recipes_020 RENAME TO prompt_recipes;
