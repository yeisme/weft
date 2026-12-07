-- 005: Creator Workbench upgrade (backward-compatible on top of 001-004)

-- 1. Extend assets with Creator Lifecycle, Rating, 3-Source Capture & Instant Micro-Preview Excerpt
ALTER TABLE assets ADD COLUMN stage TEXT NOT NULL DEFAULT 'spark'
  CHECK(stage IN ('spark','curated','building','realized','monetized'));
ALTER TABLE assets ADD COLUMN rating INTEGER NOT NULL DEFAULT 0
  CHECK(rating BETWEEN 0 AND 5);
ALTER TABLE assets ADD COLUMN source_type TEXT NOT NULL DEFAULT 'local'
  CHECK(source_type IN ('local','web','ai_chat','cli','mcp','skill'));
ALTER TABLE assets ADD COLUMN source_url TEXT NOT NULL DEFAULT '';
ALTER TABLE assets ADD COLUMN summary TEXT NOT NULL DEFAULT '';
ALTER TABLE assets ADD COLUMN excerpt TEXT NOT NULL DEFAULT '';
ALTER TABLE assets ADD COLUMN language TEXT NOT NULL DEFAULT '';
ALTER TABLE assets ADD COLUMN last_used_at TEXT;

CREATE INDEX IF NOT EXISTS assets_stage_rating ON assets(stage, rating) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS assets_source_type ON assets(source_type) WHERE deleted_at IS NULL;

-- 2. Extend collections for Folders & SOOTY Smart Folders while preserving existing rows and FKs
ALTER TABLE collections RENAME COLUMN kind TO previous_kind;
ALTER TABLE collections ADD COLUMN kind TEXT NOT NULL DEFAULT 'folder'
  CHECK(kind IN ('folder','smart','board','subject_kit'));
UPDATE collections SET kind = previous_kind;
ALTER TABLE collections DROP COLUMN previous_kind;
ALTER TABLE collections ADD COLUMN query_expr TEXT NOT NULL DEFAULT '';
ALTER TABLE collections ADD COLUMN icon TEXT NOT NULL DEFAULT '';
ALTER TABLE collections ADD COLUMN color TEXT NOT NULL DEFAULT '';

-- Seed 4 starter Smart Folders idempotently
INSERT OR IGNORE INTO collections(id, kind, name, query_expr, icon, color, revision, created_at, updated_at) VALUES
  ('col_smart_high_rated', 'smart', 'High Rated', 'rating:>=4', 'star', '#D97706', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('col_smart_untagged', 'smart', 'Untagged', '-has:tag', 'tag', '#6B7280', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('col_smart_ai_captures', 'smart', 'AI Captures', 'source:ai_chat OR source:cli OR source:mcp', 'sparkles', '#2563EB', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('col_smart_ready_monetize', 'smart', 'Ready to Monetize', 'stage:realized', 'package', '#059669', 1, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now'));

-- 3. Tag Groups & Tag Metadata
CREATE TABLE IF NOT EXISTS tag_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#6B7280',
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tag_meta (
  tag_key TEXT PRIMARY KEY,
  group_id TEXT REFERENCES tag_groups(id) ON DELETE SET NULL,
  color TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- 4. Creator Build / Realize & Monetize Projects / Packs
CREATE TABLE IF NOT EXISTS creator_projects (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'building' CHECK(stage IN ('idea','building','realized','monetized')),
  markdown_doc TEXT NOT NULL DEFAULT '',
  cover_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  license_tier TEXT NOT NULL DEFAULT 'free' CHECK(license_tier IN ('private','free','paid','commercial')),
  price_cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'USD',
  sales_count INTEGER NOT NULL DEFAULT 0,
  revenue_cents INTEGER NOT NULL DEFAULT 0,
  export_count INTEGER NOT NULL DEFAULT 0,
  showcase_url TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_assets (
  project_id TEXT NOT NULL REFERENCES creator_projects(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'inspiration' CHECK(role IN ('inspiration','prototype','deliverable','pack_item')),
  position REAL NOT NULL DEFAULT 0,
  added_at TEXT NOT NULL,
  PRIMARY KEY(project_id, asset_id)
) WITHOUT ROWID;

-- 5. SOOTY-Style Undoable Change Log (retains last 20 batch mutations)
CREATE TABLE IF NOT EXISTS change_log (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL DEFAULT 'user',
  summary TEXT NOT NULL,
  affected_count INTEGER NOT NULL DEFAULT 0,
  undo_payload_json TEXT NOT NULL,
  undone INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS change_log_recent ON change_log(created_at DESC);

-- 6. Extend telemetry_events kinds for Creator Skills, CLI, Capture & Pack Exports
DROP INDEX IF EXISTS telemetry_activity;
ALTER TABLE telemetry_events RENAME COLUMN kind TO previous_kind;
ALTER TABLE telemetry_events ADD COLUMN kind TEXT NOT NULL DEFAULT 'mcp_call'
  CHECK(kind IN ('mcp_call','skill_run','cli_cmd','capture','pack_export','export_compile','translation'));
UPDATE telemetry_events SET kind = previous_kind;
ALTER TABLE telemetry_events DROP COLUMN previous_kind;
CREATE INDEX telemetry_activity ON telemetry_events(kind, created_at DESC);

-- 7. Replace old drama builtin agent_profiles with the 5 Built-in Creator Skills
DELETE FROM agent_profiles WHERE builtin = 1;
INSERT OR REPLACE INTO agent_profiles(id,slug,name,icon,accent_color,description,system_prompt,allowed_tools_json,builtin,enabled,created_at,updated_at)
SELECT slug,slug,name,icon,color,description,prompt,tools,1,1,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM (
  SELECT 'distill-sparks' AS slug,'Distill Sparks' AS name,'sparkles' AS icon,'neutral' AS color,
         'Cluster and summarize raw Sparks, proposing clean tags and curation promotion.' AS description,
         'Analyze selected Sparks, synthesize concise summaries, propose normalized tags, and recommend which items are ready for curation.' AS prompt,
         '["weft_find","weft_asset_get","weft_tag_list"]' AS tools
  UNION ALL
  SELECT 'auto-tagger','Auto-Tagger','tag','blue',
         'Inspect untagged items (-has:tag), propose normalized tags and live Smart Folders.',
         'Inspect untagged creator assets and propose concise flat or scoped tags plus helpful Smart Folder queries.',
         '["weft_find","weft_tag_list","weft_asset_get"]'
  UNION ALL
  SELECT 'realize-blueprint','Realize Blueprint','file-code','emerald',
         'Synthesize selected inspirations into a structured WeftMarkdown realization blueprint attached to a Build Project.',
         'Synthesize the selected inspiration assets into an actionable WeftMarkdown architecture and creative blueprint embedding weft://asset/<id> references.',
         '["weft_find","weft_asset_get","weft_project_get"]'
  UNION ALL
  SELECT 'monetize-pack','Monetize Pack','package','amber',
         'Draft commercial positioning, pack summary, deliverables breakdown, and license/pricing suggestions.',
         'Review a Realized project and its assets to draft commercial pack copy, license tier recommendation, pricing rationale, and showcase checklist.',
         '["weft_project_get","weft_asset_get","weft_insights"]'
  UNION ALL
  SELECT 'ai-session-digest','AI Session Digest','terminal','slate',
         'Distill captured AI chat and CLI transcripts into reusable prompts, key takeaways, and next actions.',
         'Distill captured AI chat, CLI, or MCP session transcripts into concise takeaways, reusable prompt templates, and concrete next steps.',
         '["weft_find","weft_asset_get","weft_insights"]'
);
