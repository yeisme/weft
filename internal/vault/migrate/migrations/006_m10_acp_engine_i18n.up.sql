-- 006: M10 Flagship Craft — ACP/Headless Agents, Dynamic Automation Engine, Native Bilingual Content & Glossary

-- 1. ACP & Headless CLI Agents Registry
CREATE TABLE IF NOT EXISTS acp_agents (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('byok','acp_stdio','headless_cli')),
  command TEXT NOT NULL DEFAULT '',
  args_json TEXT NOT NULL DEFAULT '[]',
  workdir TEXT NOT NULL DEFAULT '',
  sandbox_mode TEXT NOT NULL DEFAULT 'read_only' CHECK(sandbox_mode IN ('read_only','workspace_write','confirm_all')),
  max_concurrency INTEGER NOT NULL DEFAULT 2 CHECK(max_concurrency BETWEEN 1 AND 8),
  timeout_sec INTEGER NOT NULL DEFAULT 120 CHECK(timeout_sec >= 5),
  allowed_dirs_json TEXT NOT NULL DEFAULT '[]',
  env_allowlist_json TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  builtin INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'idle',
  last_health_at TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO acp_agents(
  id, slug, name, kind, command, args_json, workdir, sandbox_mode,
  max_concurrency, timeout_sec, allowed_dirs_json, env_allowlist_json,
  enabled, builtin, status, last_health_at, last_error, created_at, updated_at
) VALUES (
  'agt_weft_byok', 'weft-byok', 'Weft BYOK Agent', 'byok', '', '[]', '', 'read_only',
  4, 120, '[]', '[]',
  1, 1, 'ready', '', '', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
);

-- 2. Conversational Agent Sessions & Streaming Messages
CREATE TABLE IF NOT EXISTS agent_sessions (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  agent_slug TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'idle' CHECK(status IN ('idle','running','completed','failed','cancelled')),
  asset_ids_json TEXT NOT NULL DEFAULT '[]',
  project_id TEXT NOT NULL DEFAULT '',
  query TEXT NOT NULL DEFAULT '',
  locale TEXT NOT NULL DEFAULT 'en',
  headless INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS agent_sessions_updated ON agent_sessions(updated_at DESC);

CREATE TABLE IF NOT EXISTS agent_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('user','assistant','tool','system')),
  content_markdown TEXT NOT NULL DEFAULT '',
  tool_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'done',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  provider_mode TEXT NOT NULL DEFAULT '',
  proposals_json TEXT NOT NULL DEFAULT '[]',
  run_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS agent_messages_session ON agent_messages(session_id, created_at ASC);

-- 3. Event-Driven Dynamic Automation Rules & Run History
CREATE TABLE IF NOT EXISTS automation_rules (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  trigger_event TEXT NOT NULL,
  filter_query TEXT NOT NULL DEFAULT '',
  action_kind TEXT NOT NULL CHECK(action_kind IN ('run_skill','run_agent','auto_translate','add_tags')),
  action_config_json TEXT NOT NULL DEFAULT '{}',
  source_file TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 0,
  builtin INTEGER NOT NULL DEFAULT 0,
  run_count INTEGER NOT NULL DEFAULT 0,
  last_run_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO automation_rules(
  id, slug, name, description, trigger_event, filter_query, action_kind, action_config_json,
  source_file, enabled, builtin, run_count, last_run_at, created_at, updated_at
) VALUES
  (
    'rul_builtin_web_autotag', 'web-capture-auto-tag',
    'Web Capture Auto-Tag',
    'Propose normalized tags whenever a new untagged web reference is captured.',
    'vault.asset', 'source:web -has:tag', 'run_skill', '{"skill_slug":"auto-tagger"}',
    '', 0, 1, 0, '', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
  ),
  (
    'rul_builtin_high_rated_en', 'high-rated-translate-en',
    'High-Rated Auto-Translate (EN)',
    'Generate an English translation version when an asset reaches rating >= 4.',
    'vault.asset', 'rating:>=4', 'auto_translate', '{"target_locale":"en"}',
    '', 0, 1, 0, '', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
  ),
  (
    'rul_builtin_realized_monetize', 'realized-project-monetize',
    'Realized Project Monetize Checklist',
    'Draft commercial positioning and pack readiness checklist when a project reaches realized stage.',
    'creator.project', 'stage:realized', 'run_skill', '{"skill_slug":"monetize-pack"}',
    '', 0, 1, 0, '', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
  );

CREATE TABLE IF NOT EXISTS automation_runs (
  id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL,
  rule_name TEXT NOT NULL DEFAULT '',
  trigger_event TEXT NOT NULL,
  trigger_ref TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ok',
  summary TEXT NOT NULL DEFAULT '',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS automation_runs_recent ON automation_runs(created_at DESC);

-- 4. Native Bilingual Content Versioning & Locked Glossary Terms
CREATE TABLE IF NOT EXISTS content_translations (
  entity_type TEXT NOT NULL CHECK(entity_type IN ('asset','project')),
  entity_id TEXT NOT NULL,
  locale TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  markdown_doc TEXT NOT NULL DEFAULT '',
  source_hash TEXT NOT NULL DEFAULT '',
  provider_mode TEXT NOT NULL DEFAULT 'manual',
  updated_at TEXT NOT NULL,
  PRIMARY KEY(entity_type, entity_id, locale)
);
CREATE INDEX IF NOT EXISTS content_translations_entity ON content_translations(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS glossary_terms (
  id TEXT PRIMARY KEY,
  source_term TEXT NOT NULL,
  target_locale TEXT NOT NULL,
  target_term TEXT NOT NULL,
  locked INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS glossary_terms_unique ON glossary_terms(source_term, target_locale);
