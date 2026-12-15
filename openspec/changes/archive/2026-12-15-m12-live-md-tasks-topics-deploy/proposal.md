# M12 hybrid live Markdown, Tasks/Topics/Modules and Vercel/Cloudflare cloud deploy

## Why

Following the M10 ACP/bilingual foundation (`v1.1.0`) and the M11 macOS floating-glass workbench pass, four concrete friction points remain in daily authoring, project planning and public publishing:

1. **Raw ULID noise and heavy Build chrome.** Inserting a linked asset into a project blueprint writes a bare `weft://asset/ast_01...` URI that hurts readability while editing, Markdown editing requires switching away from rendered output, and five stacked strips above the Build editor consume vertical canvas space.
2. **No first-class tasks or topic/module planning.** Creators track checklists inside Markdown notes or external tools without persistent task records, status columns, priorities, due dates, agent dispatch or structured topic/module workspaces grouping related assets, blueprints and tasks.
3. **Tags stop at assets.** Clicking a `#tag` in Studio surfaces only vault assets, leaving tagged tasks, topics and modules disconnected.
4. **Manual static deployment friction.** Exporting `showcase.html` still requires manually assembling hosting config (`vercel.json` / `wrangler.toml`), managing tokens outside the workbench, deploying single packs separately from a multi-pack creator portfolio, and copying live HTTPS URLs back into `showcase_url`.

## What Changes

| Gap before M12 | M12 (`v1.2.0`) outcome |
| --- | --- |
| Build editor splits raw Markdown and preview across 5 header strips and inserts bare `weft://asset/<id>` URIs. | Add Obsidian-style `LiveMarkdownEditor` (default `Live` plus `Split` / `Source` / `Preview`), readable `@[Title](weft://asset\|task\|topic\|module/<id>)` syntax (100% backward-compatible with bare `weft://asset/<id>`), cursor-anchored `@` mention and `/` slash popovers (also wired into `AssetInspector` notes), and a 2-row Build header reclaiming `+130px` of vertical writing space. |
| Tasks and structured topic workspaces do not exist as durable entities. | Add SQLite Migration `007_m12_tasks_topics_deploy` (`topics`, `topic_modules`, `creator_tasks`, `deployments`), `/tasks` (Kanban / List / Today Focus, 4-column drag-and-drop, P0–P3 priorities, 2-way Build `- [ ]` checklist sync, one-click ACP/BYOK Agent dispatch) and `/topics` (Bento topic cards opening a structured module grid by `design`/`code`/`content`/`release`/`research`). |
| Tag inspection shows only vault assets. | Add `GET /api/v1/tags/{key}/entities` and upgrade `TagPreviewDrawer` with `Assets` / `Tasks` / `Topics & Modules` segments. |
| Deploying storefronts requires manual CLI setup and file wiring. | Add `internal/deploy/` and a `/monetize` **Cloud Deploy** tab (plus per-pack **One-Click Deploy**): dual-channel Vercel & Cloudflare fast auth (local CLI detection + browser OAuth `:cli-login` and `0600` Token vault auto-fetching Teams/Accounts), Vercel Deployments API v13 + Cloudflare Pages / Wrangler + offline `.zip` bundle (`index.html`, `vercel.json`, `wrangler.toml`, `README.deploy.md`) for single-pack or full bilingual Creator Hub deployment, SSE `deploy.progress` streaming, deployment history and automatic `showcase_url` writeback. |

## Capabilities

### New Capabilities

- `tasks-and-topics` — Persistent `topics`, `topic_modules` and `creator_tasks` entities, Kanban/List/Today Focus Task Center (`/tasks`), 2-way Markdown checklist sync, one-click Agent task dispatch, Bento Topics & Modules workspace (`/topics`), CLI `weft task list` and localized starter seeding.
- `cloud-deploy` — Dual-channel Vercel & Cloudflare authentication (CLI OAuth + owner-only `0600` credential vault), zero-account offline static deploy ZIP generation (`index.html`, `vercel.json`, `wrangler.toml`), single-pack and multi-pack Creator Hub deployments, SSE progress streaming, deployment history and `showcase_url` writeback.

### Modified Capabilities

- `vault-and-bitset-index` — Additive SQLite Migration `007_m12_tasks_topics_deploy.{up,down}.sql` (`topics`, `topic_modules`, `creator_tasks`, `deployments`) and three new EventHub SSE events (`creator.task`, `creator.topic`, `deploy.progress`).
- `studio-craft-and-themes` — `LiveMarkdownEditor`, readable `@[Title](weft://asset|task|topic|module/<id>)` and `#tag` inline chips, cursor-anchored `@` / `/` popovers in Build and `AssetInspector`, 2-row Build top bar (`+130px` canvas), and `/tasks` + `/topics` rail navigation across all four themes.
- `sooty-query-and-tags` — Cross-entity tag aggregation via `GET /api/v1/tags/{key}/entities` (`assets`, `tasks`, `topics`, `modules`) and segmented `TagPreviewDrawer`.
- `bilingual-and-translation` — Lossless `[[WEFT_KEEP_N]]` protection extended to readable `@[Title](weft://asset|task|topic|module/<id>)` and bare `weft://(asset|task|topic|module)/<id>` references alongside localized starter seeding.
- `commercial-pack-and-showcase` — `.weftpack` buyer ID rewriting inside both readable `@[Title](weft://asset/<id>)` and bare `weft://asset/<id>` references, `/monetize` Cloud Deploy integration, and `v1.2.0` end-to-end verification in `scripts/release-verify.sh`.

## Impact

M12 adds additive Migration `007`, a pure-Go `internal/deploy/` engine, new HTTP/SSE endpoints, CLI helpers (`weft task list`, `weft deploy bundle`) and Studio modules while preserving every repository invariant: pure Go `CGO_ENABLED=0`, zero `go test -race`, zero `net/http` in `internal/mcpserver`, exact 10-tool MCP catalog, `desktop/main.go <= 150` lines, every non-test `.tsx <= 400` lines, zero native `<select>`, zero `allow-same-origin` and zero host-path or plaintext-secret leaks. See the [design](design.md) and [acceptance tasks](tasks.md).
