DROP TABLE creator_task_sessions;
ALTER TABLE agent_messages DROP COLUMN model;
ALTER TABLE agent_messages DROP COLUMN provider_id;
ALTER TABLE agent_messages DROP COLUMN agent_id;
ALTER TABLE agent_sessions DROP COLUMN target_hash;
ALTER TABLE agent_sessions DROP COLUMN model;
ALTER TABLE agent_sessions DROP COLUMN provider_id;
ALTER TABLE acp_agents DROP COLUMN model;
ALTER TABLE acp_agents DROP COLUMN provider_id;
