# Weft architecture

## From capture to a search result

1. Studio, the CLI or an MCP adapter submits a file, clip, snippet or thought. Capture services turn text into a document and pass bytes and metadata to the same vault ingest service.
2. The content-addressed store hashes the stream with SHA-256. Under the data directory, `vault/objects/sha256/aa/bb/<digest>` stores one object per digest. Staging uses `vault/tmp`. Derivatives go under `vault/derived`. Matching an existing active asset by blob digest can return that asset as a duplicate.
3. SQLite in WAL mode stores durable assets, tags, collections, project links, analysis metadata, registered agents, automation rules and per-locale translations in `vault/weft.db`. Foreign keys are enabled. A writable store uses one database connection and starts write transactions with `BEGIN IMMEDIATE`. Media analysis can populate image dimensions, palette, thumbnail and perceptual hash after ingest.
4. The daemon hydrates its index from SQLite at startup. Mutations update affected in-memory documents or collection/project mappings and publish sequenced events on `events.Hub`. SQLite and the CAS survive a restart. Ordinals, search postings and response caches can be rebuilt.

`WEFT_DATA` selects the data directory. Defaults include `~/Library/Application Support/weft` on macOS, the XDG data directory on Linux and the local app data directory on Windows. See [path resolution](../internal/platform/paths.go) and the [storage capability](../openspec/specs/vault-and-bitset-index/spec.md).

### Schema evolution (Migrations 005, 006 and 007)

- **Migration `005_creator_workbench`** extended `assets` with creator lifecycle stage (initially `spark`), 0–5 rating, provenance, summary, excerpt, language and last-used timestamp; added Smart Folders (with 4 seeded built-in folders), `tag_groups`, `tag_meta`, `creator_projects`, ordered role-bearing `project_assets`, a 20-entry undoable `change_log` and five built-in Creator Skills. [Migration 005 SQL](../internal/vault/migrate/migrations/005_creator_workbench.up.sql)
- **Migration `006_m10_acp_engine_i18n`** adds:
  - `acp_agents` (seeding built-in `weft-byok`), `agent_sessions` and `agent_messages` for unified BYOK, ACP stdio and headless CLI execution
  - `automation_rules` (seeding 3 disabled-by-default templates) and `automation_runs` for event-driven automation
  - `content_translations` (keyed by `entity_type`, `entity_id`, `locale` with SHA-256 `source_hash`) and `glossary_terms` for lossless bilingual versioning
- **Migration `007_m12_tasks_topics_deploy`** adds:
  - `topics` and `topic_modules` (`design`, `code`, `content`, `release`, `research`) linking assets, Build projects and tags into structured workspaces
  - `creator_tasks` (`todo`, `in_progress`, `review`, `done`; priorities `p0`–`p3`; `user`/`agent` assignees; `source_md_line` for 2-way Build checklist sync)
  - `deployments` recording `vercel`, `cloudflare` and offline `bundle` runs for single-pack storefronts and full Creator Hubs, with automatic `creator_projects.showcase_url` writeback on HTTPS project deploys

## Why browsing stays fast

Each indexed asset has an ordinal. A dense `[]uint64` encodes membership in a tag, stage, source, aspect, QA or collection bucket with one bit per ordinal. Intersection, union and exclusion operate a machine word at a time. A color query narrows candidates by RGB bucket and checks actual swatches. Size and date ranges visit active documents.

The text index lowercases title, note, summary, excerpt, URL and tag keys. Unique 1-rune, 2-gram and 3-gram postings support both `AI` and `灵感`. Longer terms intersect overlapping trigrams and check the surviving text for the substring. Search intersects the result with visibility filters and collects a page in the requested sort order. [Index](../internal/vault/index/index.go) · [Query reference](sooty-query-syntax.md)

Facets and Insights cache both a DTO and serialized JSON. A read at the same generation reuses the bytes, giving O(1) cache lookup. The first reader after invalidation rebuilds the snapshot under a lock. Insights also tracks telemetry generation, localizes `next_actions` by `?locale=zh-CN|en` and exposes top-8 `tag_cooccurrence` pairs. `GET /api/v1/tags` attaches up to 4 `preview_assets` and 5 dominant `palette` swatches per tag in a single aggregate query without N+1 database calls. Smart Folder counts are computed during a facet rebuild; opening a folder evaluates its expression to retrieve actual rows. [Snapshot implementation](../internal/vault/index/snapshots.go)

The M8 final benchmark measured 0.0055 ms for a warm facet response, 0.0150 ms for insights and 0.2236 ms for the wide/color filter on 10k assets. Cold hydration took 208.31 ms. To exercise the checked-in 10k fixtures and see counts and timings on your machine, run:

