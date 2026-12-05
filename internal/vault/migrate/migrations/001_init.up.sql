CREATE TABLE IF NOT EXISTS blobs(
  sha256 TEXT PRIMARY KEY CHECK(length(sha256)=64),
  size INTEGER NOT NULL,
  mime TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  has_alpha INTEGER,
  alpha_coverage REAL,
  edge_fringe_ratio REAL,
  fake_alpha_suspect INTEGER,
  palette TEXT,
  phash INTEGER,
  analysis_version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assets(
  id TEXT PRIMARY KEY,
  blob_sha256 TEXT NOT NULL REFERENCES blobs(sha256),
  kind TEXT NOT NULL CHECK(kind IN('reference','slot','style_anchor','pose','audio_sample','render')),
  slot TEXT CHECK(slot IN('head_core','body_core','surface_coat','wearable','accessory',
                          'extension_part','semantic_object','environment_shell','preview')),
  view_id TEXT CHECK(view_id IN('detail_front','front_left_three_quarter','left_profile','back',
                                'right_profile','front_right_three_quarter')),
  title TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  rights TEXT NOT NULL DEFAULT 'user-private' CHECK(rights IN('internal','public-eval','licensed','user-private')),
  sensitivity TEXT NOT NULL DEFAULT 'normal' CHECK(sensitivity IN('normal','personal','restricted')),
  qa_status TEXT NOT NULL DEFAULT 'pending' CHECK(qa_status IN('pending','approved','rejected')),
  source_label TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS assets_slot_qa ON assets(slot, qa_status) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS assets_blob_sha256 ON assets(blob_sha256);

CREATE TABLE IF NOT EXISTS asset_tags(
  asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
  ns TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY(asset_id, ns, value)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS asset_tags_lookup ON asset_tags(ns, value);

CREATE TABLE IF NOT EXISTS collections(
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK(kind IN('board','subject_kit')),
  name TEXT NOT NULL,
  defaults_json TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS collection_items(
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  position REAL NOT NULL,
  binding_role TEXT,
  inherit_json TEXT,
  forbid_json TEXT,
  PRIMARY KEY(collection_id, asset_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS template_asset_links(
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL REFERENCES assets(id),
  repo_id TEXT NOT NULL,
  solution_ref TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  locale TEXT NOT NULL DEFAULT 'en',
  purpose TEXT NOT NULL CHECK(purpose IN('cover','example','reference_binding','fixture_visual')),
  pinned_template_digest TEXT,
  binding_json TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(asset_id, solution_ref, role, purpose)
);
CREATE INDEX IF NOT EXISTS links_by_ref ON template_asset_links(solution_ref, role);

CREATE TABLE IF NOT EXISTS render_evidence(
  id TEXT PRIMARY KEY,
  output_asset_id TEXT NOT NULL REFERENCES assets(id),
  solution_ref TEXT NOT NULL,
  role TEXT NOT NULL,
  locale TEXT NOT NULL,
  template_digest TEXT NOT NULL,
  contract_digest TEXT,
  variables_redacted_json TEXT NOT NULL,
  variables_digest TEXT NOT NULL,
  input_asset_ids TEXT,
  provider TEXT,
  model TEXT,
  seed TEXT,
  run_id TEXT,
  result_id TEXT,
  registry_session_ref TEXT,
  canonical INTEGER NOT NULL DEFAULT 0,
  qa_status TEXT NOT NULL DEFAULT 'pending',
  failure_tags TEXT,
  parent_evidence_id TEXT REFERENCES render_evidence(id),
  created_at TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS evidence_immutable
BEFORE UPDATE OF template_digest, variables_digest, output_asset_id
ON render_evidence
BEGIN
  SELECT RAISE(ABORT, 'EVIDENCE_IMMUTABLE');
END;

CREATE VIRTUAL TABLE IF NOT EXISTS asset_fts USING fts5(
  title,
  note,
  tags,
  content='',
  contentless_delete=1,
  tokenize='trigram'
);

CREATE TABLE IF NOT EXISTS jobs(
  id TEXT PRIMARY KEY,
  kind TEXT,
  repo_id TEXT,
  state TEXT,
  progress REAL,
  error_code TEXT,
  created_at TEXT,
  finished_at TEXT
);

CREATE TABLE IF NOT EXISTS schema_migrations(
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);
