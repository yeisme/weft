# Changelog

## v1.2.0 · M12 hybrid live Markdown, tasks/topics/modules and Vercel/Cloudflare cloud deploy

Tracked in the [M12 proposal](openspec/changes/m12-live-md-tasks-topics-deploy/proposal.md) and [acceptance checklist](openspec/changes/m12-live-md-tasks-topics-deploy/tasks.md).

- **Hybrid Live Preview Markdown and readable `@` / `/` mentions.** Added block-level `LiveMarkdownEditor` in Build (default `Live` plus `Split`, `Source` and `Preview`), readable `@[Title](weft://asset|task|topic|module/<id>)` syntax (100% backward-compatible with legacy bare `weft://asset/<id>` URIs), clickable inline `#tag` chips, hover Quick Look on asset chips, viewport-clamped cursor-anchored `@` mention and line-start `/` block popovers (also wired into `AssetInspector` notes), and a 2-row Build top chrome releasing `+130px` of writing height. Extended `[[WEFT_KEEP_N]]` lossless translation and `.weftpack` buyer ID rewriting to preserve and remap readable `@[Title](weft://asset/<id>)` references.
- **First-class Tasks (`/tasks`), Topics & Modules (`/topics`) and cross-entity Tags.** Added Migration `007_m12_tasks_topics_deploy` (`topics`, `topic_modules`, `creator_tasks`, `deployments`), SSE events (`creator.task`, `creator.topic`, `deploy.progress`), Task Center (`/tasks`: Kanban / List / Today Focus, 4-column drag-and-drop, P0–P3 priorities, 2-way Build `- [ ]` checklist sync via `POST /api/v1/projects/{id}:sync-tasks`, and one-click ACP/BYOK Agent dispatch via `POST /api/v1/tasks/{id}:run-agent`), Bento Topics & Modules Studio (`/topics` with `design`/`code`/`content`/`release`/`research` modules, attached asset thumbnails and inline checkable tasks), cross-entity `GET /api/v1/tags/{key}/entities` powering the segmented `TagPreviewDrawer`, `weft task list` CLI and localized starter seeding (2 topics, 6 modules, 6 tasks).
- **Vercel and Cloudflare dual-channel fast auth and one-click deploy.** Added `internal/deploy/` and a `/monetize` **Cloud Deploy** tab (plus per-pack **One-Click Deploy**): local `vercel`/`wrangler` CLI detection + guided browser OAuth (`:cli-login`), token verification + automatic Team/Account discovery stored exclusively in owner-only `0600` `provider_credentials.json` (`deploy-vercel`, `deploy-cloudflare`) with zero plaintext API leakage, zero-account offline deployment ZIP (`GET /api/v1/deploy/bundle.zip` and `weft deploy bundle` containing `index.html`, `vercel.json`, `wrangler.toml`, `README.deploy.md` with zero `allow-same-origin`), direct Vercel API v13 / Cloudflare Pages / offline `bundle` runs with SSE `deploy.progress`, deployment history (`GET /api/v1/deploy/history`), and automatic `creator_projects.showcase_url` writeback.
- **Documentation and verification.** Published M12 OpenSpec change records and `tasks-and-topics` / `cloud-deploy` living specs, added [Tasks and topics](docs/tasks-and-topics.md) and [Deploy to Vercel and Cloudflare](docs/deploy-vercel-cloudflare.md), updated architecture, workflow and monetization guides, and extended `scripts/release-verify.sh` with end-to-end M12 daemon, bundle ZIP, history and readable-reference verification.

## M11 · macOS floating glass shell and usability pass

Shipped on `main` (`c5758e9`).

- Unified macOS floating-glass shell (`PageFrame`, `SegmentedPill`, `.weft-glass-float`, `.weft-card-interactive`) across all 6 pages and 4 themes (`light`, `dark`, `sage`, `sand`), with a 60px collapsible left icon rail, floating right hover-peek drawer and dynamic bottom Agent command island.
- Upgraded Library with 5 living asset cards, hover actions and Finder zoom slider; Tags with inline `TagPreviewDrawer` and drag-to-merge; Build with `MarkdownFormatBar` and visual asset picker; Monetize with `PackAuditRing` and price presets; Insights with 7d/30d/cumulative trend toggle; and AI Hub with inline Agent dry-run and 5 MCP client setup cards.

## v1.1.0 · M10 flagship craft, ACP/headless agents, dynamic engine and native bilingual

Tracked in the [M10 proposal](openspec/changes/m10-flagship-craft-acp-bilingual/proposal.md) and [acceptance checklist](openspec/changes/m10-flagship-craft-acp-bilingual/tasks.md).

