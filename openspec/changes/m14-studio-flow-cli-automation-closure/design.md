# M14 studio flow, multi-board spatial canvas, dynamic engine closure and CLI parity design

## Context

Weft `v1.3.0` (M13, Migration `008`) established the durable SQLite and pure-Go primitives for Spatial Canvas (`canvas_nodes`, `canvas_edges`), Scheduled Research (`research_watches`, `research_digests`), Remote ACP (`remote_acp_nodes`, `acp_agents` `kind='acp_remote'`) and Unified Cross-Entity Search (`GET /api/v1/search`). M14 (`v1.4.0`) closes the end-to-end creator workflow across Studio, the in-process Dynamic Automation Engine and the `weft` CLI entirely on top of Migration `008` with zero schema changes and 100% additive wire contracts.

## Goals

1. Turn Spatial Canvas (`/tasks`) into a multi-board planning and synthesis hub supporting per-Topic auto-hydrated boards (`:hydrate-topic`), deterministic non-overlapping tidy layout (`:auto-layout`) with reversible undo, structured Markdown export (`:export-markdown`), 1-click Canvas -> Build Project conversion (`:export-project`), double-click sticky notes and `⌘F`/`Ctrl+F` in-canvas search.
2. Elevate Library (`/library`) with native macOS Spacebar Quick Look + Lightbox `←`/`→` & `1`–`5` star ratings, floating multi-select `LibraryBatchDock`, full-window Finder drag-and-drop ingest (`LibraryDropOverlay`), and perceptual + tag visual similarity (`GET /api/v1/vault/assets/{id}/similar` + `AssetSimilarSection`).
3. Surface live M13/M14 operational telemetry via additive `studio_pulse` on `GET /api/v1/insights` and a 4-card click-through `StudioPulseSection` Bento at the top of `/insights`.
4. Close the Dynamic Automation Engine loop across `research.digest`, `creator.task` and `canvas.updated` events with safe, deduplicated `add_canvas_node` and `create_task` actions, 2 new disabled-by-default templates, an interactive `RemoteAcpSecurityLab` inside `RemoteAcpPanel`, `AgentSessionBar` + Save-to-Canvas on assistant replies, and direct `/canvas` & `/research` commands in `FloatingAgentBar`.
5. Deliver complete M13/M14 CLI parity (`weft search`, `weft research`, `weft canvas`, `weft remote`) with both daemon and `--no-daemon` local vault support plus an upgraded `weft doctor --json` reporting M13/M14 counts and `agy_local_only_locked: true`.
6. Preserve every standing repository invariant (`CGO_ENABLED=0`, zero `-race`, `desktop/main.go <= 150`, non-test `.tsx <= 400`, `0` native `<select>`, `0` `allow-same-origin`, `0` `net/http` in `internal/mcpserver`, exact `10` MCP tools, `0` host home-path leaks).

## Decisions

### 1. Spatial Canvas Power Endpoints (`internal/httpapi/canvas.go`)

All four endpoints reuse `canvas_nodes` / `canvas_edges` (Migration `008`) and preserve existing board/node/edge contracts:

