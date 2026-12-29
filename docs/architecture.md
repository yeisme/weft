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
- **Migrations `008`–`014`** add Spatial Canvas, Research Watches, Remote ACP (`008`), local identity/sync OpLog (`009`), storefront metadata (`010`), audio library & reversible history (`011`), legacy share links (`012`), **Migration `013_prototype_and_playbook`** adding 10 tables (`design_systems`, `prototypes`, `prototype_screens`, `prototype_revisions`, `prototype_annotations`, `pattern_cards`, `prompt_recipes`, `taste_rules`, `distill_inbox`, `tag_aliases`) plus `prototype` canvas nodes and `flow` canvas edges, and the export-only share ledger (`014`). [Migration 014 SQL](../internal/vault/migrate/migrations/014_share_exports.up.sql)

## Formats and previews

Manual ingest keeps every nonempty file within the byte limit. The [format list](../internal/vault/format/format.go) maps signatures, container contents and name hints to a MIME type, a family and one of the five existing media kinds. The original name belongs to the asset. A digest shares one set of facts and previews across assets.

Migration 019 adds `blob_facts` and the FTS5 table `blob_text`. Workers read immutable objects outside write transactions, then publish an `analyzed` event. On startup the vault revisits missing and outdated results, newest first. A preview starts as `pending` and ends as `ready`, `client` (a visible Studio window can draw it) or `none`. Plain text and sound need no missing-cover message. A ready picture carries `preview_width` and `preview_height`, independent of the source dimensions. Catch-up reuses current raster and sound analysis when its files exist. EXIF orientation can replace an old picture and correct the stored dimensions. Unchanged pictures, MIME types and media kinds need no event during reuse. The list reads facts with one primary-key join. Search asks SQLite for matches in file text and combines the returned IDs with the in-memory index.

Use `display_url` for viewing or playback and `content_url` for the original. The picture variants `thumb256` and `preview1024` return a picture or 404. Only PNG, JPEG, GIF, WebP and audio requests may wait for a worker, for up to three seconds. Missing pictures return a non-cacheable 404. For video, `display_url` points to the original if playback is possible and is absent otherwise. The still lives at `preview_url`. Studio requests `previews:pending?for=video,woff2` so the server filters by family or format before limiting results.

Studio keeps specialized cards and readers. PDF uses the browser viewer. Text files under 2 MiB use `variant=text` when available. Other documents can show extracted UTF-8 text beside a choice of cover. The local open action rejects forwarded requests and startup removes temporary open directories older than a day.

Unknown files download as sandboxed attachments. Public pages can show a picture of artwork without exposing its source file.

## Folders, the trash and what is kept of the Agents

Migration 023 gives folders an order, a pin and a note, and lets them lie in the trash as they are: the row, its members and its subfolders stay, marked with when they went in and with which entry of the trash they went. Putting back removes the marks. What went in together is one entry and one step to undo. Deleting for good removes the rows and, when no other asset, prototype or pattern card uses the file, the file. `weft vault gc` only looks for files without any asset; a file in the trash is in use. [Trash store](../internal/vault/store/trash.go)

Migration 022 writes a row for every turn of an Agent when it starts, the messages waiting behind it, and research started from links. After a restart what was open is marked as interrupted, waiting messages stay but are not sent by themselves, and an idle daemon does not stop while something runs. [Turns](../internal/acp/turn_record.go) · [Link research](../internal/research/links.go)

Migrations are applied one by one when their number is not in `schema_migrations` yet, so branches may arrive in any order as long as their numbers differ. Two files with one number are an error at start.

## Reading web pages

`internal/webpage` is the only code that opens a page: for capture, link research, scheduled watches and covers. It dials public addresses only and checks every redirect again, sends no cookies, waits 5 seconds to connect and 15 for a page, and takes at most 4 MiB of HTML or 20 MiB of a PDF. It returns the text as Markdown, the facts of the page, its links and its picture, or the reason why it could not be read. Pages it follows by itself obey `robots.txt` and keep a pause per host. [Reader](../internal/webpage/webpage.go)

