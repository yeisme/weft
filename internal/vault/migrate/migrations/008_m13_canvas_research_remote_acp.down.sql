-- Rollback 008 M13 Spatial Canvas, Autonomous Research Watches & Remote ACP cleanly

-- Rebuild acp_agents back to 006 schema (preserving non-remote rows)
CREATE TABLE acp_agents_m13_old (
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

INSERT INTO acp_agents_m13_old(
  id, slug, name, kind, command, args_json, workdir, sandbox_mode,
  max_concurrency, timeout_sec, allowed_dirs_json, env_allowlist_json,
  enabled, builtin, status, last_health_at, last_error, created_at, updated_at
)
SELECT
  id, slug, name, kind, command, args_json, workdir, sandbox_mode,
  max_concurrency, timeout_sec, allowed_dirs_json, env_allowlist_json,
  enabled, builtin, status, last_health_at, last_error, created_at, updated_at
FROM acp_agents
WHERE kind IN ('byok','acp_stdio','headless_cli');

DROP TABLE acp_agents;
ALTER TABLE acp_agents_m13_old RENAME TO acp_agents;

DROP TABLE IF EXISTS remote_acp_nodes;
DROP INDEX IF EXISTS research_digests_target;
DROP INDEX IF EXISTS research_digests_watch;
DROP TABLE IF EXISTS research_digests;
DROP INDEX IF EXISTS research_watches_due;
DROP INDEX IF EXISTS research_watches_target;
DROP TABLE IF EXISTS research_watches;
DROP INDEX IF EXISTS canvas_edges_board;
DROP TABLE IF EXISTS canvas_edges;
DROP INDEX IF EXISTS canvas_nodes_board_z;
DROP TABLE IF EXISTS canvas_nodes;
