# M10 flagship craft, ACP/headless agents, dynamic engine and native bilingual workbench

## Why

Weft `v1.0.0` (M9) closed the end-to-end creator pipeline from capture and sub-millisecond SOOTY filtering to portable `.weftpack` export, buyer-side import fidelity and standalone storefronts. Daily use and cross-language publishing exposed six concrete gaps that block flagship desktop ergonomics:

1. **Right rail and prompt entry ergonomics.** A fixed right dock permanently claims horizontal canvas space, and launching a skill or agent prompt requires opening a dedicated panel instead of invoking a lightweight floating bar over the current selection.
2. **Single-engine AI execution.** Creators running local CLI coding and research agents (`claude`, `codex`, `agy`, or custom ACP JSON-RPC stdio binaries) cannot register, health-check, sandbox, stream or dispatch them from the same workbench as built-in BYOK models.
3. **Static workflow triggers and visual presets.** Repetitive hygiene (tagging web clips, translating high-rated assets, preparing release checklists on realized projects) requires manual triggers, and Studio offers only two themes (`light` and `dark`).
4. **Monolingual content and starter experience.** Assets and projects store one text layer; translating Markdown risks corrupting code fences or `weft://asset/<id>` URIs; storefronts render in one language; and Chinese (`zh-CN`) sessions still see English strings in Smart Folders, built-in skills, starter content, insights recommendations and monetization copy.
5. **Text-heavy tag management and basic Markdown/insights presentation.** Tag rows omit visual previews of matching assets; Markdown lacks frontmatter badges, interactive checklists, collapsible callouts and visual asset preview cards; and Insights lacks interactive breakdown, velocity crosshair and tag co-occurrence exploration.

## What Changes

| Gap at v1.0.0 (M9) | M10 (v1.1.0) outcome |
| --- | --- |
| Right dock is always open or fully hidden; prompting leaves the main canvas. | Add `pinned` / `collapsed` right sidebar with a 6px edge hover zone and 20×64px handle (`120ms` open / `260ms` close, focus/stream lock) plus a bottom floating Agent command bar (`⌘J` / `⌘/`) with `@` asset and `/` skill pickers. |
| Only built-in BYOK skills exist; local CLI agents cannot be managed or streamed. | Add Migration `006` (`acp_agents`, `agent_sessions`, `agent_messages`), an ACP JSON-RPC 2.0 over stdio client, a headless CLI runner (`claude`/`codex`/`agy`), sandboxing (`read_only`/`workspace_write`/`confirm_all`), concurrency/env controls, SSE streaming (`agent.chunk`, `agent.status`), `weft agent list|health|run` CLI and a Studio Agent Manager. |
| Automation requires manual runs; rules cannot live in user-editable files. | Add `automation_rules` and `automation_runs` backed by an `events.Hub` subscriber using RAM `index.Engine` queries, 30s `(rule_id, entity_id)` dedupe, recursion depth `<= 2`, dry-run testing (`:test`) and hot-reload from `${WEFT_DATA}/engine/{rules,skills}/*.{json,yaml}`. |
| Assets, projects and storefronts are single-language; AI translation can break syntax. | Add `content_translations` (with SHA-256 `source_hash` staleness) and `glossary_terms`; protect fenced/inline code, `weft://asset/<id>`, URLs, YAML frontmatter keys and locked glossary terms with `[[WEFT_KEEP_N]]`; add `BilingualBar` side-by-side editing, bilingual `showcase.html?locale=zh-CN|en|bilingual`, and `.weftpack` translation portability. |
| Chinese UI exposes English strings in starter data, Smart Folders, skills, insights and monetization. | Support `POST /api/v1/vault/starter:seed?locale=zh-CN|en` (auto-seeding counterpart `content_translations`), localized `POST /api/v1/skills/{slug}:run` and `GET /api/v1/insights?locale=zh-CN|en`, localized Smart Folder/skill display, and concise desktop-tool Chinese copy with 100% ZH/EN key parity. |
| Tags list is text-only; Markdown is flat; Insights charts are static; Studio has 2 themes. | Return `preview_assets` and `palette` from `GET /api/v1/tags` for a 2×2 visual collage Gallery/Table view; upgrade `WeftMarkdown` (frontmatter badges, interactive checklists, `<details>`/`:::note|tip|warn`, visual `weft://asset/` cards, outline & reading time); add 1.5px custom icons, pure-SVG interactive ring/velocity/co-occurrence charts and 4 themes (`light`/`dark`/`sage`/`sand`). |

## Capabilities

### New Capabilities

- `acp-and-dynamic-engine` — Unified BYOK + ACP stdio + Headless CLI agent runtime, session streaming, sandboxing, CLI `weft agent` commands and event-driven automation engine with local file hot-reload.
- `bilingual-and-translation` — Per-entity multi-locale `content_translations`, `glossary_terms`, SHA-256 staleness tracking, `[[WEFT_KEEP_N]]` token-preserving translation and bilingual split workflows.
- `studio-craft-and-themes` — Four paper/obsidian Studio themes (`light`/`dark`/`sage`/`sand`), edge hover-peek right drawer, floating agent bar, magazine-grade `WeftMarkdown`, custom 1.5px icons, pure-SVG interactive insights charts and 100% ZH/EN localization.

### Modified Capabilities

- `vault-and-bitset-index` — SQLite Migration `006_m10_acp_engine_i18n` tables and M10 EventHub SSE event types (`agent.chunk`, `agent.status`, `engine.run`, `translation.updated`).
- `three-source-capture` — Localized starter workspace seeding (`?locale=zh-CN|en`) with automatic counterpart translations and capture-event handoff to automation rules.
- `sooty-query-and-tags` — Single-query tag `preview_assets` and `palette`, Tags visual gallery/table views, localized Smart Folder titles and `GET /api/v1/insights?locale=zh-CN|en` with `tag_cooccurrence`.
- `ai-skills-and-mcp` — Localized skill run output (`locale`), unchanged ten-tool MCP surface (`internal/mcpserver` remains free of `net/http`) and Approve-Before-Apply parity across skills and agents.
- `commercial-pack-and-showcase` — Bilingual `showcase.html?locale=zh-CN|en|bilingual` with standalone `中 / EN` switching, `.weftpack` `translations` array with remapped asset IDs, and `v1.1.0` verification gates.

## Impact

M10 adds additive SQLite schema (`006_m10_acp_engine_i18n.{up,down}.sql`), new Go packages (`internal/acp`, `internal/engine`, `internal/translate`), new HTTP/SSE endpoints, the `weft agent` CLI command group and Studio UI modules while preserving every repository hard invariant: pure Go `CGO_ENABLED=0`, zero `go test -race`, zero `net/http` in `internal/mcpserver`, `desktop/main.go <= 150` lines, every non-test `.tsx <= 400` lines, zero native `<select>`, zero `allow-same-origin` and zero host path or secret leaks. See the [design](design.md) and [acceptance tasks](tasks.md).
