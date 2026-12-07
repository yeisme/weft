-- Rollback 005 Creator Workbench upgrade cleanly
DELETE FROM agent_profiles WHERE builtin = 1;
DELETE FROM collections WHERE id IN ('col_smart_high_rated','col_smart_untagged','col_smart_ai_captures','col_smart_ready_monetize');

DROP INDEX IF EXISTS telemetry_activity;
ALTER TABLE telemetry_events RENAME COLUMN kind TO previous_kind;
ALTER TABLE telemetry_events ADD COLUMN kind TEXT NOT NULL DEFAULT 'mcp_call'
  CHECK(kind IN ('mcp_call','export_compile','translation'));
UPDATE telemetry_events SET kind = CASE WHEN previous_kind IN ('mcp_call','export_compile','translation') THEN previous_kind ELSE 'mcp_call' END;
ALTER TABLE telemetry_events DROP COLUMN previous_kind;
CREATE INDEX telemetry_activity ON telemetry_events(kind, created_at DESC);

DROP INDEX IF EXISTS change_log_recent;
DROP TABLE IF EXISTS change_log;
DROP TABLE IF EXISTS project_assets;
DROP TABLE IF EXISTS creator_projects;
DROP TABLE IF EXISTS tag_meta;
DROP TABLE IF EXISTS tag_groups;

ALTER TABLE collections DROP COLUMN color;
ALTER TABLE collections DROP COLUMN icon;
ALTER TABLE collections DROP COLUMN query_expr;
ALTER TABLE collections RENAME COLUMN kind TO previous_kind;
ALTER TABLE collections ADD COLUMN kind TEXT NOT NULL DEFAULT 'board' CHECK(kind IN ('board','subject_kit'));
UPDATE collections SET kind = CASE WHEN previous_kind IN ('board','subject_kit') THEN previous_kind ELSE 'board' END;
ALTER TABLE collections DROP COLUMN previous_kind;

DROP INDEX IF EXISTS assets_source_type;
DROP INDEX IF EXISTS assets_stage_rating;
ALTER TABLE assets DROP COLUMN last_used_at;
ALTER TABLE assets DROP COLUMN language;
ALTER TABLE assets DROP COLUMN excerpt;
ALTER TABLE assets DROP COLUMN summary;
ALTER TABLE assets DROP COLUMN source_url;
ALTER TABLE assets DROP COLUMN source_type;
ALTER TABLE assets DROP COLUMN rating;
ALTER TABLE assets DROP COLUMN stage;
