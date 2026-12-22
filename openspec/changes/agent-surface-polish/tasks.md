# Agent surface polish acceptance

Lanes and file leases are in [`.plans/agent-surface-polish.md`](../../../.plans/agent-surface-polish.md). Nothing here is committed yet; the working tree also holds unrelated in-flight work.

## 1. Model catalogue API (Go)

- [x] 1.1 Split `NormalizeProvider` into `NormalizeEndpoint` and the name/default-model checks; `Runner.Models` validates the endpoint only.
- [x] 1.2 `POST /api/v1/agent/providers:models` for `{provider_id}` or `{kind, base_url?, api_key?}`; the two forms cannot be mixed; the key is never stored, logged or echoed; `Cache-Control: no-store`.
- [x] 1.3 `internal/acp/model_probe.go`: `ListModels`, `Manager.ListAgentModels`, the 10-minute single-flight cache and the `unavailable` fallbacks; route `POST /api/v1/acp/agents/{id}:models`.
- [x] 1.4 DTOs `ACPAgentModelsResponse`, `ProviderModelsRequest` and `ProviderModelsResponse` in `pkg/apitypes/m10.go`.
- [x] 1.5 Tests: fake ACP peer (configOptions, grouped options, timeout, cache hit, single-flight, sanitized env, non-stdio kinds, failures not cached) and the preview route (both forms, mixed form refused, SSRF guard, `no-store`).

## 2. Studio model menu

- [x] 2.1 `ModelMenu` replaces the modal in `ModelPicker`; keyboard, search, tabs, groups, the "Use “…”" row, phone bottom sheet.
- [x] 2.2 `useModelCatalog` and `agentModelPresets`; lazy ACP probe; offline BYOK makes no catalogue request.
- [x] 2.3 `HistoryShareStrip` replaces the history-consent dialog in the floating bar and the drawer.
- [x] 2.4 `AgentSessionBar` shows a read-only agent label.
- [x] 2.5 `ModelSelect`, `ProviderFields` and `AgentModelField` replace the free-text model fields in `ProvidersPanel` and `AgentEditModal`; a new provider cannot be saved without a model.
- [x] 2.6 `i18n/modelMenuCopy.ts` (en, zh-CN) with a parity test; tests for the menu, select, picker and strip.

## 3. Fixed composer

- [x] 3.1 `FloatingAgentBar` and `composer.css` have one two-row solid shape; the drawer composer is always `rounded-2xl`.
- [x] 3.2 `FloatingAgentBar.test.tsx`, `m24AgentDrop.test.tsx` and `DecisionAndSync.test.tsx` assert the constant shape.

## 4. Quick Look beside the sidebar

- [x] 4.1 Lightbox renders inside `<main>` at `--z-lightbox-stage` on desktop; phones keep the overlay and bottom sheet.
- [x] 4.2 `useLightboxDrawerDock`: reveal on first open, restore on close only if untouched, skip narrow windows and Zen mode.
- [x] 4.3 Region-aware inspector through `InspectorContent activate={false}`; `RightDrawerHost` renders the outlet.
- [x] 4.4 `i` and the chrome button; filmstrip, action bar and stages reserve space and lift above the Floating Agent bar.
- [x] 4.5 `LightboxDock.test.tsx` and the updated gallery, platform and inspector tests.
- [x] 4.6 "Mention region" no longer closes Quick Look on desktop: the mention lands in the floating composer, which stays visible beside the file while the Details tab is open. Phones still close the full-screen overlay.
- [x] 4.7 Reader stage: `paperReader.css` breakpoints and `vw` sizes are now `@container weft-reader` queries and `cqw`, so the book no longer clips in a narrow stage. The `position: fixed` grain overlay was reviewed and left alone (token opacity x 0.055, effectively invisible).

## 5. Container-based layout

- [x] 5.1 Page-content viewport utilities became container variants on leaf wrappers (AI & MCP, prototypes, insights, music, topics, tags, search, build, tasks, playbook); the Build header's mode pill, history and new-project buttons follow the header width; Tags table rows stack below 640px of table width (the name column was 12px wide beside a 680px drawer).
- [x] 5.2 Prototype workbench measures its own width (`workbenchLayout.ts`): three panes from 1100px, a header screen picker from 760px, an overlay inspector below.
- [x] 5.3 `src/design/layoutContainerContract.test.ts` guards `features/**` (allowlist: `features/monetize/**`, being deleted); the class-name assertions in the Insights, Search, Music and Build tests were updated; the Quick Look bilingual split uses `useElementWidth`.
- [x] 5.4 Browser audit at drawer widths 340 and 680 over 16 routes: no horizontal page scroll and no per-character label wrap; the only remaining flagged items are intentionally collapsed or ellipsized (the 24px outline rail, one truncated Tags title).

## 6. Prose-only prototype text

- [x] 6.1 `parsePRDSections` skips fenced bodies and the project summary is fence-free.
- [x] 6.2 `proseTitle`, `firstProseLine` and `stripFencedBlocks` in `CreatePrototype` and `BuildStarterScreens`, with tests that fail without the fix.
- [x] 6.3 Studio `replyHeadline` and `stripFencedBlocks` for "Save to Prototype" and "Distill into Playbook"; `extractNoteTitle` skips fences; tests for the helpers and for the request bodies.
- [ ] 6.4 Follow-up: `buildCustomFeatureBlock` in `internal/prototype/offline_editor.go` echoes the whole edit prompt.

## 7. Docs and specs

- [x] 7.1 `docs/acp-and-engine.md` and `docs/agent-streaming-and-dispatch.md`.
- [x] 7.2 `docs/visual-design-system.md` (z-table row, section 4.9 container layout, section 4.10 fixed composer) and `docs/creator-workflow.md` (Quick Look beside the sidebar, the model menu).
- [x] 7.3 `CHANGELOG.md` entry "Unreleased · Agent surface polish".
- [x] 7.4 `openspec validate agent-surface-polish --strict` passes.

## 8. Verification

- [ ] 8.1 `go build ./... && go vet ./... && go test ./internal/agent/... ./internal/acp/... ./internal/httpapi/... ./internal/prototype/... ./pkg/...` and `go test .`.
- [ ] 8.2 `cd studio && npm run typecheck && npm run lint && npm test && npm run build` (build into `/tmp`).
- [ ] 8.3 Real browser at 1440×900: model menu flows, inline history strip, fixed composer geometry, Quick Look beside the sidebar on Markdown, image and audio, container layouts at both drawer widths.
- [ ] 8.4 Redacted evidence saved under `temp/integration-test-runs/`.
