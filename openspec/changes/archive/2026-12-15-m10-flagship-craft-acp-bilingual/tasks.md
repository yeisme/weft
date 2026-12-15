# M10 flagship craft, ACP/headless agents, dynamic engine and bilingual tasks

Check each item only after its owning lane or the integrated release check supplies verified evidence.

## 1. Backend, migration and CLI (`m10-backend`)

- [ ] 1.1 Land Migration `006_m10_acp_engine_i18n.{up,down}.sql` (`acp_agents`, `agent_sessions`, `agent_messages`, `automation_rules`, `automation_runs`, `content_translations`, `glossary_terms`) with idempotent `weft-byok` and 3 disabled automation rule templates, passing migrate up/down tests.
- [ ] 1.2 Implement `internal/acp/` (JSON-RPC 2.0 over stdio, headless `claude`/`codex`/`agy` runner, per-agent concurrency semaphore, minimal env allowlist, `allowed_dirs` guard, process-group timeout kill, `DiscoverLocalCLIs`, SSE `agent.chunk`/`agent.status`) and HTTP routes + `cmd/weft/agent.go` (`weft agent list|health|run`).
- [ ] 1.3 Implement `internal/engine/` (`events.Hub` subscriber, RAM `index.Engine` evaluation, 30s dedupe, `depth <= 2` recursion guard, `${WEFT_DATA}/engine/{rules,skills}/*.{json,yaml}` hot-reload, `:test` dry-run, `engine.run` SSE) and HTTP routes.
- [ ] 1.4 Implement `internal/translate/` (`[[WEFT_KEEP_N]]` protection for code fences, inline code, `weft://asset/<id>`, URLs, YAML frontmatter keys and locked glossary terms; BYOK/ACP/`offline_glossary` backends; SHA-256 `source_hash` staleness) and HTTP routes.
- [ ] 1.5 Upgrade existing endpoints and packer: `GET /api/v1/tags` (`preview_assets`, `palette` single query), `GET /api/v1/insights?locale=...` (localized `next_actions`, `tag_cooccurrence`), `POST /api/v1/vault/starter:seed?locale=zh-CN|en` (counterpart translations), `POST /api/v1/skills/{slug}:run` (`locale`), `GET /api/v1/projects/{id}/showcase.html?locale=zh-CN|en|bilingual`, and `.weftpack` `translations` round-trip.
- [ ] 1.6 Verify `CGO_ENABLED=0 go vet ./...`, `CGO_ENABLED=0 go test -count=1 ./...` and `CGO_ENABLED=0 go build ./cmd/weft` with zero `-race`, zero `net/http` in `internal/mcpserver` and exact 10 MCP tools.

## 2. Studio shell, ACP/engine consoles and localization (`m10-ui-agent`)

- [ ] 2.1 Implement 4 curated low-saturation themes (`light`, `dark`, `sage`, `sand`) with `--chart-1..5` and `--syn-*` tokens, 4-swatch theme popover in `TopQueryBar.tsx` and 1.5px semantic icons in `WeftIcons.tsx`.
- [ ] 2.2 Implement `RightDrawerHost.tsx` (`pinned`/`collapsed`/`hover-peek` with `120ms`/`260ms` timing and focus/dropdown/stream lock) and `FloatingAgentBar.tsx` (`⌘J` / `⌘/`, context pill, `@` assets, `/` skills, Agent switcher).
- [ ] 2.3 Upgrade `AiDockPanel.tsx` + `AgentThreadView.tsx` (Thread / Skills / Headless Jobs with SSE streaming + Approve-Before-Apply diff cards) and `AiHubPage.tsx` 5-tab console (`AgentManagerPanel.tsx`, `AutomationRulesPanel.tsx`).
- [ ] 2.4 Eliminate English leaks in `zh-CN` Smart Folders, built-in skills, starter seed call and UI copy; refine Chinese copy to grounded desktop-tool tone; pass `i18n.test.ts` 100% key parity and Vitest component tests.

## 3. Studio craft, bilingual workspace and pure-SVG charts (`m10-ui-craft`)

- [ ] 3.1 Implement Tags Visual Gallery (`TagGalleryCard.tsx` adaptive 1–4 tile collage + 3px palette strip) and `Gallery / Table` toggle + sorting in `TagsPage.tsx`.
- [ ] 3.2 Upgrade `WeftMarkdown` with YAML frontmatter badges, interactive `- [ ]`/`- [x]` checklists writing back to source, `<details>`, `:::note|tip|warn`, standalone visual `weft://asset/<id>` cards, editorial meta strip (word count, reading time, heading outline) and collapsible numbered code blocks.
- [ ] 3.3 Implement `BilingualBar.tsx`, `GlossaryModal.tsx`, per-locale editing/translation in `AssetInspector.tsx` and `AssetLightbox.tsx`, side-by-side split editing in `ProjectEditor.tsx`, and bilingual `showcase.html?locale=zh-CN|en|bilingual` preview/download in `StorefrontPreviewModal.tsx` and `PackProductCard.tsx`.
- [ ] 3.4 Implement pure-SVG `InteractiveRingChart`, `StackedVelocityChart` (30-day hover crosshair) and `TagCooccurrenceMatrix` (click-to-filter `tag:a tag:b`) in `InsightsPage.tsx` with localized `next_actions`.
- [ ] 3.5 Verify `npm run typecheck`, `npm test`, `npm run build` and every non-test `.tsx <= 400` lines with zero native `<select>` and zero `allow-same-origin`.

## 4. Specs, documentation and release verification script (`m10-docs`)

- [x] 4.1 Publish M10 OpenSpec change package (`proposal.md`, `design.md`, `tasks.md`, spec deltas) and update/add living capability specs under `openspec/specs/*/spec.md`.
- [x] 4.2 Author `docs/acp-and-engine.md`, `docs/bilingual-and-translation.md` and `docs/creator-workflow.md`; update `docs/architecture.md`, `docs/cli-and-mcp.md`, `docs/sooty-query-syntax.md`, `docs/monetization-and-weftpack.md`, `docs/desktop-release.md`, `README.md` and `CHANGELOG.md` (`v1.1.0`).
- [x] 4.3 Upgrade `scripts/release-verify.sh` with M10 verification gates (localized starter seed + EN translations, token-preserving translate run, bilingual showcase HTML, ACP agents API + CLI, automation rules list + dry-run, tags preview + insights co-occurrence, structural guards) and verify `bash -n scripts/release-verify.sh` plus zero host-path or retired-term leaks.

## 5. Integrated merge and visual QA

- [ ] 5.1 Merge all M10 lanes, stage `studio/dist` into `internal/webui/dist` and run `bash scripts/release-verify.sh` end-to-end with zero failures.
- [ ] 5.2 Verify wire parity between Go DTOs/routes and Studio TypeScript clients across ACP, Engine, Translation, Tags, Insights and bilingual Showcase endpoints.
- [ ] 5.3 Capture and inspect `1440×900` Chromium screenshots across all 4 themes (`light`, `dark`, `sage`, `sand`) in `zh-CN` and `en` (hover-peek drawer, floating agent bar, Tags gallery/table, Build bilingual Markdown, Agent/Rules hub, Insights SVG charts) with zero console/page errors and zero untranslated leaks before tagging `v1.1.0`.
