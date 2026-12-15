# M14 studio flow, multi-board spatial canvas, dynamic engine closure and CLI parity tasks

Check each item only after its owning lane or the integrated release check supplies verified evidence.

## 1. Backend & CLI: Canvas Power APIs, Similarity, Studio Pulse, Engine Closure & M14 CLI (`m14-backend-cli`)

- [ ] 1.1 Implement Spatial Canvas M14 endpoints in `internal/httpapi/canvas.go`: `POST /api/v1/canvas/boards/{boardId}:auto-layout`, `:export-markdown`, `:export-project` (201, linking board asset `ref_id`s into `project_assets`) and idempotent `:hydrate-topic` (200), reusing Migration `008`.
- [ ] 1.2 Implement `GET /api/v1/vault/assets/{id}/similar?limit=8` in `internal/httpapi/vault_similar.go` using `phash` Hamming (`0.60`), tag Jaccard (`0.30`) and palette/`media_kind` (`0.10`) scoring.
- [ ] 1.3 Enrich `GET /api/v1/insights` additively with `studio_pulse` (`tasks_*`, `canvas_*`, `research_*`, `remote_acp_*`, `automation_runs_7d`) in `internal/httpapi/insights.go` and `pkg/apitypes`.
- [ ] 1.4 Expand `internal/engine/` to process `research.digest`, `creator.task` and `canvas.updated` (preserving 30s dedup and `MaxRecursionDepth <= 2`), add dry-runnable `add_canvas_node` (`ref_id`-deduped) and `create_task` actions, and seed 2 new disabled-by-default templates (`research-digest-to-canvas`, `high-priority-task-agent`).
- [ ] 1.5 Implement `weft search`, `weft research <list|add|run|digests>`, `weft canvas <boards|show|export-md>`, `weft remote <engines|nodes|enroll|revoke|risk|scrub>` (leader + `--no-daemon` + `--json`) and upgraded `weft doctor --json` (`schema_version`, `canvas_boards`, `canvas_nodes`, `research_watches`, `remote_acp_engines`, `agy_local_only_locked: true`, `remote_acp_nodes`) in `cmd/weft/`.
- [ ] 1.6 Pass `CGO_ENABLED=0 go vet ./...`, `CGO_ENABLED=0 go test -count=1 ./...` and `(cd desktop && CGO_ENABLED=0 go test -count=1 ./...)` with `internal/mcpserver` untouched (exact 10 MCP tools, 0 `net/http`).

## 2. Multi-Board Spatial Canvas, Topic Auto-Hydration & Canvas->Build Flow (`m14-canvas-build-topics`)

- [ ] 2.1 Add `autoLayoutCanvasBoard`, `exportCanvasMarkdown`, `exportCanvasToProject` and `hydrateTopicCanvasBoard` in `studio/src/api/endpoints/canvas.ts`.
- [ ] 2.2 Build `CanvasBoardSelector.tsx` and wire `?board=` query sync in `TasksPage.tsx` supporting `default`, auto-hydrated `topic:<id>` boards and inline custom board creation; add "Open in Spatial Canvas" (`/tasks?board=topic:<id>`) to `TopicModuleWorkspace.tsx` and `TopicBentoCard.tsx` context menu.
- [ ] 2.3 Upgrade `SpatialCanvas.tsx` and `CanvasToolbar.tsx` with double-click blank-canvas sticky note creation (undoable), deterministic Tidy Layout (`:auto-layout`) with reversible `:batch-layout` undo, `⌘F`/`Ctrl+F` `CanvasSearchOverlay.tsx` and `CanvasExportMenu.tsx` (1-click Build Blueprint creation -> `/build?project=<id>` & Markdown clipboard copy).
- [ ] 2.4 Pass `m13SpatialCopy.test.ts` (100% ZH/EN parity), `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, every non-test `.tsx <= 400` lines and zero native `<select>`.

## 3. Library Power UX, Insights v2 Studio Pulse, Remote ACP Security Lab & Agent Sessions (`m14-library-insights-ai`)

- [ ] 3.1 Add macOS Spacebar Quick Look in `LibraryPage.tsx`, `←`/`→` stepping and `1`–`5` quick star ratings in `AssetLightbox.tsx`, floating `LibraryBatchDock.tsx` (when `>= 2` selected, offset above `FloatingAgentBar`), full-window Finder drop `LibraryDropOverlay.tsx` and `AssetSimilarSection.tsx` inside `AssetInspector.tsx`.
- [ ] 3.2 Extend `api/endpoints/insights.ts` with `studio_pulse` and render the 4-card click-through `StudioPulseSection.tsx` Bento at the top of `InsightsPage.tsx`.
- [ ] 3.3 Embed `RemoteAcpSecurityLab.tsx` (R0–R4 live test + 1-click AGY remote block preset & 14-rule RE2 scrub playground) inside `RemoteAcpPanel.tsx`, add `AgentSessionBar.tsx` + 1-click Save-to-Canvas on assistant messages inside `AgentThreadView.tsx`, add direct `/canvas` and `/research` slash actions in `FloatingAgentBar.tsx`, and wire M13 triggers/actions into `AutomationRulesPanel.tsx` & `RuleCreateModal.tsx`.
- [ ] 3.4 Pass `i18n.test.ts` (100% ZH/EN parity), `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, every non-test `.tsx <= 400` lines and zero native `<select>`.

## 4. OpenSpec Specs, Operator Documentation & Release Verification (`m14-docs-verify`)

- [x] 4.1 Publish M14 OpenSpec change package (`openspec/changes/m14-studio-flow-cli-automation-closure/` with `proposal.md`, `design.md`, `tasks.md` and 8 capability delta specs) and sync all modified living specs under `openspec/specs/`.
- [x] 4.2 Update `docs/cli-and-mcp.md`, `docs/spatial-canvas-and-research.md`, `docs/acp-and-engine.md`, `docs/remote-acp.md`, `README.md` and `CHANGELOG.md` (`v1.4.0`).
- [x] 4.3 Upgrade `scripts/release-verify.sh` (pure `CGO_ENABLED=0`, zero `-race`, zero `git push`) with M14 checks `4p` (Spatial Canvas `:auto-layout`, `:export-markdown`, `:export-project`, `:hydrate-topic`), `4q` (Similar Assets + Insights `studio_pulse`) and `4r` (`weft search`, `weft research list`, `weft canvas boards`, `weft remote engines` AGY lock, `weft doctor --json` `agy_local_only_locked: true`).

## 5. Integrated Merge & Real-Browser Visual QA

- [ ] 5.1 Merge all 4 M14 lanes cleanly, verify Go/Studio wire parity, stage `studio/dist` into `internal/webui/dist` and pass `bash scripts/release-verify.sh` 100%.
- [ ] 5.2 Run `1440×900` real-browser QA across all pages × 4 themes (`light`, `dark`, `sage`, `sand`) in `zh-CN` and `en`: Multi-Board Canvas (`?board=topic:...`), `:auto-layout` + undo, double-click note, `⌘F` canvas search, Canvas -> Build export, Library Spacebar Quick Look / Batch Dock / Finder Drop / Similar Assets, Insights `StudioPulseSection`, Remote ACP Security Lab, Agent Session Switcher + Save-to-Canvas and `/canvas` slash action.