```sh
CGO_ENABLED=0 go test -count=1 -v -run 'Test10kSubMillisecondPerformance|TestPostM8HTTP10kSpeedupReport' ./internal/vault/index ./internal/httpapi
```

## Agents, planning, bilingual and cloud deploy services

- **Unified Agent Runtime (`internal/acp/`):** Dispatches `byok`, `acp_stdio` (JSON-RPC 2.0 over stdin/stdout) and `headless_cli` (`claude`, `codex`, `agy` or generic line-stream CLI) agents behind per-agent concurrency semaphores, timeout process-group kills (`Setpgid`), minimal environment allowlists and `allowed_dirs` checks. Publishes `agent.chunk` and `agent.status` over `GET /api/v1/events`. [ACP & dynamic engine guide](acp-and-engine.md)
- **Event-Driven Dynamic Engine (`internal/engine/`):** Subscribes to `events.Hub` (`vault.asset`, `creator.tags`, `creator.project`), matches rules using the RAM `index.Engine`, enforces 30-second `(rule_id, entity_id)` deduplication and `depth <= 2` recursion caps, broadcasts `engine.run` and hot-reloads JSON/YAML rules and skills from `${WEFT_DATA}/engine/`. [ACP & dynamic engine spec](../openspec/specs/acp-and-dynamic-engine/spec.md)
- **Tasks, Topics & Cross-Entity Tags (`internal/vault/store/`):** Persists `topics`, `topic_modules` and `creator_tasks`, reconciles Build Markdown `- [ ]`/`- [x]` checklists via `POST /api/v1/projects/{id}:sync-tasks`, dispatches task runs through `acp.Manager` (`POST /api/v1/tasks/{id}:run-agent`), aggregates assets/tasks/topics/modules per `#tag` (`GET /api/v1/tags/{key}/entities`) and broadcasts `creator.task` and `creator.topic` SSE events. [Tasks & topics guide](tasks-and-topics.md)
- **Bilingual & Translation Service (`internal/translate/`):** Protects fenced code, inline code, readable `@[Title](weft://asset|task|topic|module/<id>)` mentions, legacy bare `weft://...` URIs, URLs, YAML frontmatter keys and locked `glossary_terms` using `[[WEFT_KEEP_N]]` sentinels before translating via BYOK, ACP or honest `offline_glossary` fallback; broadcasts `translation.updated` and feeds bilingual `showcase.html` and `.weftpack` exports. [Bilingual guide](bilingual-and-translation.md)
- **Cloud Deploy Engine (`internal/deploy/`):** Detects local `vercel` / `wrangler` CLIs via `exec.LookPath` and `os.UserHomeDir()` / `os.UserConfigDir()`, verifies Vercel/Cloudflare tokens into owner-only `0600` `provider_credentials.json` (`deploy-vercel`, `deploy-cloudflare`), compiles zero-`allow-same-origin` bilingual single-pack storefronts or Creator Portfolio Hubs into offline `.zip` bundles (`index.html`, `vercel.json`, `wrangler.toml`, `README.deploy.md`) or deploys via Vercel API v13 / Cloudflare Pages while streaming `deploy.progress` SSE updates. [Vercel & Cloudflare deploy guide](deploy-vercel-cloudflare.md)

## Daemon, desktop and Studio

One writable server holds the per-vault leader lock and advertises its endpoint in the run directory. Headless `weft serve` defaults to the control socket on Unix. `weft up` serves Studio over loopback HTTP on an available port. The CLI discovers the leader for interactive capture, search, tag and agent operations. Explicit local operations open the store themselves and pay the index hydration cost. [Daemon entry points](../internal/app/app.go) · [CLI modes](cli-and-mcp.md)

The MyGo desktop shell (`desktop/main.go <= 150` lines) attaches to a compatible daemon or spawns one, serves an embedded renderer under its application protocol and proxies API requests. A second launch focuses the existing window. A capsule window handles quick capture and search. Native file-drop handling keeps host paths out of renderer JavaScript. [Desktop entry point](../desktop/main.go)

