package store

import (
	"context"
	"database/sql"
	"strings"
)

// ensureM14AutomationSchema idempotently widens the automation_rules.action_kind
// CHECK constraint (reusing Migration 008 without incrementing schema_version) so
// M14 action kinds (`add_canvas_node`, `create_task`) can be stored safely while
// preserving all existing rows, and seeds the 2 new disabled-by-default built-in
// M14 automation rule templates.
func ensureM14AutomationSchema(ctx context.Context, db *sql.DB) error {
	if db == nil {
		return nil
	}
	var tableSQL string
	err := db.QueryRowContext(ctx, `SELECT COALESCE(sql,'') FROM sqlite_master WHERE type='table' AND name='automation_rules'`).Scan(&tableSQL)
	if err != nil || strings.TrimSpace(tableSQL) == "" {
		return nil
	}

	conn, err := db.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()

	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return err
	}
	committed := false
	defer func() {
		if !committed {
			_, _ = conn.ExecContext(context.Background(), "ROLLBACK")
		}
	}()

	if !strings.Contains(tableSQL, "'add_canvas_node'") || !strings.Contains(tableSQL, "'create_task'") {
		const rebuildSQL = `
CREATE TABLE automation_rules_m14_new (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  trigger_event TEXT NOT NULL,
  filter_query TEXT NOT NULL DEFAULT '',
  action_kind TEXT NOT NULL CHECK(action_kind IN ('run_skill','run_agent','auto_translate','add_tags','add_canvas_node','create_task')),
  action_config_json TEXT NOT NULL DEFAULT '{}',
  source_file TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 0,
  builtin INTEGER NOT NULL DEFAULT 0,
  run_count INTEGER NOT NULL DEFAULT 0,
  last_run_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO automation_rules_m14_new(
  id, slug, name, description, trigger_event, filter_query, action_kind, action_config_json,
  source_file, enabled, builtin, run_count, last_run_at, created_at, updated_at
)
SELECT
  id, slug, name, description, trigger_event, filter_query, action_kind, action_config_json,
  source_file, enabled, builtin, run_count, last_run_at, created_at, updated_at
FROM automation_rules;

DROP TABLE automation_rules;
ALTER TABLE automation_rules_m14_new RENAME TO automation_rules;
`
		if _, err := conn.ExecContext(ctx, rebuildSQL); err != nil {
			return err
		}
	}

	const seedM14TemplatesSQL = `
INSERT OR IGNORE INTO automation_rules(
  id, slug, name, description, trigger_event, filter_query, action_kind, action_config_json,
  source_file, enabled, builtin, run_count, last_run_at, created_at, updated_at
) VALUES
  (
    'rul_builtin_research_canvas', 'research-digest-to-canvas',
    'Research Digest to Canvas',
    'Pin newly generated scheduled research digests onto the Spatial Canvas automatically.',
    'research.digest', '', 'add_canvas_node', '{"board_id":"default","kind":"digest"}',
    '', 0, 1, 0, '', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
  ),
  (
    'rul_builtin_p0_task_agent', 'high-priority-task-agent',
    'High-Priority Task Agent',
    'Invoke Weft Agent automatically when a P0 creator task is created or updated.',
    'creator.task', 'priority:p0', 'run_agent', '{"agent_slug":"weft-byok","prompt":"Review this high-priority P0 task and propose immediate execution steps."}',
    '', 0, 1, 0, '', strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
  );
`
	if _, err := conn.ExecContext(ctx, seedM14TemplatesSQL); err != nil {
		return err
	}

	if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
		return err
	}
	committed = true
	return nil
}
