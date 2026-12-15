# M13 spatial canvas, autonomous research watches, remote ACP and macOS workbench craft tasks

Check each item only after its owning lane or the integrated release check supplies verified evidence.

## 1. Backend: Migration 008, Remote ACP, Research Daemon, Canvas & Search (`m13-backend`)

- [ ] 1.1 Land Migration `008_m13_canvas_research_remote_acp.{up,down}.sql` (`canvas_nodes`, `canvas_edges`, `research_watches`, `research_digests`, `remote_acp_nodes` and row-preserving `acp_agents` rebuild allowing `acp_remote`) passing up/down idempotency tests.
- [ ] 1.2 Implement self-contained pure-Go `internal/acp/remote/` (`proto_v2.go`, `engines.go`, `risk.go`, `scrubber.go`, `client.go`, `hub.go`, `remote_test.go`): `acp.remote.v1`/`lares.node.v2`, `MaxFrameV2 = 1 MiB`, `WSCloseRevoked = 4003`, `WSCloseSuperseded = 4009`, 17 canonical `EventType`s, 6-engine SHA-256 discovery with `$HOME` -> `~/` masking, hard `agy-acp` `LocalOnlyNonRoute` enforcement (`agy_reverse_proxy_prohibited`), R0–R4 deterministic classifier, 14-rule RE2 scrubber, `0600` credential store isolation and `enr_...` enrollment.
- [ ] 1.3 Wire `kind = "acp_remote"` into `internal/acp/manager.go` with pre-send RE2 scrubbing, R0–R4 gating, AGY remote rejection and graceful offline/revoked errors.
- [ ] 1.4 Implement `internal/research/` (`fetcher.go`, `runner.go`, `scheduler.go`, `research_test.go`) with SSRF IP/range protection, `1 MiB` / `12s` fetch bounds, Agent or honest `offline_digest` synthesis, `diff_highlights`, deduplicated Vault asset attachment and `60s` scheduler lifecycle in `cmd/weft` (`weft up`).
- [ ] 1.5 Add store & HTTP handlers (`search.go`, `canvas.go`, `research.go`, `remote_acp.go`), SSE events (`canvas.updated`, `research.digest`, `acp.remote.node`), and update `starter:seed?locale=zh-CN|en` to seed the `default` spatial canvas board plus 1 sample research watch and digest.
- [ ] 1.6 Verify `CGO_ENABLED=0 go vet ./...` and `CGO_ENABLED=0 go test -count=1 ./...` pass 100% with zero `-race`, zero `net/http` in `internal/mcpserver` and exact 10 MCP tools.

## 2. Symmetrical Shell, Mutual-Exclusion Agent Bar, Undo/Redo, `Alt+N`, `/search` & Remote ACP UI (`m13-shell-agent`)

