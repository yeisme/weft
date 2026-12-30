CREATE TABLE eval_runs(id TEXT PRIMARY KEY, card TEXT NOT NULL, version TEXT NOT NULL);
CREATE TABLE eval_snapshots(id TEXT PRIMARY KEY, run_id TEXT NOT NULL UNIQUE REFERENCES eval_runs(id), before_payload_json TEXT NOT NULL, created_at TEXT NOT NULL, rolled_back_at TEXT);
CREATE TABLE workspace_templates(id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE watch_skills(id TEXT PRIMARY KEY, data TEXT NOT NULL, last_run INTEGER NOT NULL DEFAULT 0, window_start INTEGER NOT NULL DEFAULT 0, runs INTEGER NOT NULL DEFAULT 0);
CREATE TABLE template_instances(id TEXT PRIMARY KEY, kind TEXT NOT NULL, target TEXT NOT NULL, stamp TEXT NOT NULL, nodes INTEGER NOT NULL, edges INTEGER NOT NULL);
CREATE TABLE watch_skill_samples(ref TEXT PRIMARY KEY, asset_ids TEXT NOT NULL);
CREATE INDEX eval_runs_status ON eval_runs(json_extract(card,'$.status'));
CREATE INDEX eval_runs_target ON eval_runs(json_extract(card,'$.unit_id'));