## Why browsing stays fast

Each indexed asset has an ordinal. A dense `[]uint64` encodes membership in a tag, stage, source, aspect, QA or collection bucket with one bit per ordinal. Intersection, union and exclusion operate a machine word at a time. A color query narrows candidates by RGB bucket and checks actual swatches. Size and date ranges visit active documents.

The text index lowercases title, note, summary, excerpt, URL and tag keys. Unique 1-rune, 2-gram and 3-gram postings support both `AI` and `灵感`. Longer terms intersect overlapping trigrams and check the surviving text for the substring. Search intersects the result with visibility filters and collects a page in the requested sort order. [Index](../internal/vault/index/index.go) · [Query reference](sooty-query-syntax.md)

Facets and Insights cache both a DTO and serialized JSON. A read at the same generation reuses the bytes, giving O(1) cache lookup. The first reader after invalidation rebuilds the snapshot under a lock. Insights also tracks telemetry generation, localizes `next_actions` by `?locale=zh-CN|en` and exposes top-8 `tag_cooccurrence` pairs. `GET /api/v1/tags` attaches up to 4 `preview_assets` and 5 dominant `palette` swatches per tag in a single aggregate query without N+1 database calls. Smart Folder counts are computed during a facet rebuild; opening a folder evaluates its expression to retrieve actual rows. [Snapshot implementation](../internal/vault/index/snapshots.go)

The M8 final benchmark measured 0.0055 ms for a warm facet response, 0.0150 ms for insights and 0.2236 ms for the wide/color filter on 10k assets. Cold hydration took 208.31 ms. To exercise the checked-in 10k fixtures and see counts and timings on your machine, run:

```sh
CGO_ENABLED=0 go test -count=1 -v -run 'Test10kSubMillisecondPerformance|TestPostM8HTTP10kSpeedupReport' ./internal/vault/index ./internal/httpapi
```

## Agents, planning, bilingual and cloud deploy services

