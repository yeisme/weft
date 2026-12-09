CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  handle TEXT NOT NULL,
  display_name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'owner' CHECK(role IN ('owner','member','guest')),
  auth_kind TEXT NOT NULL DEFAULT 'local' CHECK(auth_kind IN ('local','github','google','feishu','oidc')),
  external_sub TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_providers (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL UNIQUE CHECK(provider IN ('github','google','feishu','oidc')),
  display_name TEXT NOT NULL,
  client_id TEXT NOT NULL DEFAULT '',
  issuer_url TEXT NOT NULL DEFAULT '',
  auth_url TEXT NOT NULL DEFAULT '',
  token_url TEXT NOT NULL DEFAULT '',
  userinfo_url TEXT NOT NULL DEFAULT '',
  scopes TEXT NOT NULL DEFAULT '',
  redirect_uri TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_devices (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'lan_peer' CHECK(mode IN ('embedded','headless_hub','lan_peer')),
  endpoint_url TEXT NOT NULL DEFAULT '',
  lan_host TEXT NOT NULL DEFAULT '',
  lan_port INTEGER NOT NULL DEFAULT 0,
  last_hlc TEXT NOT NULL DEFAULT '',
  last_sync_at TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'paired' CHECK(state IN ('paired','online','offline','revoked')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  clock_value INTEGER NOT NULL DEFAULT 0,
  capture_paused INTEGER NOT NULL DEFAULT 0,
  send_seq INTEGER NOT NULL DEFAULT 0,
  receive_seq INTEGER NOT NULL DEFAULT 0,
  lan_enabled INTEGER NOT NULL DEFAULT 0,
  hub_url TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sync_oplog (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  op_id TEXT NOT NULL UNIQUE,
  entity_kind TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op_type TEXT NOT NULL CHECK(op_type IN ('upsert','delete')),
  device_id TEXT NOT NULL,
  user_id TEXT NOT NULL DEFAULT '',
  hlc TEXT NOT NULL,
  base_hlc TEXT NOT NULL DEFAULT '',
  fields_json TEXT NOT NULL DEFAULT '{}',
  base_fields_json TEXT NOT NULL DEFAULT 'null',
  accepted INTEGER NOT NULL DEFAULT 1,
  blob_hashes_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_conflicts (
  id TEXT PRIMARY KEY,
  entity_kind TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  entity_title TEXT NOT NULL DEFAULT '',
  field_names_json TEXT NOT NULL DEFAULT '[]',
  local_hlc TEXT NOT NULL DEFAULT '',
  remote_hlc TEXT NOT NULL DEFAULT '',
  remote_device_id TEXT NOT NULL DEFAULT '',
  remote_device_name TEXT NOT NULL DEFAULT '',
  local_snapshot_json TEXT NOT NULL DEFAULT '{}',
  remote_snapshot_json TEXT NOT NULL DEFAULT '{}',
  base_snapshot_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved_local','resolved_remote','resolved_both','resolved_merged')),
  resolved_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS sync_oplog_clock ON sync_oplog(hlc);

CREATE INDEX IF NOT EXISTS sync_oplog_entity ON sync_oplog(entity_kind,entity_id,seq);

CREATE UNIQUE INDEX IF NOT EXISTS users_external_identity ON users(auth_kind,external_sub) WHERE external_sub<>'';

INSERT OR IGNORE INTO users(id,handle,display_name,created_at,updated_at)
VALUES ('usr_local_owner','local','本地创作者',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
INSERT OR IGNORE INTO workspaces(id,owner_user_id,name,slug,is_default,created_at,updated_at)
VALUES ('ws_default','usr_local_owner','默认工作区','default',1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
INSERT OR IGNORE INTO oauth_providers(id,provider,display_name,issuer_url,auth_url,token_url,userinfo_url,scopes,updated_at) VALUES
('github','github','GitHub','','https://github.com/login/oauth/authorize','https://github.com/login/oauth/access_token','https://api.github.com/user','read:user user:email',CURRENT_TIMESTAMP),
('google','google','Google','https://accounts.google.com','https://accounts.google.com/o/oauth2/v2/auth','https://oauth2.googleapis.com/token','https://openidconnect.googleapis.com/v1/userinfo','openid email profile',CURRENT_TIMESTAMP),
('feishu','feishu','飞书','','https://accounts.feishu.cn/open-apis/authen/v1/authorize','https://open.feishu.cn/open-apis/authen/v2/oauth/token','https://open.feishu.cn/open-apis/authen/v1/user_info','contact:user.base:readonly',CURRENT_TIMESTAMP),
('oidc','oidc','OpenID Connect','','','','','openid profile email',CURRENT_TIMESTAMP);
INSERT OR IGNORE INTO sync_devices(id,device_id,name,mode,lan_port,created_at,updated_at)
VALUES ('local','dev-'||lower(hex(randomblob(12))),'Weft','embedded',18999,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