- **`POST /api/v1/canvas/boards/{boardId}:auto-layout`:** Computes a deterministic, non-overlapping tidy arrangement for `boardId`: arranges `frame` containers in a balanced row/grid with `48px` spacing, places child cards inside their enclosing frame (and standalone cards in a clean 3-column grid below frames) with generous `108px` horizontal gaps so edge labels remain legible. Persists `(x, y, w, h, z_index)` atomically in SQLite, emits SSE `canvas.updated` and returns HTTP `200` `{board_id, nodes, edges, updated}`.
- **`POST /api/v1/canvas/boards/{boardId}:export-markdown`:** Serializes a board into clean structured Markdown: `# <board title>`, per-frame `## <frame title>` sections (plus fallback `## 画布卡片 / Canvas Cards` for unframed cards), `task` nodes as `- [x]` / `- [ ]` checklists preserving `@[Title](weft://...)`, `asset` nodes as `- @[Title](weft://asset/<ref_id>)` (or bullet when unlinked), `digest` nodes as `> **<title>**` blockquotes, `note` / `topic` nodes as structured bullets/paragraphs, and `## 关联脉络 / Relations` listing `Source -> Target (label)` when edges exist. Returns HTTP `200` `{board_id, title, markdown, node_count}`.
- **`POST /api/v1/canvas/boards/{boardId}:export-project`:** Accepts optional `{title?, stage?}`, reuses the board-to-Markdown helper to create a durable `CreatorProject` in `build` stage with a unique safe slug, links every `asset` node `ref_id` into `project_assets`, broadcasts SSE `creator.project` and returns HTTP `201` `{project, linked_asset_count, markdown}`.
- **`POST /api/v1/canvas/boards/{boardId}:hydrate-topic`:** Accepts `{topic_id, locale?}`. Idempotent: if `boardId` already contains nodes, returns existing `{board_id, nodes, edges, created_count: 0}` without duplicating cards. When empty, loads the Topic, its modules, tasks (`topic_id`), linked assets and latest topic research digests (`target_kind='topic' AND target_id=topic_id`), creates a Topic frame with tidy module/task/asset/digest cards and edges in SQLite, broadcasts SSE `canvas.updated` and returns HTTP `200` `{board_id, nodes, edges, created_count}`.

### 2. Perceptual & Tag Visual Similarity (`internal/httpapi/vault_similar.go`)

- **`GET /api/v1/vault/assets/{id}/similar?limit=8`** (default `8`, capped at `20`) ranks candidate vault assets excluding `{id}` using a weighted composite score in `[0.0, 1.0]`:
  - Perceptual hash (`phash`) Hamming similarity when both assets carry non-empty `phash`: weight **`0.60`**
  - Shared normalized tags Jaccard overlap: weight **`0.30`**
  - Dominant palette / same `media_kind` affinity: weight **`0.10`**
- Sorts descending by `similarity_score` and labels each hit with a concise `reason` (`visual_phash`, `shared_tags`, `same_kind_palette`). Returns HTTP `200` `{asset_id, items: [{asset, similarity_score, reason}]}`.

### 3. Insights `studio_pulse` Telemetry (`internal/httpapi/insights.go`, `pkg/apitypes`)

- Extends `CreatorInsightsResponse` additively with optional `studio_pulse` (`StudioPulseDTO`):
  - `tasks_total`, `tasks_done`, `tasks_in_progress`
  - `canvas_boards`, `canvas_nodes`, `canvas_edges`
  - `research_watches_active`, `research_digests_total`, `research_unread`
  - `remote_acp_nodes`, `remote_acp_online`, `remote_acp_redactions`
  - `automation_runs_7d`
- Populated via fast nil-safe store count queries so empty vaults return zeroed counts cleanly without breaking existing cached `distribution`, `funnel` or `tag_cooccurrence` payloads.

### 4. Dynamic Automation Engine M13 Event Closure (`internal/engine/`)

- Expands `HandleEvent` beyond `vault.asset`, `creator.tags` and `creator.project` to also handle `research.digest` (`domain.EventResearchDigest`), `creator.task` (`domain.EventCreatorTask`) and `canvas.updated` (`domain.EventCanvasUpdated`).
- Preserves both standing loop guards: 30-second `(rule_id, entity_id)` deduplication and hard `MaxRecursionDepth <= 2` so `add_canvas_node` or `create_task` never self-triggers infinitely.
- Adds two dry-runnable (`:test` non-mutating) action kinds:
  - `add_canvas_node`: creates a `digest`, `task` or `asset` card on `board_id` (default `'default'`), deduplicated by `ref_id` so the same entity is never duplicated onto a board.
  - `create_task`: creates a follow-up `CreatorTask`, deduplicated by title/source.
- Seeds two additional **disabled-by-default** templates alongside the existing 3 templates (5 total):
  - `research-digest-to-canvas` (`trigger_event: "research.digest"`, `action_kind: "add_canvas_node"`, `enabled: false`)
  - `high-priority-task-agent` (`trigger_event: "creator.task"`, `action_kind: "run_agent"`, `enabled: false`)

### 5. Full M13/M14 CLI Parity & Upgraded `weft doctor` (`cmd/weft/m14_cli.go`, `cmd/weft/main.go`)

