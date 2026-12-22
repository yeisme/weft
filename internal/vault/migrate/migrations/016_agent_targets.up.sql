-- Keep selections and provenance separate. Old conversations have unknown targets.
ALTER TABLE acp_agents ADD COLUMN provider_id TEXT NOT NULL DEFAULT '';
ALTER TABLE acp_agents ADD COLUMN model TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_sessions ADD COLUMN provider_id TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_sessions ADD COLUMN model TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_sessions ADD COLUMN target_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_messages ADD COLUMN agent_id TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_messages ADD COLUMN provider_id TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_messages ADD COLUMN model TEXT NOT NULL DEFAULT '';
CREATE TABLE creator_task_sessions (
  task_id TEXT NOT NULL REFERENCES creator_tasks(id) ON DELETE CASCADE,
  session_id TEXT PRIMARY KEY REFERENCES agent_sessions(id) ON DELETE CASCADE,
  run_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'running',
  created_at TEXT NOT NULL
);
CREATE INDEX creator_task_sessions_by_task ON creator_task_sessions(task_id, created_at DESC);