Studio uses Preact/Compat, TanStack Query for server data and Zustand for UI state, with zero heavy frontend charting or editor libraries. Feature routes and heavier previews load on demand. Five low-saturation themes (`light`, `dark`, `sage`, `sand`, `midnight`) share calibrated `--chart-1..5` and `--syn-*` CSS variables on one semantic token ladder gated by WCAG 2.1 contrast tests. A collapsible right edge hover-peek drawer (`RightDrawerHost`), bottom floating Agent command bar (`FloatingAgentBar`), Tags Visual Gallery, magazine-grade `WeftMarkdown` and pure-SVG Insights charts keep bundle size small while keeping every non-test `.tsx` file at or below 400 lines. [Creator workflow](creator-workflow.md) · [Vite configuration](../studio/vite.config.ts) · [Grid window](../studio/src/features/vault/useVirtualGrid.ts)

Studio state is split by owner rather than by convenience. **TanStack Query** holds every server fact (assets, tasks, topics, projects, audio, identity, sync, licensing). **`state/ui.ts`** holds only cross-route transient UI: drawers, theme, selection, composer and sheet state. **`state/undoStore.ts`** is the single client entry for reversible actions; a server change id is stored as metadata so a server-side undo stays possible once the session stack is empty. Two shared color modules keep identity and meaning apart: `design/swatches.ts` supplies the twelve paper identity colors for topics, folders, tags and sticky notes, and `design/stageColors.ts` maps asset and project stages, while `--ok`, `--signal`, `--star` and `--danger` carry meaning only. The layout and motion rules of the shell are executable contracts (`app/AtelierShell.test.tsx`, `design/motionPolicy.test.ts`) rather than review-only guidance. [Atelier closure](m21-studio-atelier-closure.md)

Studio negotiates response envelopes with `Accept: application/vnd.weft.studio.v2+json` while keeping the `/api/v1/*` paths and legacy JSON shape available to older clients. Successful responses use `{ data, meta }`, and failures use `{ error, meta }`. The metadata carries the API version and a request identifier so the UI can show an actionable retry state without exposing server paths. The shared Studio API client unwraps both formats, which keeps CLI, MCP and embedded desktop consumers on the legacy contract during the transition. [Response types](../pkg/apitypes/envelope.go) · [API client](../studio/src/api/client.ts)

## Security boundaries

| Boundary | Enforcement |
| --- | --- |
| Local browser → API | Accept loopback Hosts and matching or explicitly allowed local Origins. Check cross-site fetch metadata. On token-protected endpoints, mutating operations require a valid session cookie or `X-Weft-Token`, subject to explicit auth/preview and MCP dispatch rules. |
| Local app → media | Short-lived signed media capabilities bind asset, variant and expiry. Byte-range reads support seeking with HTTP 206. HTML and SVG receive `nosniff` and a sandbox CSP with an opaque origin (zero `allow-same-origin`). |
| Web clipper → network | Accept public HTTP(S) URLs, reject embedded user information, validate redirects, resolve and check addresses at dial time and connect to a checked IP. The fetch client disables proxies, limits read size to 2 MiB and times out after 8 seconds. An unavailable page can still become a bookmark. |
| Thought → storage | Redact recognized credentials and host paths in thought text and titles before hashing. Uploaded media retain their original bytes. Review rights and sensitivity flags before sharing. |
| Provider & Cloud Deploy → credential file | LLM and cloud deploy tokens (`deploy-vercel`, `deploy-cloudflare`) live outside SQLite in `provider_credentials.json`. Atomic replacement uses mode `0600`. Reads require an owner-only regular file. Provider responses expose status and redacted accounts (`has_api_key`, `connected`, `auth_source`), never plaintext tokens. |
| ACP / Headless CLI → subprocess | External binaries are opt-in (`enabled=0` until registered/enabled). Subprocesses inherit only minimal `PATH`/`HOME`/`LANG` + `env_allowlist`, validate `workdir` against `allowed_dirs`/Vault root, enforce `max_concurrency` and `timeout_sec` with `Setpgid` process-group cleanup, and emit Approve-Before-Apply proposals instead of silently mutating SQLite. |
| Dynamic engine → rules | 30-second `(rule_id, entity_id)` deduplication, `depth <= 2` recursion cap, auditable `actor="engine:<slug>"` entries in `change_log` (undoable via `⌘Z`), and non-mutating `:test` dry-runs. |
| Project → buyer & static host | Public pack export, audit, single-language/bilingual `showcase.html` and offline `deploy/bundle.zip` exclude `user-private` rights and non-normal sensitivity, validate HTTPS checkout URLs, and enforce zero `allow-same-origin` sandbox CSP. |

[Request middleware](../internal/httpapi/middleware.go) · [Media server](../internal/httpapi/media.go) · [Clipper](../internal/capture/capture.go) · [Credential storage](../internal/agent/credentials.go) · [Commercial contract](../openspec/specs/commercial-pack-and-showcase/spec.md)