Four new CLI command groups follow the existing leader-first + `--no-daemon` local vault fallback contract and support `--json`:

1. `weft search "<query>" [--scope all|assets|tasks|topics|projects|digests|tags] [--limit 20] [--no-daemon] [--json]`
2. `weft research <list|add|run|digests> [--topic ID | --asset ID] [--name N] [--url U]... [--schedule manual|6h|daily|weekly] [--force] [--no-daemon] [--json]`
3. `weft canvas <boards|show|export-md> [--board default] [--no-daemon] [--json]`
4. `weft remote <engines|nodes|enroll|revoke|risk|scrub> [--name N] [--engine E] [--tool T] [--remote] [--text S] [--no-daemon] [--json]`

`weft doctor [--json]` is extended to report `schema_version` (`008`), `canvas_boards`, `canvas_nodes`, `research_watches`, `remote_acp_engines` (`6`), `agy_local_only_locked: true` and `remote_acp_nodes` without leaking raw host home paths.

### 6. Studio Flow Upgrades (`studio/src/features/{tasks,topics,vault,insights,ai}/`)

- **Multi-board Canvas & Topic handoff (`CanvasBoardSelector.tsx`, `CanvasSearchOverlay.tsx`, `CanvasExportMenu.tsx`, `TasksPage.tsx`, `TopicModuleWorkspace.tsx`, `TopicBentoCard.tsx`):**
  - `?board=` URL query parameter selects `default`, `topic:<id>` (auto-hydrating empty topic boards via `:hydrate-topic`) or custom boards created inline.
  - Topics expose **Open in Spatial Canvas** navigating to `/tasks?board=topic:<id>`.
  - Double-clicking blank dot-grid space drops an editable sticky `note` at snapped world coordinates (undoable); **Tidy Layout** (`:auto-layout`) captures prior positions and registers a reversible `:batch-layout` undo action; `⌘F`/`Ctrl+F` opens solid opaque `CanvasSearchOverlay` with `↑`/`↓`/`Enter` viewport pan & highlight; `CanvasExportMenu` copies structured Markdown (`:export-markdown`) or creates a Build project (`:export-project`) and navigates to `/build?project=<id>`.
- **Library Power UX (`LibraryPage.tsx`, `AssetLightbox.tsx`, `LibraryBatchDock.tsx`, `LibraryDropOverlay.tsx`, `AssetSimilarSection.tsx`):**
  - Spacebar toggles `AssetLightbox` when an asset is selected outside editable inputs; `AssetLightbox` adds `←`/`→` stepping across visible items and `1`–`5` quick star ratings.
  - Selecting `>= 2` assets reveals floating `LibraryBatchDock` cleanly offset above `FloatingAgentBar` with batch tag, batch stage, batch staggered send-to-Spatial-Canvas, batch delete (with undo notice) and clear selection.
  - Dragging Finder files over `/library` shows `LibraryDropOverlay` and ingests dropped files sequentially via the existing file-capture endpoint.
  - `AssetInspector` embeds `AssetSimilarSection` backed by `GET /api/v1/vault/assets/{id}/similar?limit=6` with match % badge and localized reason (`视觉相似` / `标签重合` / `同类色系`).
- **Insights v2 & AI Workbench (`StudioPulseSection.tsx`, `RemoteAcpSecurityLab.tsx`, `AgentSessionBar.tsx`, `FloatingAgentBar.tsx`, `AutomationRulesPanel.tsx`, `RuleCreateModal.tsx`):**
  - `StudioPulseSection` renders 4 click-through Bento cards at the top of `/insights` linking to `/tasks`, `/topics` and `/ai`.
  - `RemoteAcpSecurityLab` embeds interactive R0–R4 classification (with 1-click "Test AGY Remote Block" preset displaying `R4` + `agy_reverse_proxy_prohibited`) and live 14-rule RE2 secret scrubbing (with 1-click sample `sk-ant-...` / `ghp_...` / `enr_...` payload) inside `RemoteAcpPanel` using zero native `<select>`.
  - `AgentSessionBar` provides a compact opaque session switcher + New/Delete session inside `AgentThreadView`, and every assistant reply offers 1-click **Save to Canvas** (undoable sticky note on `default`).
  - `FloatingAgentBar` adds direct `/canvas` (instant sticky note on `default` + undo) and `/research` (opens `QuickCreateModal('url')` or prefills research prompt).
  - `AutomationRulesPanel` and `RuleCreateModal` add localized triggers (`research.digest`, `creator.task`, `canvas.updated`) and actions (`add_canvas_node`, `create_task`).

