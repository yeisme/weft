ALTER TABLE blobs ADD COLUMN media_kind TEXT NOT NULL DEFAULT 'image' CHECK(media_kind IN ('image','video','audio','document','interactive'));
ALTER TABLE blobs ADD COLUMN duration_ms INTEGER NOT NULL DEFAULT 0 CHECK(duration_ms >= 0);
CREATE TABLE template_demos (
 id TEXT PRIMARY KEY, repo_id TEXT NOT NULL, package_name TEXT NOT NULL, solution_id TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'main', title TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '',
 media_asset_id TEXT NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
 compare_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
 poster_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
 target_model TEXT NOT NULL DEFAULT '', variables_json TEXT NOT NULL DEFAULT '{}', compiled_preview TEXT NOT NULL DEFAULT '',
 is_featured INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX template_demo_order ON template_demos(repo_id,package_name,solution_id,position,id);
CREATE TABLE agent_providers (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('openai','anthropic','gemini','openai_compatible')),
 base_url TEXT NOT NULL, default_model TEXT NOT NULL, credential_ref TEXT NOT NULL,
 is_default INTEGER NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX one_default_provider ON agent_providers(is_default) WHERE is_default=1;
CREATE TABLE agent_profiles (
 id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL, icon TEXT NOT NULL,
 accent_color TEXT NOT NULL, system_prompt TEXT NOT NULL, provider_id TEXT REFERENCES agent_providers(id) ON DELETE SET NULL,
 model TEXT NOT NULL DEFAULT '', allowed_tools_json TEXT NOT NULL, builtin INTEGER NOT NULL, enabled INTEGER NOT NULL,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE agent_runs (
 id TEXT PRIMARY KEY, agent_id TEXT NOT NULL, context_kind TEXT NOT NULL, context_ref TEXT NOT NULL, prompt TEXT NOT NULL,
 mode TEXT NOT NULL, status TEXT NOT NULL, response_markdown TEXT NOT NULL, tool_calls_json TEXT NOT NULL,
 proposals_json TEXT NOT NULL, applied_count INTEGER NOT NULL DEFAULT 0, duration_ms INTEGER NOT NULL,
 created_at TEXT NOT NULL, completed_at TEXT NOT NULL
);
CREATE INDEX agent_run_history ON agent_runs(agent_id,created_at DESC);
CREATE TABLE telemetry_events (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('mcp_call','export_compile','translation')), name TEXT NOT NULL,
 status TEXT NOT NULL, duration_ms INTEGER NOT NULL, meta_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL
);
CREATE INDEX telemetry_activity ON telemetry_events(kind,created_at DESC);
INSERT INTO agent_profiles(id,slug,name,icon,accent_color,description,system_prompt,allowed_tools_json,builtin,enabled,created_at,updated_at)
SELECT slug,slug,name,icon,color,description,description,tools,1,1,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM (
 SELECT 'drama-director' AS slug,'做剧导演 Agent' AS name,'clapperboard' AS icon,'amber' AS color,'读取剧集五阶段与设定集，辅助改写分场、补全镜头与诊断节奏' AS description,'["weft_drama_get","weft_template_search","weft_template_render","weft_asset_search"]' AS tools
 UNION ALL SELECT 'prompt-refiner','提示词精修师','wand','violet','根据变量契约和目标模型优化提示词。','["weft_template_search","weft_template_render","weft_drama_get"]'
 UNION ALL SELECT 'template-translator','模板翻译官','languages','sky','翻译模板正文，保留变量、资产引用与结构。','["weft_template_search","weft_template_render"]'
 UNION ALL SELECT 'darkroom-critic','暗房质检官','aperture','emerald','结合暗房资产与定妆槽位，检查视觉连续性。','["weft_asset_search","weft_kit_resolve","weft_drama_get"]'
);
