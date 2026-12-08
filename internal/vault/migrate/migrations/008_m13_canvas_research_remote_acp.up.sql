-- 008: M13 Infinite Spatial Canvas, Autonomous Research Watches & Remote ACP (acp.remote.v1)

-- 1. Spatial Canvas Nodes
CREATE TABLE IF NOT EXISTS canvas_nodes (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL DEFAULT 'default',
  kind TEXT NOT NULL CHECK(kind IN ('task','asset','note','topic','digest','frame')),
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
CREATE INDEX IF NOT EXISTS canvas_nodes_board_z ON canvas_nodes(board_id, z_index);

-- 2. Spatial Canvas Edges
CREATE TABLE IF NOT EXISTS canvas_edges (
  id TEXT PRIMARY KEY,
  board_id TEXT NOT NULL DEFAULT 'default',
  source_node_id TEXT NOT NULL REFERENCES canvas_nodes(id) ON DELETE CASCADE,
  target_node_id TEXT NOT NULL REFERENCES canvas_nodes(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  style TEXT NOT NULL DEFAULT 'solid' CHECK(style IN ('solid','dashed')),
  color TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS canvas_edges_board ON canvas_edges(board_id);

-- 3. Autonomous Scheduled Research Watches
CREATE TABLE IF NOT EXISTS research_watches (
  id TEXT PRIMARY KEY,
  target_kind TEXT NOT NULL CHECK(target_kind IN ('topic','asset')),
  target_id TEXT NOT NULL,
  name TEXT NOT NULL,
  urls_json TEXT NOT NULL DEFAULT '[]',
  keywords_json TEXT NOT NULL DEFAULT '[]',
  prompt TEXT NOT NULL DEFAULT '',
  schedule TEXT NOT NULL DEFAULT 'daily' CHECK(schedule IN ('manual','6h','daily','weekly')),
  agent_id TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  last_run_at TEXT NOT NULL DEFAULT '',
  next_run_at TEXT NOT NULL DEFAULT '',
  last_status TEXT NOT NULL DEFAULT 'idle' CHECK(last_status IN ('idle','running','succeeded','failed')),
  last_error TEXT NOT NULL DEFAULT '',
  unread_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS research_watches_target ON research_watches(target_kind, target_id);
CREATE INDEX IF NOT EXISTS research_watches_due ON research_watches(enabled, schedule, next_run_at);

-- 4. Autonomous Research Digests
CREATE TABLE IF NOT EXISTS research_digests (
  id TEXT PRIMARY KEY,
  watch_id TEXT NOT NULL REFERENCES research_watches(id) ON DELETE CASCADE,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  title TEXT NOT NULL,
  summary_md TEXT NOT NULL,
  diff_highlights_json TEXT NOT NULL DEFAULT '[]',
  sources_json TEXT NOT NULL DEFAULT '[]',
  attached_asset_ids_json TEXT NOT NULL DEFAULT '[]',
  provider_mode TEXT NOT NULL DEFAULT 'offline_digest',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  read_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS research_digests_watch ON research_digests(watch_id, created_at DESC);
CREATE INDEX IF NOT EXISTS research_digests_target ON research_digests(target_kind, target_id, created_at DESC);

-- 5. Remote ACP Nodes (zero plaintext secrets stored in SQLite; tokens live only in 0600 credential file)
CREATE TABLE IF NOT EXISTS remote_acp_nodes (
  id TEXT PRIMARY KEY,
  node_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  endpoint_url TEXT NOT NULL DEFAULT '',
  transport TEXT NOT NULL DEFAULT 'https_sse' CHECK(transport IN ('wss','https_sse')),
  state TEXT NOT NULL DEFAULT 'enrolling' CHECK(state IN ('enrolling','online','degraded','draining','offline','revoked')),
  engines_json TEXT NOT NULL DEFAULT '[]',
  sandbox_tier TEXT NOT NULL DEFAULT 'tier1_os_sandbox' CHECK(sandbox_tier IN ('tier1_os_sandbox','tier2_hardened_container','tier3_kata_microvm','none')),
  allowed_risk_tier TEXT NOT NULL DEFAULT 'R1' CHECK(allowed_risk_tier IN ('R0','R1','R2','R3')),
  tls_ca_path TEXT NOT NULL DEFAULT '',
  redaction_count INTEGER NOT NULL DEFAULT 0,
  last_heartbeat_at TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 6. Safe rebuild of acp_agents to allow kind='acp_remote' + remote_node_id + engine_id while preserving ALL existing rows
CREATE TABLE acp_agents_m13_new (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('byok','acp_stdio','headless_cli','acp_remote')),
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
  remote_node_id TEXT NOT NULL DEFAULT '',
  engine_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO acp_agents_m13_new(
  id, slug, name, kind, command, args_json, workdir, sandbox_mode,
  max_concurrency, timeout_sec, allowed_dirs_json, env_allowlist_json,
  enabled, builtin, status, last_health_at, last_error,
  remote_node_id, engine_id, created_at, updated_at
)
SELECT
  id, slug, name, kind, command, args_json, workdir, sandbox_mode,
  max_concurrency, timeout_sec, allowed_dirs_json, env_allowlist_json,
  enabled, builtin, status, last_health_at, last_error,
  '', '', created_at, updated_at
FROM acp_agents;

DROP TABLE acp_agents;
ALTER TABLE acp_agents_m13_new RENAME TO acp_agents;
