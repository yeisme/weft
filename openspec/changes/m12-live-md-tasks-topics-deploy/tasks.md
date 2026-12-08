# M12 hybrid live Markdown, Tasks/Topics/Modules and cloud deploy tasks

Check each item only after its owning lane or the integrated release check supplies verified evidence.

## 1. Backend, Migration 007, Tasks/Topics and Cloud Deploy (`m12-backend`)

- [ ] 1.1 Land Migration `007_m12_tasks_topics_deploy.{up,down}.sql` (`topics`, `topic_modules`, `creator_tasks`, `deployments`) passing migrate up/down idempotency tests.
- [ ] 1.2 Add M12 domain/API types (`pkg/apitypes/m12.go`, `internal/domain/m12.go`), SSE events (`creator.task`, `creator.topic`, `deploy.progress`), store CRUD (`internal/vault/store/{tasks_topics,deployments}.go`), 2-way `SyncProjectChecklistTasks` and cross-entity `ListTagEntities`.
- [ ] 1.3 Implement `internal/deploy/` (`auth.go`, `bundle.go`, `deployer.go`, `deploy_test.go`) with dual-channel Vercel & Cloudflare auth (`0600` `agent.Credentials` keys `deploy-vercel`/`deploy-cloudflare`, `os.UserHomeDir()`/`os.UserConfigDir()` CLI detection, `:cli-login` OAuth streaming), single-pack and Creator Hub bilingual ZIP builder (`index.html`, `vercel.json`, `wrangler.toml`, `README.deploy.md`, zero `allow-same-origin`), Vercel API v13 / Cloudflare / offline `bundle` runner and `showcase_url` writeback.
- [ ] 1.4 Register all M12 HTTP routes (`topics`, `modules`, `tasks`, `tasks/{id}:run-agent`, `projects/{id}:sync-tasks`, `tags/{key}/entities`, `deploy/*`), upgrade `starter:seed?locale=zh-CN|en` (2 topics, 6 modules, 6 tasks incl. 1 Agent task, readable `@[Title](weft://asset/<id>)` blueprints), and add `weft task list` + `weft deploy bundle` CLI subcommands.
- [ ] 1.5 Upgrade `internal/translate/preserve.go` and `internal/vault/pack/pack.go` to protect and rewrite readable `@[Title](weft://asset|task|topic|module/<id>)` alongside legacy bare `weft://...` URIs.
- [ ] 1.6 Verify `CGO_ENABLED=0 go vet ./...`, `CGO_ENABLED=0 go test -count=1 ./...` and `CGO_ENABLED=0 go build ./cmd/weft` with zero `-race`, zero `net/http` in `internal/mcpserver` and exact 10 MCP tools.

## 2. Live Preview Markdown, `@`/`/` popovers and Build 2-row chrome (`m12-md-build`)

- [ ] 2.1 Upgrade `markdownTokens.ts`, `WeftMarkdownInline.tsx`, `WeftMarkdownBlocks.tsx`, `AssetRefChip.tsx` and add `EntityRefChip.tsx` for readable `@[Title](weft://asset|task|topic|module/<id>)`, legacy bare `weft://asset/<id>` and clickable inline `#tag` chips with hover Quick Look.
- [ ] 2.2 Implement `mentionSources.ts` and portaled cursor-anchored `MarkdownMentionPopover.tsx` supporting `@` (All / Assets / Tasks / Topics / Modules / Tags) and line-start `/` block commands with keyboard navigation and viewport clamping.
- [ ] 2.3 Implement block-level `LiveMarkdownEditor.tsx` (default `Live` plus `Split` / `Source` / `Preview`) and wire `@` mention autocomplete into `AssetInspector.tsx` notes.
- [ ] 2.4 Compress Build top chrome from 5 rows to 2 compact rows (`ProjectEditorHeader.tsx`, collapsible `ProjectAssetStrip` glass popover, `+130px` writing canvas) and emit readable `@[Title](weft://asset/<id>)` on asset insert.
- [ ] 2.5 Pass `mdBuildCopy.test.ts` (100% ZH/EN parity), `WeftMarkdown.test.tsx`, `BuildWorkspace.test.tsx`, `npm run lint`, `npm run typecheck`, `npm run build` and every non-test `.tsx <= 400` lines.

