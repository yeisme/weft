CREATE TABLE drama_projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    genre TEXT NOT NULL DEFAULT 'cinematic',
    icon TEXT NOT NULL DEFAULT 'clapperboard',
    accent_color TEXT NOT NULL DEFAULT 'amber',
    recipe_id TEXT NOT NULL DEFAULT '',
    repo_id TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    bible_json TEXT NOT NULL DEFAULT '{}',
    revision INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE drama_stage_items (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES drama_projects(id) ON DELETE CASCADE,
    stage TEXT NOT NULL CHECK(stage IN ('story','character','scene','shot','audio')),
    position INTEGER NOT NULL DEFAULT 0,
    title TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT 'file-text',
    solution_ref TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'main',
    locale TEXT NOT NULL DEFAULT 'en',
    variables_json TEXT NOT NULL DEFAULT '{}',
    compiled_output TEXT NOT NULL DEFAULT '',
    kit_collection_id TEXT NOT NULL DEFAULT '',
    linked_asset_ids_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','ready','approved')),
    updated_at TEXT NOT NULL
);
CREATE INDEX drama_stage_order ON drama_stage_items(project_id,stage,position);

CREATE TABLE remote_sources (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('git','registry_http')),
    url TEXT NOT NULL,
    branch_or_tag TEXT NOT NULL DEFAULT 'main',
    tier TEXT NOT NULL DEFAULT 'community' CHECK(tier IN ('free','pro','team','community')),
    auth_mode TEXT NOT NULL DEFAULT 'none' CHECK(auth_mode IN ('none','bearer','header')),
    local_repo_id TEXT NOT NULL DEFAULT '',
    last_sync_at TEXT NOT NULL DEFAULT '',
    remote_head TEXT NOT NULL DEFAULT '',
    updates_available INTEGER NOT NULL DEFAULT 0,
    cached_catalog_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
