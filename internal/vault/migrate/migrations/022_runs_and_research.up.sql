-- Agent runs that outlive a restart, the messages waiting behind them, and research started from pasted links.

-- 1. Every turn gets a row when it starts, not only the ones that end well with tools or proposals.
--    status: running, ok, failed, cancelled, interrupted (the daemon stopped while it ran).
ALTER TABLE agent_runs ADD COLUMN session_id TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_runs ADD COLUMN turn_id TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_runs ADD COLUMN phase TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_runs ADD COLUMN steps_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE agent_runs ADD COLUMN artifacts_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE agent_runs ADD COLUMN usage_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE agent_runs ADD COLUMN error TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_runs ADD COLUMN read_at TEXT NOT NULL DEFAULT '';
UPDATE agent_runs SET session_id = context_ref WHERE context_kind = 'agent_session';
-- What was finished before this version is not news.
UPDATE agent_runs SET read_at = completed_at;
CREATE INDEX IF NOT EXISTS agent_runs_session ON agent_runs(session_id, created_at DESC) WHERE session_id != '';
CREATE INDEX IF NOT EXISTS agent_runs_open ON agent_runs(status) WHERE status = 'running';
CREATE INDEX IF NOT EXISTS agent_runs_recent ON agent_runs(created_at DESC);

-- 2. Messages sent while a turn was running.
CREATE TABLE IF NOT EXISTS agent_queue (
  turn_id      TEXT PRIMARY KEY,
  session_id   TEXT NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
  run_id       TEXT NOT NULL,
  position     INTEGER NOT NULL,
  request_json TEXT NOT NULL,               -- apitypes.AgentPromptRequest
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS agent_queue_session ON agent_queue(session_id, position);

-- 3. Research started from links somebody pasted. (research_watches stay what they are: the same pages again and again.)
CREATE TABLE IF NOT EXISTS research_runs (
  id               TEXT PRIMARY KEY,
  session_id       TEXT NOT NULL DEFAULT '',  -- the conversation it reports to
  origin           TEXT NOT NULL CHECK(origin IN ('composer','library','capture','extension','cli')),
  title            TEXT NOT NULL DEFAULT '',
  question         TEXT NOT NULL DEFAULT '',  -- what the person wrote beside the links, may be empty
  locale           TEXT NOT NULL DEFAULT 'zh-CN',
  agent_id         TEXT NOT NULL DEFAULT '',  -- empty when no model was available
  provider_id      TEXT NOT NULL DEFAULT '',
  model            TEXT NOT NULL DEFAULT '',
  status           TEXT NOT NULL CHECK(status IN ('queued','running','done','partial','failed','cancelled','interrupted')),
  phase            TEXT NOT NULL DEFAULT 'queued' CHECK(phase IN ('queued','reading','choosing','searching','writing','matching','finished')),
  note             TEXT NOT NULL DEFAULT '',  -- the one line shown beside the Agent's figure
  steps_json       TEXT NOT NULL DEFAULT '[]',
  sources_json     TEXT NOT NULL DEFAULT '[]',
  report_json      TEXT NOT NULL DEFAULT '{}',
  suggestions_json TEXT NOT NULL DEFAULT '[]',
  limits_json      TEXT NOT NULL DEFAULT '{}',
  usage_json       TEXT NOT NULL DEFAULT '{}',
  error            TEXT NOT NULL DEFAULT '',
  read_at          TEXT NOT NULL DEFAULT '',
  created_at       TEXT NOT NULL,
  started_at       TEXT NOT NULL DEFAULT '',
  finished_at      TEXT NOT NULL DEFAULT '',
  updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS research_runs_recent ON research_runs(created_at DESC);
CREATE INDEX IF NOT EXISTS research_runs_session ON research_runs(session_id) WHERE session_id != '';
CREATE INDEX IF NOT EXISTS research_runs_open ON research_runs(status) WHERE status IN ('queued','running');

CREATE TABLE IF NOT EXISTS research_run_links (
  run_id   TEXT NOT NULL REFERENCES research_runs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  url      TEXT NOT NULL,                    -- after webpage.Normalize, so the same link pasted twice is one row
  title    TEXT NOT NULL DEFAULT '',
  host     TEXT NOT NULL DEFAULT '',
  icon     TEXT NOT NULL DEFAULT '',         -- a small data: URL, or empty
  asset_id TEXT NOT NULL DEFAULT '',         -- the saved card, empty until the page has been read
  status   TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','reading','ready','failed')),
  notice   TEXT NOT NULL DEFAULT '',         -- a webpage notice, empty when the page could be read
  PRIMARY KEY(run_id, position)
);
CREATE INDEX IF NOT EXISTS research_run_links_asset ON research_run_links(asset_id) WHERE asset_id != '';

CREATE TABLE IF NOT EXISTS research_settings (
  id           INTEGER PRIMARY KEY CHECK(id = 1),
  auto         INTEGER NOT NULL DEFAULT 1,   -- start by itself when a link is pasted into the library
  agent_id     TEXT NOT NULL DEFAULT '',     -- empty: chosen by research.PickAgent
  provider_id  TEXT NOT NULL DEFAULT '',
  model        TEXT NOT NULL DEFAULT '',
  max_pages    INTEGER NOT NULL DEFAULT 12,
  max_searches INTEGER NOT NULL DEFAULT 6,
  max_minutes  INTEGER NOT NULL DEFAULT 10,
  updated_at   TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO research_settings(id) VALUES (1);

-- 4. A watch whose run was cut off stayed 'running' for ever, and the scheduler skips those.
UPDATE research_watches SET last_status = 'failed', last_error = 'interrupted' WHERE last_status = 'running';

-- 5. The watch that comes with the samples read an address that does not exist. Whoever registers it could write into
--    every library that has the samples, so those watches read a real page from here on.
UPDATE research_watches
   SET urls_json = CASE WHEN name = '瑞士排版趋势监测' THEN '["https://zh.wikipedia.org/zh-cn/栅格设计"]'
                        ELSE '["https://en.wikipedia.org/wiki/International_Typographic_Style"]' END
 WHERE urls_json = '["https://swissgrid.design/principles"]';