- [ ] 2.1 Delete `LeftRailCollapsed.tsx` and ship `LeftDrawerHost.tsx` symmetrically mirroring `RightDrawerHost.tsx` (`6px` edge hot zone, `20×64px` pill handle, `120ms` frosted glass slide-out, focus lock, Pin button) plus `/search` navigation in `LeftRail.tsx`.
- [ ] 2.2 Enforce strict mutual exclusion between `FloatingAgentBar.tsx` and the right AI drawer (`rightDrawerPeeking` in `ui.ts`), convert `FloatingAgentBar` to a translucent single-line direct-input pill transitioning to solid opaque on focus, and wire identical upward `@`/`/` `MarkdownMentionPopover` pickers into both `FloatingAgentBar.tsx` and `AgentThreadView.tsx`.
- [ ] 2.3 Implement global `undoStore.ts` (`weft:register-undo` event bus, 30-entry stack, `⌘Z`/`⇧⌘Z` yielding inside inputs) and `UndoHistoryPopover.tsx` in `TopQueryBar.tsx`.
- [ ] 2.4 Implement `QuickCreateModal.tsx` triggered by `Alt+N` (`e.code === 'KeyN'`) plus `Alt+Shift+T/P/U/B` direct creation shortcuts.
- [ ] 2.5 Upgrade `TopQueryBar.tsx` with a Spotlight instant-preview capsule and add dedicated cross-entity `/search` (`SearchPage.tsx`, `SearchFilterPopover.tsx`, `SearchResultCard.tsx`, `api/endpoints/search.ts`) with zero layout shift, recent searches and Save as Smart Folder.
- [ ] 2.6 Add `RemoteAcpPanel.tsx`, `RemoteNodeEnrollModal.tsx`, `api/endpoints/remoteAcp.ts` and SSE handling for `canvas.updated`, `research.digest`, `acp.remote.node` inside `AgentManagerPanel.tsx`.
- [ ] 2.7 Pass `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, 100% ZH/EN parity (`i18n.test.ts`), every non-test `.tsx <= 400` lines and zero native `<select>`.

## 3. Continuous Library Zoom, `ContextMenu`, Infinite Spatial Canvas & Research Watches UI (`m13-canvas-research`)

- [ ] 3.1 Build reusable portaled macOS `ContextMenu.tsx` (`z-[85]`, viewport clamping, keyboard navigation) and wire it into Library `AssetTile`, Spatial Canvas, `TopicsPage` and `TagsPage`/`TagGalleryCard`.
- [ ] 3.2 Implement `libraryZoom.ts` (`120–420px`, persisted), continuous Apple Photos zoom slider in `TopLibraryControls.tsx`, adaptive 3-tier `VirtualAssetGrid.tsx`/`AssetTile.tsx` density (`<168px`, `168–290px`, `>290px`, `⌘+`/`⌘-`/`Ctrl+Wheel`), and zero-shift downward `LibraryFilterPopover.tsx`.
- [ ] 3.3 Build Infinite Spatial Canvas (`SpatialCanvas.tsx`, `CanvasNodeCard.tsx`, `CanvasMinimap.tsx`, `CanvasToolbar.tsx`, `api/endpoints/canvas.ts`) as the default `/tasks` view with 6 node kinds, SVG cubic-bezier edges, debounced `:batch-layout`, right-click menus, local+global undo/redo and 1-click Compact Checklist switch.
- [ ] 3.4 Build `ResearchWatchPanel.tsx`, `ResearchWatchModal.tsx` and `api/endpoints/research.ts`, embedded in `TopicModuleWorkspace.tsx`, `TopicsPage.tsx` and `AssetInspector.tsx` with 1-click "Run Now", diff highlights, auto-attached Vault asset chips, mark-read and "Send to Spatial Canvas".
- [ ] 3.5 Pass `m13SpatialCopy.test.ts` (100% ZH/EN parity), `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, every non-test `.tsx <= 400` lines and zero native `<select>`.

## 4. OpenSpec Specs, Operator Documentation & Release Verification (`m13-docs`)

- [x] 4.1 Publish M13 OpenSpec change package (`openspec/changes/m13-spatial-canvas-remote-acp-research/` with `proposal.md`, `design.md`, `tasks.md` and capability delta specs) and sync all new and modified living specs under `openspec/specs/`.
- [x] 4.2 Author `docs/remote-acp.md` and `docs/spatial-canvas-and-research.md`, and update `README.md` and `CHANGELOG.md` (`v1.3.0`).
- [x] 4.3 Upgrade `scripts/release-verify.sh` (pure `CGO_ENABLED=0`, zero `-race`, zero `git push`) with explicit `net/http` `internal/mcpserver` guard and live daemon smoke checks for `/api/v1/search?q=瑞士`, `/api/v1/canvas/boards/default`, `/api/v1/research/watches` + `:run` + `/digests`, `/api/v1/acp/remote/engines`, `/api/v1/acp/remote:classify-risk` and `/api/v1/acp/remote/nodes:enroll`.

## 5. Integrated Merge & Real-Browser Visual QA (`m13-integrator` & `m13-verifier`)

- [ ] 5.1 Merge all 4 M13 lanes cleanly, verify wire parity between Go DTOs and Studio TypeScript endpoints, stage `studio/dist` into `internal/webui/dist` and pass `bash scripts/release-verify.sh` 100%.
- [ ] 5.2 Run `1440×900` Chromium visual and functional QA across all pages × 4 themes (`light`, `dark`, `sage`, `sand`) in `zh-CN` and `en`: symmetrical disappearing left/right edge-hover drawers, mutual-exclusion direct `FloatingAgentBar`, Apple Photos continuous zoom, zero-shift filter popovers, right-click `ContextMenu`, `Alt+N` modal, global `⌘Z`/`⇧⌘Z`, `/search`, `/tasks` Spatial Canvas + Compact Checklist, Research Watches and Remote ACP panel.
