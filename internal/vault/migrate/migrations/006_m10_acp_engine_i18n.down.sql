-- Rollback 006 M10 ACP/Headless Agents, Dynamic Engine & Bilingual Content Versioning cleanly
DROP INDEX IF EXISTS glossary_terms_unique;
DROP TABLE IF EXISTS glossary_terms;

DROP INDEX IF EXISTS content_translations_entity;
DROP TABLE IF EXISTS content_translations;

DROP INDEX IF EXISTS automation_runs_recent;
DROP TABLE IF EXISTS automation_runs;
DROP TABLE IF EXISTS automation_rules;

DROP INDEX IF EXISTS agent_messages_session;
DROP TABLE IF EXISTS agent_messages;
DROP INDEX IF EXISTS agent_sessions_updated;
DROP TABLE IF EXISTS agent_sessions;

DROP TABLE IF EXISTS acp_agents;
