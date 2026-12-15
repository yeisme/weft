# M12 hybrid live Markdown, Tasks/Topics/Modules and cloud deploy design

## Context

Weft runs as a local-first single-leader pure-Go daemon (`CGO_ENABLED=0`, SQLite WAL + SHA-256 CAS + RAM bitset index) serving Preact Studio and the MyGo desktop shell. M12 builds on Migration `006` (ACP agents, dynamic engine, bilingual versioning) and the M11 floating-glass primitives (`PageFrame`, `SegmentedPill`, `weft-glass-float`, `weft-card-interactive`) without adding heavy frontend editor/charting dependencies or breaking backward compatibility with existing vaults and `.weftpack` archives.

## Goals

1. Make Markdown blueprints readable and direct to edit via block-level Live Preview, readable `@[Title](weft://...)` references, cursor-anchored `@` / `/` popovers and a 2-row Build header.
2. Promote tasks, topics and topic modules to durable SQLite entities with 2-way Build checklist sync, one-click ACP/BYOK Agent execution and cross-entity `#tag` resolution.
3. Enable zero-friction static deployment of single-pack bilingual storefronts and multi-pack Creator Hubs to Vercel, Cloudflare Pages or offline `.zip` bundles without leaking credentials into SQLite, logs, API payloads or `.weftpack` archives.
4. Keep every existing repository invariant intact (`CGO_ENABLED=0`, zero `-race`, non-test `.tsx <= 400` lines, `desktop/main.go <= 150` lines, zero `<select>`, zero `allow-same-origin`, zero host paths).

## Decisions

### 1. Migration `007` and Domain Storage (`internal/vault/store/`)

- **Four additive tables (`007_m12_tasks_topics_deploy.{up,down}.sql`):**
  - `topics(id, slug UNIQUE, name, description, color, icon, status, cover_asset_id, tags_json, sort_order, created_at, updated_at)` with `status CHECK('active','paused','archived')` and `cover_asset_id REFERENCES assets(id) ON DELETE SET NULL`.
  - `topic_modules(id, topic_id, project_id, name, summary, kind, status, sort_order, asset_ids_json, tags_json, created_at, updated_at)` with `topic_id REFERENCES topics(id) ON DELETE CASCADE`, `project_id REFERENCES creator_projects(id) ON DELETE SET NULL`, `kind CHECK('design','code','content','release','research')` and `status CHECK('todo','active','done')`.
  - `creator_tasks(id, title, description_md, status, priority, due_at, topic_id, module_id, project_id, asset_ids_json, tags_json, assignee_kind, assignee_agent_id, source_md_line, sort_order, created_at, updated_at)` with `status CHECK('todo','in_progress','review','done')`, `priority CHECK('p0','p1','p2','p3')` and `assignee_kind CHECK('user','agent')`.
  - `deployments(id, provider, target_kind, project_id, site_name, locale, status, url, inspect_url, account_name, summary, error_message, duration_ms, created_at, updated_at)` with `provider CHECK('vercel','cloudflare','bundle')`, `target_kind CHECK('project','hub')` and `status CHECK('pending','building','ready','failed')`.
- **Two-way Build checklist sync (`SyncProjectChecklistTasks`):** `POST /api/v1/projects/{id}:sync-tasks` parses `- [ ]` and `- [x]` checklist items from `creator_projects.markdown_doc`, idempotently creates or updates `creator_tasks` linked by `(project_id, source_md_line)` (or matching title), and writes completion status back when synced tasks are toggled in `/tasks`.
- **One-click Agent task dispatch (`POST /api/v1/tasks/{id}:run-agent`):** Builds a prompt containing task title, description, linked assets and parent topic/module context, dispatches it through `acp.Manager` (`assignee_agent_id`, defaulting to `weft-byok`), transitions `todo`/`in_progress` tasks to `review`, persists the session reference and broadcasts `creator.task`.
- **Cross-entity tag aggregation (`ListTagEntities`):** `GET /api/v1/tags/{key}/entities` resolves matching vault assets alongside `creator_tasks`, `topics` and `topic_modules` whose `tags_json` contains the normalized key.

### 2. Readable `@[Title](weft://...)` Syntax & Live Preview Markdown

