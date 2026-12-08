-- 007: M12 First-Class Topics, Modules, Creator Tasks & Cloud Deployments

-- 1. Topics (high-level creative themes / workstreams)
CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#D95D39',
  icon TEXT NOT NULL DEFAULT 'layers',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','archived')),
  cover_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS topics_status_sort ON topics(status, sort_order ASC, updated_at DESC);

-- 2. Topic Modules (structured pillars within a topic: design/code/content/release/research)
CREATE TABLE IF NOT EXISTS topic_modules (
  id TEXT PRIMARY KEY,
  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES creator_projects(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'design' CHECK(kind IN ('design','code','content','release','research')),
  status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo','active','done')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  asset_ids_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS topic_modules_topic ON topic_modules(topic_id, sort_order ASC, created_at ASC);

-- 3. Creator Tasks (first-class tasks with Kanban status, priority, agent assignment & MD sync)
CREATE TABLE IF NOT EXISTS creator_tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description_md TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo','in_progress','review','done')),
  priority TEXT NOT NULL DEFAULT 'p2' CHECK(priority IN ('p0','p1','p2','p3')),
  due_at TEXT NOT NULL DEFAULT '',
  topic_id TEXT REFERENCES topics(id) ON DELETE SET NULL,
  module_id TEXT REFERENCES topic_modules(id) ON DELETE SET NULL,
  project_id TEXT REFERENCES creator_projects(id) ON DELETE SET NULL,
  asset_ids_json TEXT NOT NULL DEFAULT '[]',
  tags_json TEXT NOT NULL DEFAULT '[]',
  assignee_kind TEXT NOT NULL DEFAULT 'user' CHECK(assignee_kind IN ('user','agent')),
  assignee_agent_id TEXT NOT NULL DEFAULT '',
  source_md_line INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS creator_tasks_status_sort ON creator_tasks(status, sort_order ASC, updated_at DESC);
CREATE INDEX IF NOT EXISTS creator_tasks_topic ON creator_tasks(topic_id, module_id);
CREATE INDEX IF NOT EXISTS creator_tasks_project ON creator_tasks(project_id, source_md_line);

-- 4. Cloud & Offline Bundle Deployments (Vercel / Cloudflare Pages / Offline ZIP)
CREATE TABLE IF NOT EXISTS deployments (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK(provider IN ('vercel','cloudflare','bundle')),
  target_kind TEXT NOT NULL CHECK(target_kind IN ('project','hub')),
  project_id TEXT REFERENCES creator_projects(id) ON DELETE SET NULL,
  site_name TEXT NOT NULL DEFAULT '',
  locale TEXT NOT NULL DEFAULT 'bilingual',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','building','ready','failed')),
  url TEXT NOT NULL DEFAULT '',
  inspect_url TEXT NOT NULL DEFAULT '',
  account_name TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  error_message TEXT NOT NULL DEFAULT '',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS deployments_recent ON deployments(created_at DESC);