## 3. Task Center, Topics/Modules Studio, Cross-Entity Tags and Cloud Deploy UI (`m12-tasks-topics-deploy`)

- [ ] 3.1 Add `studio/src/api/endpoints/{tasks,topics,deploy}.ts`, wire `creator.task`, `creator.topic` and `deploy.progress` in `api/sse.ts`, and register `/tasks` and `/topics` in `AppRoutes.tsx`, `LeftRail.tsx`, `LeftRailCollapsed.tsx` and `CommandPalette.tsx`.
- [ ] 3.2 Build `/tasks` (`TasksPage.tsx`, `TaskKanbanBoard.tsx`, `TaskCard.tsx`, `TaskDetailModal.tsx`) with Kanban / List / Today Focus views, 4-column drag-and-drop, priority/topic/assignee filters and one-click Agent execution.
- [ ] 3.3 Build `/topics` (`TopicsPage.tsx`, `TopicBentoCard.tsx`, `TopicModuleWorkspace.tsx`, `TopicModals.tsx`) with Bento topic cards, structured module grids (`design`/`code`/`content`/`release`/`research`), attached asset thumbnails and inline checkable module tasks.
- [ ] 3.4 Upgrade `TagPreviewDrawer.tsx` with `Assets` / `Tasks` / `Topics & Modules` segments backed by `GET /api/v1/tags/{key}/entities`.
- [ ] 3.5 Add `/monetize` **Cloud Deploy** tab (`CloudDeployPanel.tsx`, `DeployProviderCard.tsx`, `DeployQuickModal.tsx` + `PackProductCard.tsx` One-Click Deploy button) supporting Vercel & Cloudflare browser OAuth, Token connect, offline ZIP export, SSE progress bar and deployment history.
- [ ] 3.6 Pass `TasksWorkspace.test.tsx`, `TopicsWorkspace.test.tsx`, `CloudDeploy.test.tsx`, `i18n.test.ts` (100% ZH/EN parity), `npm run lint`, `npm run typecheck`, `npm run build` and every non-test `.tsx <= 400` lines.

## 4. OpenSpec specs, user/developer docs and release verification (`m12-docs`)

- [x] 4.1 Publish M12 OpenSpec change package (`openspec/changes/m12-live-md-tasks-topics-deploy/`) and add/update living specs (`tasks-and-topics`, `cloud-deploy`, `studio-craft-and-themes`, `sooty-query-and-tags`, `commercial-pack-and-showcase`, `vault-and-bitset-index`, `bilingual-and-translation`).
- [x] 4.2 Author `docs/tasks-and-topics.md` and `docs/deploy-vercel-cloudflare.md`; update `docs/architecture.md`, `docs/creator-workflow.md`, `docs/monetization-and-weftpack.md`, `README.md` and `CHANGELOG.md` (`v1.2.0`).
- [x] 4.3 Upgrade `scripts/release-verify.sh` with live seeded daemon checks for topics/modules, tasks CRUD + `:sync-tasks`, cross-entity `/tags/{key}/entities`, redacted `/deploy/providers`, `/deploy/bundle.zip` integrity, `/deploy/run` + `/deploy/history`, and readable `@[Title](weft://asset/<id>)` survival across translation and `.weftpack` buyer ID rewrite.

## 5. Integrated merge and visual QA (`m12-integrator` & `m12-verifier`)

- [ ] 5.1 Merge all M12 lanes cleanly, stage `studio/dist` into `internal/webui/dist` and pass `bash scripts/release-verify.sh` end-to-end with zero failures.
- [ ] 5.2 Verify wire parity between Go DTOs/routes and Studio TypeScript clients across Tasks, Topics/Modules, Cross-Entity Tags and Cloud Deploy.
- [ ] 5.3 Run `1440×900` Chromium visual and functional QA across all 8 pages × 4 themes (`light`, `dark`, `sage`, `sand`) in `zh-CN` and `en` with zero console/page errors, zero clipped popovers and zero untranslated enum leaks.