- **Unified Agent Runtime (`internal/acp/`):** Dispatches `byok`, `acp_stdio` (JSON-RPC 2.0 over stdin/stdout) and `headless_cli` (`claude`, `codex`, `agy` or generic line-stream CLI) agents behind per-agent concurrency semaphores, timeout process-group kills (`Setpgid`), minimal environment allowlists and `allowed_dirs` checks. Publishes `agent.chunk` and `agent.status` over `GET /api/v1/events`, which a client can [leave and pick up again](agent-streaming-and-dispatch.md#keep-the-stream-without-losing-anything). [ACP & dynamic engine guide](acp-and-engine.md)
- **Event-Driven Dynamic Engine (`internal/engine/`):** Subscribes to `events.Hub` (`vault.asset`, `creator.tags`, `creator.project`), matches rules using the RAM `index.Engine`, enforces 30-second `(rule_id, entity_id)` deduplication and `depth <= 2` recursion caps, broadcasts `engine.run` and hot-reloads JSON/YAML rules and skills from `${WEFT_DATA}/engine/`. [ACP & dynamic engine spec](../openspec/specs/acp-and-dynamic-engine/spec.md)
- **Tasks, Topics & Cross-Entity Tags (`internal/vault/store/`):** Persists `topics`, `topic_modules` and `creator_tasks`, reconciles Build Markdown `- [ ]`/`- [x]` checklists via `POST /api/v1/projects/{id}:sync-tasks`, dispatches task runs through `acp.Manager` (`POST /api/v1/tasks/{id}:run-agent`), aggregates assets/tasks/topics/modules per `#tag` (`GET /api/v1/tags/{key}/entities`) and broadcasts `creator.task` and `creator.topic` SSE events. [Tasks & topics guide](tasks-and-topics.md)
- **Bilingual & Translation Service (`internal/translate/`):** Protects fenced code, inline code, readable `@[Title](weft://asset|task|topic|module/<id>)` mentions, legacy bare `weft://...` URIs, URLs, YAML frontmatter keys and locked `glossary_terms` using `[[WEFT_KEEP_N]]` sentinels before translating via BYOK, ACP or honest `offline_glossary` fallback; broadcasts `translation.updated` and feeds bilingual `showcase.html` and `.weftpack` exports. [Bilingual guide](bilingual-and-translation.md)
- **Cloud Deploy Engine (`internal/deploy/`):** Detects local `vercel` / `wrangler` CLIs via `exec.LookPath` and `os.UserHomeDir()` / `os.UserConfigDir()`, verifies Vercel/Cloudflare tokens into owner-only `0600` `provider_credentials.json` (`deploy-vercel`, `deploy-cloudflare`), compiles zero-`allow-same-origin` bilingual single-pack storefronts or Creator Portfolio Hubs into offline `.zip` bundles (`index.html`, `vercel.json`, `wrangler.toml`, `README.deploy.md`) or deploys via Vercel API v13 / Cloudflare Pages while streaming `deploy.progress` SSE updates. [Vercel & Cloudflare deploy guide](deploy-vercel-cloudflare.md)
- **Prototype Studio Engine (`internal/prototype/`):** Manages 5 bundled `DESIGN.md` design systems + pure-Go WCAG palette extraction from Vault assets, stores screen HTML snapshots in SHA-256 CAS (`prototype_revisions`), compiles zero-CDN previews with stripped external scripts, inlined `compat.css` / `tokens.css` / nonce-gated `bridge.js`, supports multi-screen flows, live Tweaks, variants (`refine`/`explore`/`reimagine`), element-pinned annotations, deterministic 5-axis critique (`0–10`), Spatial Canvas sync and engineering handoff export. [Prototype Studio & Playbook guide](prototype-studio-and-playbook.md)
- **Designer Playbook Engine (`internal/playbook/`):** Persists structured Pattern Cards, SQLite parameterized Prompt Recipes (`{{variable}}` rendering & reuse stats), six-dimensional tag taxonomy (`feature:`, `pattern:`, `component:`, `style:`, `domain:`, `platform:`) with 31 bilingual `tag_aliases`, private-by-default Taste Memory (`TASTE.md`), Approve-Before-Apply `distill_inbox`, Reverse Prompting and Domain Synthesis into `/build`. [Designer Playbook spec](../openspec/specs/designer-playbook/spec.md)

## Boundaries in the local HTTP server

- [Agent messages](../internal/httpapi/agent.go) prepare a single turn for either a synchronous result or a [per-turn event stream](../internal/httpapi/agent_stream.go). The stream subscribes before submission, filters by session and available turn and run IDs, and releases its subscription on return. An item dropped while queued ends with a cancellation.
- A provider update keeps the old credential until the new record is saved. If the record write fails, the server attempts to remove the replacement. [Proposal descriptions](../internal/httpapi/agent_synergy.go) carry the proposed change to the user. [Approval handlers](../internal/httpapi/agent_proposals.go) apply it through the corresponding service.
- [Document rendering](../internal/workpage/document.go) resolves the current translation and asset references once per document. The image budget belongs to that render. HTML, print and rich text use the same public projection. [Share exports](../internal/httpapi/share_export.go) assemble the public or sealed files and write the archive in sorted path order. The order is deterministic even when file contents differ between exports.

## Daemon, desktop and Studio

One writable server holds the per-vault leader lock and advertises its endpoint in the run directory. Headless `weft serve` defaults to the control socket on Unix. `weft up` serves Studio over loopback HTTP on an available port. The CLI discovers the leader for interactive capture, search, tag and agent operations. Explicit local operations open the store themselves and pay the index hydration cost. [Daemon entry points](../internal/app/app.go) · [CLI modes](cli-and-mcp.md)

The MyGo desktop shell (`desktop/main.go <= 150` lines) attaches to a compatible daemon or spawns one, serves an embedded renderer under its application protocol and proxies API requests. A second launch focuses the existing window. A capsule window handles quick capture and search. Native file-drop handling keeps host paths out of renderer JavaScript. [Desktop entry point](../desktop/main.go)

Studio uses Preact/Compat, TanStack Query for server data and Zustand for UI state, with zero heavy frontend charting or editor libraries. Feature routes and heavier previews load on demand. Five low-saturation themes (`light`, `dark`, `sage`, `sand`, `midnight`) share calibrated `--chart-1..5` and `--syn-*` CSS variables on one semantic token ladder gated by WCAG 2.1 contrast tests. The Agent layer (`features/ai/layer`) is mounted on `document.body` above every page, Quick Look and the side bars, and gives way to dialogs only. The page and the Agent each have an error boundary, so one that breaks leaves the other. Tests run on Preact like the product. Tags Visual Gallery, magazine-grade `WeftMarkdown` and pure-SVG Insights charts keep bundle size small while keeping every non-test `.tsx` file at or below 400 lines. [Creator workflow](creator-workflow.md) · [Vite configuration](../studio/vite.config.ts) · [The wall](../studio/src/features/vault/objects/useWall.ts)

Studio state is split by owner rather than by convenience. **TanStack Query** holds every server fact (assets, tasks, topics, projects, audio, identity, sync, licensing). **`state/ui.ts`** holds only cross-route transient UI: drawers, theme, selection, composer and sheet state. **`state/undoStore.ts`** is the single client entry for reversible actions; a server change id is stored as metadata so a server-side undo stays possible once the session stack is empty. Two shared color modules keep identity and meaning apart: `design/swatches.ts` supplies the twelve paper identity colors for topics, folders, tags and sticky notes, and `design/stageColors.ts` maps asset and project stages, while `--ok`, `--signal`, `--star` and `--danger` carry meaning only. The layout and motion rules of the shell are executable contracts (`app/AtelierShell.test.tsx`, `design/motionPolicy.test.ts`) rather than review-only guidance. [Atelier closure](archive/m21-studio-atelier-closure.md)

Studio negotiates response envelopes with `Accept: application/vnd.weft.studio.v2+json` while keeping the `/api/v1/*` paths and legacy JSON shape available to older clients. Successful responses use `{ data, meta }`, and failures use `{ error, meta }`. The metadata carries the API version and a request identifier so the UI can show an actionable retry state without exposing server paths. The shared Studio API client unwraps both formats, which keeps CLI, MCP and embedded desktop consumers on the legacy contract during the transition. [Response types](../pkg/apitypes/envelope.go) · [API client](../studio/src/api/client.ts)

## Security boundaries

| Boundary | Enforcement |
| --- | --- |
| Local browser → API | Accept loopback Hosts and matching or explicitly allowed local Origins. Check cross-site fetch metadata. On token-protected endpoints, mutating operations require a valid session cookie or `X-Weft-Token`, subject to explicit auth/preview and MCP dispatch rules. |
| Local app → media | Short-lived signed media capabilities bind asset, variant and expiry. Byte-range reads support seeking with HTTP 206. HTML and SVG receive `nosniff` and a sandbox CSP with an opaque origin (zero `allow-same-origin`). |
| Local app → prototype preview | `GET /api/v1/prototype-preview/{cap}` validates HMAC capability tokens, strips external CDN `<script>`/`<link>` tags, enforces `Content-Security-Policy: sandbox allow-scripts; default-src 'none'; ...; connect-src 'none'` (opaque origin, zero `allow-same-origin`), and authenticates `postMessage` frames with a per-capability `bridge_nonce` without weakening Studio's `DefaultCSP`. |
| Web clipper → network | Accept public HTTP(S) URLs, reject embedded user information, validate redirects, resolve and check addresses at dial time and connect to a checked IP. The fetch client disables proxies, limits read size to 2 MiB and times out after 8 seconds. An unavailable page can still become a bookmark. |
| Thought → storage | Redact recognized credentials and host paths in thought text and titles before hashing. Uploaded media retain their original bytes. Review rights and sensitivity flags before sharing. |
| Provider & Cloud Deploy → credential file | LLM and cloud deploy tokens (`deploy-vercel`, `deploy-cloudflare`) live outside SQLite in `provider_credentials.json`. Atomic replacement uses mode `0600`. Reads require an owner-only regular file. Provider responses expose status and redacted accounts (`has_api_key`, `connected`, `auth_source`), never plaintext tokens. |
| ACP / Headless CLI → subprocess | External binaries are opt-in (`enabled=0` until registered/enabled). Subprocesses inherit only minimal `PATH`/`HOME`/`LANG` + `env_allowlist`, validate `workdir` against `allowed_dirs`/Vault root, enforce `max_concurrency` and `timeout_sec` with `Setpgid` process-group cleanup, and emit Approve-Before-Apply proposals instead of silently mutating SQLite. |
| Dynamic engine → rules | 30-second `(rule_id, entity_id)` deduplication, `depth <= 2` recursion cap, auditable `actor="engine:<slug>"` entries in `change_log` (undoable via `⌘Z`), and non-mutating `:test` dry-runs. |
| Project → buyer & static host | Public pack export, audit, single-language/bilingual `showcase.html` and offline `deploy/bundle.zip` exclude `user-private` rights and non-normal sensitivity, validate HTTPS checkout URLs, and enforce zero `allow-same-origin` sandbox CSP. |
| External MCP client → network | Validate `http`/`https` scheme, non-empty host, and zero embedded URL credentials before saving or dialing; support both loopback and Tailnet Streamable HTTP endpoints while keeping Bearer tokens outside `mcp_clients.json` in `0600` `provider_credentials.json`. |

## External Media Connectors Boundary

Weft stays strictly focused as the local-first **inspiration asset library, design token/prototype hub, and manuscript SSOT** (`/library` sparks, reference assets, tags, `TASTE.md`/`DESIGN.md`/W3C DTCG, DOM prototypes, `/build` canonical manuscripts and revision history, and `.weftpack` / static sharing). Logged-in social crawling, real-time multi-platform trending boards, isolated multi-account browser pools, 7-platform matrix publishing, inbox CRM, and cross-platform attribution analytics are intentionally kept out of the MIT core and SQLite schema.

Those heavy distribution and scraping workflows delegate cleanly to external Streamable HTTP MCP connectors (such as **Astralis**, pre-wired via the built-in `astralis` MCP client preset over loopback or Tailnet with Bearer Token authentication):

- **Inbound sparks & research** enter Weft via standard MCP tools (`weft_capture`, `weft_project_manage`) without custom sync endpoints or schema changes.
- **Canonical manuscripts & read-only tokens** remain owned in Weft `/build` & Design Systems and are pulled read-only by connectors via `weft_project_manage` / `weft_project_get` / `yeisme.design-token.v1`.
- **Publish receipts** are written back idempotently via `weft_project_manage(action: "patch_doc")` into a dedicated fenced Markdown block (`<!-- astralis:receipts:start -->` ... `<!-- astralis:receipts:end -->`) at the bottom of the manuscript, preserving full Weft revision history and clean `.weftpack` / Markdown exports.

[Request middleware](../internal/httpapi/middleware.go) · [Media server](../internal/httpapi/media.go) · [Clipper](../internal/capture/capture.go) · [Credential storage](../internal/agent/credentials.go) · [Commercial contract](../openspec/specs/commercial-pack-and-showcase/spec.md)