## Wire Contract

### New & Extended HTTP Endpoints

| Surface | Contract |
| --- | --- |
| `POST /api/v1/canvas/boards/{boardId}:auto-layout` | Deterministic non-overlapping tidy layout (`48px` frame spacing, `108px` horizontal card gap); emits `canvas.updated`; returns `200` `{board_id, nodes, edges, updated}`. |
| `POST /api/v1/canvas/boards/{boardId}:export-markdown` | Structured board Markdown (frames, checklists, `@[Title](weft://asset/<id>)`, digest quotes, relations); returns `200` `{board_id, title, markdown, node_count}`. |
| `POST /api/v1/canvas/boards/{boardId}:export-project` | Optional `{title?, stage?}`; creates `build` project + links all board asset `ref_id`s into `project_assets`; emits `creator.project`; returns `201` `{project, linked_asset_count, markdown}`. |
| `POST /api/v1/canvas/boards/{boardId}:hydrate-topic` | Body `{topic_id, locale?}`; idempotent topic/module/task/asset/digest board hydration; emits `canvas.updated`; returns `200` `{board_id, nodes, edges, created_count}`. |
| `GET /api/v1/vault/assets/{id}/similar?limit=8` | Composite `phash` (`0.60`) + tag Jaccard (`0.30`) + palette/kind (`0.10`) similarity; returns `200` `{asset_id, items: [{asset, similarity_score, reason}]}`. |
| `GET /api/v1/insights` | Additive `studio_pulse`: `{tasks_total, tasks_done, tasks_in_progress, canvas_boards, canvas_nodes, canvas_edges, research_watches_active, research_digests_total, research_unread, remote_acp_nodes, remote_acp_online, remote_acp_redactions, automation_runs_7d}`. |

### New CLI Subcommands & Upgraded `doctor`

- `weft search "<query>" [--scope ...] [--limit 20] [--no-daemon] [--json]`
- `weft research <list|add|run|digests> [--topic ID | --asset ID] [--name N] [--url U]... [--schedule ...] [--force] [--no-daemon] [--json]`
- `weft canvas <boards|show|export-md> [--board default] [--no-daemon] [--json]`
- `weft remote <engines|nodes|enroll|revoke|risk|scrub> [--name N] [--engine E] [--tool T] [--remote] [--text S] [--no-daemon] [--json]`
- `weft doctor [--json]` adding `schema_version`, `canvas_boards`, `canvas_nodes`, `research_watches`, `remote_acp_engines`, `agy_local_only_locked`, `remote_acp_nodes`

## Risks and Verification

- **Automation recursion loops on `canvas.updated` / `creator.task`:** Mitigated by keeping 30-second `(rule_id, entity_id)` deduplication, strict `MaxRecursionDepth <= 2` cap, `ref_id` deduplication in `add_canvas_node` and title/source deduplication in `create_task`, covered by Go unit tests in `internal/engine/engine_test.go`.
- **Component line bloat & z-index overlap in Studio:** Mitigated by decomposing new UI into focused subcomponents (`CanvasBoardSelector`, `CanvasSearchOverlay`, `CanvasExportMenu`, `LibraryBatchDock`, `LibraryDropOverlay`, `AssetSimilarSection`, `StudioPulseSection`, `RemoteAcpSecurityLab`, `AgentSessionBar`) with every non-test `.tsx <= 400` lines, solid opaque popovers at `z-[75]`–`z-[85]` and zero native `<select>`.
- **End-to-end release gate (`scripts/release-verify.sh`):** Pure `CGO_ENABLED=0` checks (`4p`, `4q`, `4r`) exercise live `:auto-layout`, `:export-markdown`, `:export-project`, `:hydrate-topic`, `/vault/assets/{id}/similar`, `/insights` `studio_pulse`, and all M14 CLI commands plus `weft doctor --json` (`agy_local_only_locked: true`).
