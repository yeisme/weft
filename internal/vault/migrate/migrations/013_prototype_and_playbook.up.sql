-- 013: Prototype Studio & Designer Playbook Compounding Engine

-- 1. Portable Design Systems (DESIGN.md + tokens.css)
CREATE TABLE IF NOT EXISTS design_systems (
  id              TEXT PRIMARY KEY,
  slug            TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL,
  category        TEXT NOT NULL DEFAULT 'general',
  summary         TEXT NOT NULL DEFAULT '',
  source_kind     TEXT NOT NULL DEFAULT 'manual'
                  CHECK(source_kind IN ('builtin','moodboard','url','manual','import')),
  source_ref_json TEXT NOT NULL DEFAULT '{}',
  design_md       TEXT NOT NULL DEFAULT '',
  tokens_css      TEXT NOT NULL DEFAULT '',
  tokens_json     TEXT NOT NULL DEFAULT '{}',
  is_default      INTEGER NOT NULL DEFAULT 0,
  revision        INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

-- 2. Prototypes & Interactive Artifacts (S1 Prototypes / S3 Decks / S4 Decision Rooms / S5 Visual Kits / S6 Micro-Tools)
CREATE TABLE IF NOT EXISTS prototypes (
  id                      TEXT PRIMARY KEY,
  slug                    TEXT NOT NULL UNIQUE,
  title                   TEXT NOT NULL,
  summary                 TEXT NOT NULL DEFAULT '',
  artifact_kind           TEXT NOT NULL DEFAULT 'prototype'
                          CHECK(artifact_kind IN ('prototype','deck','decision_room','visual_kit','micro_tool')),
  device_type             TEXT NOT NULL DEFAULT 'desktop'
                          CHECK(device_type IN ('desktop','mobile','tablet','responsive','slide_16_9','social_4_5','square_1_1','email_600')),
  design_system_id        TEXT REFERENCES design_systems(id) ON DELETE SET NULL,
  project_id              TEXT REFERENCES creator_projects(id) ON DELETE SET NULL,
  topic_id                TEXT REFERENCES topics(id) ON DELETE SET NULL,
  canvas_board_id         TEXT NOT NULL DEFAULT '',
  entry_screen_id         TEXT NOT NULL DEFAULT '',
  linked_asset_ids_json   TEXT NOT NULL DEFAULT '[]',
  linked_pattern_ids_json TEXT NOT NULL DEFAULT '[]',
  flow_json               TEXT NOT NULL DEFAULT '[]',
  tweaks_state_json       TEXT NOT NULL DEFAULT '{}',
  agent_id                TEXT NOT NULL DEFAULT 'weft-byok',
  tags_json               TEXT NOT NULL DEFAULT '[]',
  active_revision         INTEGER NOT NULL DEFAULT 1,
  created_at              TEXT NOT NULL,
  updated_at              TEXT NOT NULL,
  deleted_at              TEXT
);

-- 3. Prototype Screens, Slides & Variant Branches (HTML stored in CAS)
CREATE TABLE IF NOT EXISTS prototype_screens (
  id                 TEXT PRIMARY KEY,
  prototype_id       TEXT NOT NULL REFERENCES prototypes(id) ON DELETE CASCADE,
  parent_screen_id   TEXT NOT NULL DEFAULT '',
  variant_kind       TEXT NOT NULL DEFAULT ''
                     CHECK(variant_kind IN ('','refine','explore','reimagine','custom')),
  title              TEXT NOT NULL,
  slug               TEXT NOT NULL,
  device_type        TEXT NOT NULL DEFAULT 'desktop'
                     CHECK(device_type IN ('desktop','mobile','tablet','responsive','slide_16_9','social_4_5','square_1_1','email_600')),
  position           REAL NOT NULL DEFAULT 0,
  x                  REAL NOT NULL DEFAULT 0,
  y                  REAL NOT NULL DEFAULT 0,
  w                  REAL NOT NULL DEFAULT 390,
  h                  REAL NOT NULL DEFAULT 844,
  html_blob_sha256   TEXT NOT NULL DEFAULT '',
  tweaks_schema_json TEXT NOT NULL DEFAULT '[]',
  states_json        TEXT NOT NULL DEFAULT '["default"]',
  critique_json      TEXT NOT NULL DEFAULT '{}',
  revision           INTEGER NOT NULL DEFAULT 1,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  UNIQUE(prototype_id, slug)
);

-- 4. Immutable Screen Revisions
CREATE TABLE IF NOT EXISTS prototype_revisions (
  id               TEXT PRIMARY KEY,
  prototype_id     TEXT NOT NULL REFERENCES prototypes(id) ON DELETE CASCADE,
  screen_id        TEXT NOT NULL REFERENCES prototype_screens(id) ON DELETE CASCADE,
  revision_no      INTEGER NOT NULL,
  html_blob_sha256 TEXT NOT NULL,
  prompt           TEXT NOT NULL DEFAULT '',
  agent_slug       TEXT NOT NULL DEFAULT '',
  diff_summary     TEXT NOT NULL DEFAULT '',
  created_at       TEXT NOT NULL
);

-- 5. Element-Pinned Prototype Annotations
CREATE TABLE IF NOT EXISTS prototype_annotations (
  id                   TEXT PRIMARY KEY,
  prototype_id         TEXT NOT NULL REFERENCES prototypes(id) ON DELETE CASCADE,
  screen_id            TEXT NOT NULL REFERENCES prototype_screens(id) ON DELETE CASCADE,
  selector             TEXT NOT NULL DEFAULT '',
  element_label        TEXT NOT NULL DEFAULT '',
  x_pct                REAL NOT NULL DEFAULT 0,
  y_pct                REAL NOT NULL DEFAULT 0,
  author               TEXT NOT NULL DEFAULT 'creator',
  body                 TEXT NOT NULL,
  status               TEXT NOT NULL DEFAULT 'open'
                       CHECK(status IN ('open','queued','resolved')),
  resolved_revision_id TEXT NOT NULL DEFAULT '',
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);

-- 6. Pattern & Feature Cards (Designer Playbook)
CREATE TABLE IF NOT EXISTS pattern_cards (
  id                       TEXT PRIMARY KEY,
  slug                     TEXT NOT NULL UNIQUE,
  title                    TEXT NOT NULL,
  summary                  TEXT NOT NULL DEFAULT '',
  user_flow_json           TEXT NOT NULL DEFAULT '[]',
  states_matrix_json       TEXT NOT NULL DEFAULT '{}',
  layout_notes_md          TEXT NOT NULL DEFAULT '',
  acceptance_json          TEXT NOT NULL DEFAULT '[]',
  snippet_html_blob_sha256 TEXT NOT NULL DEFAULT '',
  source_asset_ids_json    TEXT NOT NULL DEFAULT '[]',
  source_screen_id         TEXT NOT NULL DEFAULT '',
  tags_json                TEXT NOT NULL DEFAULT '[]',
  rating                   INTEGER NOT NULL DEFAULT 0 CHECK(rating BETWEEN 0 AND 5),
  use_count                INTEGER NOT NULL DEFAULT 0,
  visibility               TEXT NOT NULL DEFAULT 'shareable'
                           CHECK(visibility IN ('shareable','private')),
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL,
  deleted_at               TEXT
);

-- 7. Parameterized Prompt Recipes (with visual proof & negative constraints)
CREATE TABLE IF NOT EXISTS prompt_recipes (
  id                   TEXT PRIMARY KEY,
  slug                 TEXT NOT NULL UNIQUE,
  title                TEXT NOT NULL,
  summary              TEXT NOT NULL DEFAULT '',
  category             TEXT NOT NULL DEFAULT 'prototype'
                       CHECK(category IN ('prototype','visual','deck','copy','critique','reverse','general')),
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

-- 8. Personal Taste Memory Rules (compiled to TASTE.md, private by default)
CREATE TABLE IF NOT EXISTS taste_rules (
  id                 TEXT PRIMARY KEY,
  kind               TEXT NOT NULL CHECK(kind IN ('prefer','avoid','craft')),
  scope              TEXT NOT NULL DEFAULT 'global',
  title              TEXT NOT NULL,
  rule_text          TEXT NOT NULL,
  rationale          TEXT NOT NULL DEFAULT '',
  evidence_refs_json TEXT NOT NULL DEFAULT '[]',
  confidence         REAL NOT NULL DEFAULT 1.0,
  enabled            INTEGER NOT NULL DEFAULT 1,
  private_only       INTEGER NOT NULL DEFAULT 1,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

-- 9. Distill Inbox (Approve-Before-Apply Knowledge Extraction Proposals)
CREATE TABLE IF NOT EXISTS distill_inbox (
  id               TEXT PRIMARY KEY,
  proposal_kind    TEXT NOT NULL
                   CHECK(proposal_kind IN ('pattern_card','prompt_recipe','taste_rule','tag_normalize','design_system')),
  trigger_source   TEXT NOT NULL DEFAULT 'manual',
  title            TEXT NOT NULL,
  summary          TEXT NOT NULL DEFAULT '',
  payload_json     TEXT NOT NULL DEFAULT '{}',
  source_refs_json TEXT NOT NULL DEFAULT '[]',
  status           TEXT NOT NULL DEFAULT 'pending'
                   CHECK(status IN ('pending','approved','dismissed')),
  committed_ref_id TEXT NOT NULL DEFAULT '',
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

-- 10. Six-Dimensional Scoped Tag Bilingual Aliases
CREATE TABLE IF NOT EXISTS tag_aliases (
  alias_key     TEXT PRIMARY KEY,
  canonical_key TEXT NOT NULL,
  locale        TEXT NOT NULL DEFAULT '',
  created_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_proto_screens_proto ON prototype_screens(prototype_id, position);
CREATE INDEX IF NOT EXISTS idx_proto_revs_screen ON prototype_revisions(screen_id, revision_no DESC);
CREATE INDEX IF NOT EXISTS idx_proto_ann_screen ON prototype_annotations(screen_id, status);
CREATE INDEX IF NOT EXISTS idx_distill_inbox_status ON distill_inbox(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_taste_rules_scope ON taste_rules(enabled, scope);
CREATE INDEX IF NOT EXISTS idx_tag_aliases_canon ON tag_aliases(canonical_key);

-- 11. Extend Spatial Canvas CHECK constraints to allow 'prototype' nodes & 'flow' edges transactionally.
CREATE TEMP TABLE _canvas_nodes_013_bak AS SELECT * FROM canvas_nodes;
CREATE TEMP TABLE _canvas_edges_013_bak AS SELECT * FROM canvas_edges;

DROP TABLE canvas_edges;
DROP TABLE canvas_nodes;

CREATE TABLE canvas_nodes (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL DEFAULT 'default',
  kind TEXT NOT NULL CHECK(kind IN ('task','asset','note','topic','digest','frame','prototype')),
  ref_id TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  body_md TEXT NOT NULL DEFAULT '',
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  w REAL NOT NULL DEFAULT 260,
  h REAL NOT NULL DEFAULT 150,
  color TEXT NOT NULL DEFAULT '',
  collapsed INTEGER NOT NULL DEFAULT 0,
  z_index INTEGER NOT NULL DEFAULT 1,
  meta_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX canvas_nodes_board_z ON canvas_nodes(board_id, z_index);

CREATE TABLE canvas_edges (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL DEFAULT 'default',
  source_node_id TEXT NOT NULL REFERENCES canvas_nodes(id) ON DELETE CASCADE,
  target_node_id TEXT NOT NULL REFERENCES canvas_nodes(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  style TEXT NOT NULL DEFAULT 'solid' CHECK(style IN ('solid','dashed','flow')),
  color TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX canvas_edges_board ON canvas_edges(board_id);

INSERT INTO canvas_nodes SELECT * FROM _canvas_nodes_013_bak;
INSERT INTO canvas_edges SELECT * FROM _canvas_edges_013_bak;

DROP TABLE _canvas_edges_013_bak;
DROP TABLE _canvas_nodes_013_bak;
