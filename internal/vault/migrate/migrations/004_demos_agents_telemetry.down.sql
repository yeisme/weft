DROP TABLE telemetry_events;
DROP TABLE agent_runs;
DROP TABLE agent_profiles;
DROP TABLE agent_providers;
DROP TABLE template_demos;
ALTER TABLE blobs DROP COLUMN duration_ms;
ALTER TABLE blobs DROP COLUMN media_kind;