- **Unified backward-compatible reference grammar:** New insertions write `@[Title](weft://asset/<id>)`, `@[Title](weft://task/<id>)`, `@[Title](weft://topic/<id>)` or `@[Title](weft://module/<id>)`, plus inline `#tag` chips (preceded by line start or whitespace so headings and hex colors like `#141413` stay untouched). Legacy bare `weft://asset/<id>` links continue to parse, render, translate and rewrite with zero data migration required.
- **Lossless translation and `.weftpack` rewrite:**
  - `internal/translate/preserve.go` protects both `@[...](weft://(asset|task|topic|module)/<id>)` and bare `weft://(asset|task|topic|module)/<id>` via `[[WEFT_KEEP_N]]` sentinels so neither URIs nor human labels are corrupted.
  - `internal/vault/pack/pack.go` rewrites `weft://asset/<oldID>` inside both readable `@[Title](weft://asset/<oldID>)` and bare `weft://asset/<oldID>` references across primary and translated `markdown_doc` fields on buyer import.
- **Zero-dependency block-level Live Preview (`LiveMarkdownEditor.tsx`):** Splits Markdown along structural boundaries (frontmatter, headings, paragraphs, checklists/lists, fenced code blocks, callouts, `<details>`, tables) with exact line offsets. Unfocused blocks render through `WeftMarkdown` (interactive checkboxes, entity chips with hover Quick Look, asset preview cards); clicking a block mounts an auto-sized `<textarea>` wired to `MarkdownMentionPopover` (`@` and `/`); blur or `⌘/Ctrl+Enter` returns to rendered preview. Build exposes `Live` (default), `Split`, `Source` and `Preview` via `SegmentedPill` and compresses the top chrome from 5 rows to 2 rows (`+130px` vertical space), moving `ProjectAssetStrip` into a glass popover. `AssetInspector` notes share the same `@` mention popover.

### 3. Dual-Channel Cloud Auth & Static Deploy Engine (`internal/deploy/`)

- **Credential isolation:** Vercel and Cloudflare tokens live strictly inside `${WEFT_DATA}/provider_credentials.json` (`0600` owner-only via `agent.Credentials`) under keys `deploy-vercel` and `deploy-cloudflare`. Plaintext tokens are never stored in SQLite, written to logs, exported in `.weftpack` or returned by any HTTP endpoint.
- **Dual-channel fast login (`auth.go`):**
  1. **Local CLI detection & browser OAuth (`:cli-login`):** Uses `exec.LookPath` for `vercel` / `wrangler` and inspects CLI config locations via `os.UserHomeDir()` / `os.UserConfigDir()` (zero hardcoded host paths) plus `VERCEL_TOKEN` / `CLOUDFLARE_API_TOKEN` env fallback. `:cli-login` launches non-blocking `vercel login` / `wrangler login`, extracts OAuth verification URLs and device codes, streams progress via `deploy.progress` SSE, or returns an exact guided command hint when the CLI is absent.
  2. **Token connect (`:connect`):** Verifies supplied tokens via an injectable `http.Client` against Vercel (`GET /v2/user`, `GET /v2/teams`) or Cloudflare (`GET /client/v4/user/tokens/verify`, `GET /client/v4/accounts`), auto-fetches available Teams/Accounts, saves the token to `0600` `agent.Credentials` and returns a redacted `DeployProviderStatusDTO`.
- **Static site compilation & offline bundle (`bundle.go`):**
  - `target=project` compiles a standalone single-pack bilingual `index.html` (reusing `showcase.html` privacy filtering and zero-`allow-same-origin` rules) alongside `vercel.json`, `wrangler.toml` and `README.deploy.md`.
  - `target=hub` compiles a Swiss paper bilingual Creator Portfolio Hub indexing all `realized` and `monetized` projects with pure-CSS zero-script `中 / EN` switching, pricing and checkout links.
  - `GET /api/v1/deploy/bundle.zip` works completely offline with zero cloud accounts configured.
- **Execution & `showcase_url` writeback (`deployer.go`):** `POST /api/v1/deploy/run` emits `deploy.progress` SSE events, deploys through Vercel Deployments API v13 (`POST /v13/deployments` with inline file payload, no CLI required), Cloudflare Pages API / Wrangler, or records an offline `bundle` artifact; persists a row in `deployments`; and automatically updates `creator_projects.showcase_url` when a project deployment yields an HTTPS URL.

## Wire Contract

### Migration `007` (`007_m12_tasks_topics_deploy.{up,down}.sql`)