- **Right hover-peek drawer and floating Agent bar.** Added `pinned` / `collapsed` right sidebar modes with a 6px edge sensor, 20×64px handle, `120ms`/`260ms` hover-peek transitions and focus/dropdown/streaming lock, paired with a centered bottom Floating Agent Command Bar (`⌘J` / `⌘/`) supporting live context pills, `@` asset search, `/` skill selection and active Agent switching.
- **Unified ACP and headless CLI agent runtime.** Added Migration `006_m10_acp_engine_i18n` (`acp_agents`, `agent_sessions`, `agent_messages`), JSON-RPC 2.0 over stdio ACP transport, headless CLI runner (`claude`, `codex`, `agy` and generic line streams), opt-in local CLI discovery, `read_only`/`workspace_write`/`confirm_all` sandboxing, per-agent concurrency semaphores, minimal environment allowlists, process-group timeout kills, `agent.chunk`/`agent.status` SSE streaming, Studio Agent Manager and `weft agent list|health|run` CLI commands.
- **Event-driven dynamic automation engine.** Added `automation_rules` and `automation_runs` subscribing to `events.Hub` (`vault.asset`, `creator.tags`, `creator.project`), matching via RAM SOOTY queries with 30-second deduplication and `depth <= 2` recursion caps, 3 disabled-by-default templates, non-mutating `:test` dry-runs, `engine.run` SSE events and JSON/YAML hot-reload from `${WEFT_DATA}/engine/{rules,skills}/`.
- **Native bilingual versioning and lossless AI translation.** Added `content_translations` (with SHA-256 `source_hash` staleness detection) and `glossary_terms`, `[[WEFT_KEEP_N]]` token-preserving translation protecting fenced code, inline code, `weft://asset/<id>` URIs, URLs, YAML frontmatter keys and locked glossary terms, honest BYOK / ACP / `offline_glossary` execution, `BilingualBar` side-by-side editing, bilingual `showcase.html?locale=zh-CN|en|bilingual` with zero-network `中 / EN` switching, and `.weftpack` translation portability.
- **100% Chinese localization and desktop-tool copy.** Added localized starter seeding (`POST /api/v1/vault/starter:seed?locale=zh-CN|en` auto-populating counterpart `content_translations`), localized `POST /api/v1/skills/{slug}:run` and `GET /api/v1/insights?locale=zh-CN|en`, localized Smart Folders, built-in skills and monetization tiers, and removed English leaks and marketing buzzwords across `zh-CN` UI.
- **Tags Visual Gallery, magazine Markdown, 4 themes and pure-SVG Insights.** Added single-query `preview_assets` and `palette` on `GET /api/v1/tags` for a 1–4 tile collage Gallery/Table view; upgraded `WeftMarkdown` with YAML frontmatter pills, interactive source-writing checklists, `<details>`, `:::note|tip|warn`, visual `weft://asset/<id>` preview cards, word/reading-time outline bar and collapsible numbered code blocks; added `sage` and `sand` paper themes alongside `light` and `dark`, custom 1.5px icons and pure-SVG Interactive Ring, 30-Day Stacked Velocity and Tag Co-occurrence Matrix charts.
- **Documentation and verification.** Published M10 OpenSpec living specs and change records, guides for ACP/dynamic engine, bilingual translation and Studio workflow, and upgraded `scripts/release-verify.sh` with structural invariants and end-to-end M10 verification.

## v1.0.0 · M9 commercial release

Shipped on `main` (`111c560`); release acceptance is recorded in the [M9 checklist](openspec/changes/m9-commercial-v1-release/tasks.md).

- **Pack delivery.** Preserved project link roles and fractional positions on import, rewrote blueprint references to destination asset IDs and derived previews from newly imported media.
- **Storefront.** Audited eligible and excluded items before export. Downloaded a standalone page with an eligible cover, bounded thumbnails, a palette and an HTTPS checkout link. Recorded sales and revenue in the project.
- **Studio.** Searched assets, tags, Smart Folders and projects from the palette, saved queries, filed assets by dragging, and set project covers from Build.
- **Distribution.** Packaged the CLI and Studio together. Built the MyGo app, macOS disk image and portable tarball from clean sources. Verified signing order and the pack round trip.
- **Documentation.** Introduced five living capability specs and five guides covering architecture, queries, CLI/MCP, buyer delivery and desktop release.

## M8 · SOOTY redesign and creator workbench

Shipped at `4ec6e6b`. The 10k benchmark measured gains above 100× on warm facets, insights and visual filtering. Core LOC fell 59.48% and raw Studio JS fell 94.45%. [Measured comparisons](README.md#measured-performance-baseline)

- Replaced repeated database aggregation with a hydrated bitset and n-gram index, generation-cached snapshots and live Smart Folder counts.
- Added three-source capture, Unicode tags, project stages, five Creator Skills, proposal review, batch undo and a ten-tool MCP surface.
- Shipped the starter workspace, virtualized Library, asset inspector and lightbox, Build blueprints and an initial HTML showcase.

## M7 · Multimodal baseline

`4bdff53` expanded the vault across image, audio, video, document and interactive media. Studio added a universal lightbox and WeftMarkdown. The daemon, CLI, MCP and insights surfaces formed the baseline for the M8 measurements.

## M6 · Project and exchange foundations

Projects could link assets, export work and exchange versioned packs. Overview analytics and the desktop workspace established the project-to-delivery workflow.