- `topics(id, slug UNIQUE, name, description, color, icon, status, cover_asset_id, tags_json, sort_order, created_at, updated_at)`
- `topic_modules(id, topic_id, project_id, name, summary, kind, status, sort_order, asset_ids_json, tags_json, created_at, updated_at)`
- `creator_tasks(id, title, description_md, status, priority, due_at, topic_id, module_id, project_id, asset_ids_json, tags_json, assignee_kind, assignee_agent_id, source_md_line, sort_order, created_at, updated_at)`
- `deployments(id, provider, target_kind, project_id, site_name, locale, status, url, inspect_url, account_name, summary, error_message, duration_ms, created_at, updated_at)`

### EventHub SSE Events (`GET /api/v1/events`)

- `creator.task` — task created, updated, deleted, synced from Build or dispatched to an agent
- `creator.topic` — topic or module created, updated or deleted
- `deploy.progress` — step-by-step cloud deploy or CLI OAuth login progress updates

### HTTP Endpoints & CLI Commands

| Surface | Contract |
| --- | --- |
| `GET/POST /api/v1/topics`, `GET/PATCH/DELETE /api/v1/topics/{id}` | List/manage topics; `TopicDTO` embeds `modules: TopicModuleDTO[]`, `open_task_count` and `total_task_count`. |
| `POST /api/v1/topics/{id}/modules`, `PATCH/DELETE /api/v1/modules/{id}` | Create, edit or delete topic modules (`design`, `code`, `content`, `release`, `research`) attaching `asset_ids`, `project_id` and `tags`. |
| `GET/POST /api/v1/tasks`, `PATCH/DELETE /api/v1/tasks/{id}` | Filterable (`status`, `priority`, `topic_id`, `module_id`, `project_id`, `assignee_kind`, `tag`) task CRUD. |
| `POST /api/v1/tasks/{id}:run-agent` | Dispatch task + linked context to `acp.Manager`, return `{task, session_id, run_id?, message_markdown, provider_mode}`, move active tasks to `review`. |
| `POST /api/v1/projects/{id}:sync-tasks` | Idempotent 2-way sync between project Markdown `- [ ]`/`- [x]` checklists and `creator_tasks`, returning `{synced, created, updated, items}`. |
| `GET /api/v1/tags/{key}/entities` | Cross-entity tag lookup returning `{tag, assets, tasks, topics, modules}`. |
| `GET /api/v1/deploy/providers` | Redacted Vercel & Cloudflare status list (`provider`, `connected`, `auth_source`, `cli_installed`, `cli_version`, `cli_command`, `account_label`, `accounts`, `selected_account_id`, `token_create_url`, `checked_at`). |
| `POST /api/v1/deploy/providers/{provider}:connect`, `:cli-login`, `DELETE .../providers/{provider}` | Verify & store `0600` token (auto-fetching Teams/Accounts), launch guided CLI OAuth, or disconnect/delete stored token. |
| `GET /api/v1/deploy/bundle.zip?target=project\|hub&project_id=&locale=bilingual` | Stream offline static ZIP containing `index.html`, `vercel.json`, `wrangler.toml` and `README.deploy.md`. |
| `POST /api/v1/deploy/run`, `GET /api/v1/deploy/history?limit=30` | Run `vercel`, `cloudflare` or `bundle` deploy with `deploy.progress` SSE, record `deployments` history, and auto-fill `creator_projects.showcase_url` on HTTPS project deploys. |
| `weft task list`, `weft deploy bundle --target hub\|project [--project <id>] --out <file.zip>` | CLI access for scripting and release verification. |

## Risks and Verification

- **Credential leakage.** Mitigated by storing tokens exclusively in `0600` `provider_credentials.json`, omitting secret fields from DTOs, and verifying zero secret keys in `GET /api/v1/deploy/providers` inside unit tests and `scripts/release-verify.sh`.
- **Broken references across translation or `.weftpack` import.** Mitigated by unit tests in `internal/translate` and `internal/vault/pack` plus live daemon checks in `scripts/release-verify.sh` proving `@[Title](weft://asset/<id>)` survives both translation and fresh buyer import ID rewriting.
- **HTML sandbox regressions in generated sites.** Mitigated by checking zero `allow-same-origin` across both `showcase.html` and `deploy/bundle.zip` `index.html` in automated tests and `release-verify.sh`.
- **UI component bloat and localization drift.** Enforced by `studio/src/**/*.tsx <= 400` lines, zero `<select>`, `mdBuildCopy.test.ts` + `i18n.test.ts` 100% ZH/EN parity, and `1440×900` 8-page × 4-theme Chromium QA.
