# Spatial canvas, cross-entity search, macOS craft and autonomous research watches

Weft `v1.3.0` (M13) and `v1.4.0` (M14) bring Studio's daily ergonomics together across five connected workflows: symmetrical disappearing drawers and direct-input Agent chat (`/canvas`, `/research`, Session Switcher), Apple Photos continuous zoom with Spacebar Quick Look, Floating Batch Dock, Finder drag-and-drop and visual/tag Similar Assets, dedicated `/search`, a Multi-Board Infinite Spatial Canvas on `/tasks` with Topic auto-hydration, deterministic tidy layout, `⌘F` node jump and 1-click Canvas -> Build export, plus SSRF-safe Scheduled Autonomous Agent Research Watches and Insights `studio_pulse` telemetry.

## 1. Symmetrical edge-hover drawers & mutually exclusive Floating Agent Bar

### Disappearing left and right drawers (`LeftDrawerHost` & `RightDrawerHost`)

The legacy `60px` collapsed left icon rail is retired. Both sidebars now behave with exact symmetry:

- **Collapse (`⌘B` on left, collapse button on right):** The sidebar disappears 100%, giving `<main>` full horizontal width and leaving only a `6px` screen-edge hot zone with a centered `20px × 64px` pill handle.
- **Hover peek (`120ms` open / `260ms` close):** Moving the pointer to either edge slides out a floating frosted-glass drawer (`232px` left navigation with `/search`, `/tasks`, `/topics`; `340px` right Details/AI drawer) with a 1-click **Pin** button.
- **Focus & streaming lock:** Neither drawer retracts while an input is focused, a popover is open or an Agent reply is actively streaming.

### Strictly mutually exclusive direct-use `FloatingAgentBar` + dual `@`/`/`

- **One Agent composer at a time:** Whenever the right drawer is pinned or edge-peeking on the **AI** tab, `FloatingAgentBar` unmounts completely so two composers never compete.
- **Zero-click direct typing:** When the right AI drawer is hidden, `FloatingAgentBar` floats centered above the bottom edge as a subtle translucent single-line capsule (`opacity-65`, rising on hover). Click or press `⌘J` / `⌘/` to type immediately—no intermediate expand modal—and the capsule transitions cleanly to a solid opaque surface.
- **Shared `@` and `/` popovers on BOTH composers:** Typing `@` in either `FloatingAgentBar` or the right drawer's `AgentThreadView` opens the upward `MarkdownMentionPopover` across Assets, Tasks, Topics, Modules, Projects and Tags; typing `/` opens built-in commands (`/summarize`, `/tag`, `/translate`, `/research`, `/canvas`, `/new-task`, `/new-topic`, `/undo`) plus installed ACP skills. Pressing `Enter` dispatches to the active agent and smoothly opens/peeks the right AI drawer to stream the reply.
- **Direct `/canvas` & `/research` slash actions (`v1.4.0`):** Submitting `/canvas <note>` in `FloatingAgentBar` drops a sticky `note` straight onto board `default` with toast confirmation and global undo (`⌘Z`); `/research` opens `QuickCreateModal('url')` directly (or prefills a research prompt).
- **Session Switcher & 1-click Save to Canvas (`v1.4.0`):** `AgentThreadView` embeds a compact `AgentSessionBar` (opaque popover session switcher, New Session, Delete Session) and adds a **Save to Canvas** button on every assistant message bubble to save replies as undoable sticky notes on board `default`.

---

## 2. Apple Photos continuous zoom, zero-shift filters, `ContextMenu`, `Alt+N` & `⌘Z`/`⇧⌘Z`

### Continuous adaptive Library zoom (`120–420px`)

Library replaces coarse S/M/L presets with a continuous Apple Photos zoom slider (`−  ━━●━━  +`) in `TopLibraryControls`, persisted in `weft-tile-size-px` (`120–420px`, default `236px`) and controllable via `⌘+` / `⌘-` or `Ctrl/⌘+Wheel` over the grid:

| Tile width | Density mode | Presentation |
| --- | --- | --- |
| `< 168px` | Contact sheet | Tight `6–8px` gaps, full-bleed thumbnails, zero text clutter; title and quick dock reveal on hover |
| `168–290px` | Living cards | Standard 5-type rich media cards (image, audio, video, document, interactive) |
| `> 290px` | Hero gallery | Larger media preview, richer excerpt and visible tag row |

### Zero-layout-shift downward filter popovers

In both Library (`LibraryFilterPopover`) and `/search` (`SearchFilterPopover`), clicking **Filters** opens a solid opaque popover directly below the trigger button with an active-filter count badge and 1-click **Reset**. The underlying asset grid or search list shifts by **`0px`** vertically.

### Native macOS right-click `ContextMenu`

Weft renders a portaled (`document.body`, `z-[85]`), viewport-clamped, keyboard-navigable macOS `ContextMenu` across four primary surfaces:

- **Library `AssetTile`:** Preview/Details, Open Source URL, Star/Unstar, Change Stage, Add to Spatial Canvas, Start Scheduled Research, Move to Trash/Delete.
- **Spatial Canvas (`/tasks`):** Blank canvas ("New Task Card / Sticky Note / Group Frame / Attach Asset / Fit Canvas") and Nodes ("Dispatch Agent / Duplicate / Toggle Collapse / Change Color / Delete").
- **Topics (`/topics`) & Tags (`/tags`):** Quick actions directly on topic and tag cards.

### `Alt+N` Quick-Create Center & direct shortcuts

Press **`Alt+N`** (macOS **`Option+N`**) anywhere outside a text input to open `QuickCreateModal` with six immediate actions: Capture Local File, Add URL Spark (with optional scheduled research), New Spatial Canvas Task Card, New Topic (with optional URL watch), New Build Blueprint and New Smart Folder. Weft binds physical `e.code === 'KeyN'` so macOS `Option+N` never inserts a dead-key tilde (`˜`).

Direct shortcuts (also using physical `e.code`):

| Shortcut | Action |
| --- | --- |
| `Alt+N` (`Option+N`) | Open Quick-Create modal |
| `Alt+Shift+T` | Quick-create a task on the Spatial Canvas |
| `Alt+Shift+P` | Quick-create a Topic (with optional research URL) |
| `Alt+Shift+U` | Add a URL spark (with optional scheduled research) |
| `Alt+Shift+B` | Create a new Build blueprint |
| `⌘Z` / `Ctrl+Z` | Global Undo (yields automatically inside text inputs) |
| `⇧⌘Z` / `Ctrl+Shift+Z` | Global Redo (yields automatically inside text inputs) |

### Global Undo/Redo (`undoStore` + `UndoHistoryPopover`)

Reversible operations across Library, Spatial Canvas, Tags and Topics register `{label, undo, redo}` via the decoupled `window` `weft:register-undo` event into a 30-entry global stack. Click the Undo/Redo controls or open `UndoHistoryPopover` in `TopQueryBar` to inspect and step through recent actions.

### Library Spacebar Quick Look, Batch Action Dock, Finder Drop & Similar Assets (`v1.4.0`)

- **macOS Spacebar Quick Look & Lightbox keys:** Pressing `Space` on `/library` while an asset is selected (outside text inputs or buttons) toggles `AssetLightbox`. Inside `AssetLightbox`, use `←` / `→` to step across visible assets and `1`–`5` for instant star ratings.
- **Floating Multi-Select Batch Action Dock (`LibraryBatchDock`):** Selecting `>= 2` items reveals a centered floating dock cleanly offset above `FloatingAgentBar`, offering selection count, opaque popovers for **Batch Tag** and **Batch Stage**, **Batch Send to Spatial Canvas** (staggered cards on board `default`), **Batch Delete** (with confirmation and undo notice) and **Clear Selection**.
- **Full-Window Finder Drag-and-Drop (`LibraryDropOverlay`):** Dragging local files from Finder anywhere over `/library` shows a translucent drop overlay and ingests dropped files sequentially into the Vault with live query refresh and a summary toast.
- **Perceptual & Tag Similar Assets (`GET /api/v1/vault/assets/{id}/similar?limit=8`):** `AssetInspector` embeds `AssetSimilarSection` showing top matches ranked by `phash` Hamming similarity (`0.60`), shared normalized tag Jaccard overlap (`0.30`) and dominant palette / `media_kind` affinity (`0.10`), labeled with match percentage and localized reason (`visual_phash`, `shared_tags`, `same_kind_palette`).

### Insights v2 — Studio Pulse Bento (`v1.4.0`)

`GET /api/v1/insights` adds an additive `studio_pulse` payload (`tasks_total`, `tasks_done`, `tasks_in_progress`, `canvas_boards`, `canvas_nodes`, `canvas_edges`, `research_watches_active`, `research_digests_total`, `research_unread`, `remote_acp_nodes`, `remote_acp_online`, `remote_acp_redactions`, `automation_runs_7d`). `InsightsPage` renders `StudioPulseSection` at the top of `/insights` as four click-through Bento cards routing straight to `/tasks`, `/topics` and `/ai`.

---

## 3. Spotlight search bar & dedicated cross-entity `/search` center

`GET /api/v1/search` searches across all six workspace entity types in one round trip:

```text
GET /api/v1/search?q=<query>&scope=all|assets|tasks|topics|projects|digests|tags
    &stage=&media_kind=&source=&min_rating=&color=&tag=&limit=40
```

Response shape:

```json
{
  "query": "瑞士",
  "scope": "all",
  "total": 9,
  "counts": { "assets": 4, "tasks": 2, "topics": 1, "projects": 1, "digests": 1, "tags": 0 },
  "hits": [
    {
      "entity_kind": "asset",
      "id": "ast_...",
      "title": "...",
      "snippet": "...",
      "matched_terms": ["瑞士"],
      "meta": {},
      "route": "/library?asset=ast_..."
    }
  ]
}
```

- **Spotlight instant preview (`TopQueryBar`):** Typing in the top glass capsule opens an opaque downward popover showing the top hits (`limit=6`) with a footer action (**View all in Search ↵**) navigating to `/search?q=...`.
- **Dedicated `/search` center (`SearchPage`):** Accessible from `LeftRail` right under Workbench, offering entity `SegmentedPill` tabs with live counts, zero-shift `SearchFilterPopover`, highlighted `SearchResultCard` items, persisted recent-search pills and 1-click **Save as Smart Folder**.
- **CLI parity (`weft search`, `v1.4.0`):** Run `weft search "<query>" [--scope all|assets|tasks|topics|projects|digests|tags] [--limit 20] [--no-daemon] [--json]` directly from the terminal.

---

## 4. Multi-Board Infinite Spatial Canvas (`/tasks`), Canvas -> Build & Compact Checklist

`/tasks` retires fixed 4-column Kanban in favor of a dual-mode workspace controlled by `SegmentedPill`:

### Multi-Board Spatial Canvas (default)

Built on SQLite tables `canvas_nodes` and `canvas_edges` (Migration `008`), `SpatialCanvas` provides an Apple Freeform × Heptabase × Obsidian Canvas environment with full multi-board navigation (`?board=<boardId>`):

- **Multi-board selector & Topic auto-hydration (`v1.4.0`):** `CanvasBoardSelector` switches between `default`, every Topic (`topic:<id>` with color dot and module count), custom boards and inline new-board creation. Opening an empty Topic board—either from `CanvasBoardSelector` or via **Open in Spatial Canvas** in `TopicModuleWorkspace` / `TopicBentoCard` context menu (`/tasks?board=topic:<id>`)—automatically calls idempotent `POST /api/v1/canvas/boards/topic:<id>:hydrate-topic` to lay out the Topic frame, modules, tasks, linked assets, research digests and edges.
- **Navigation & instant capture:** Fine theme-adaptive dot-grid (`light`/`dark`/`sage`/`sand`); pan with Space+drag, middle-mouse drag or blank-canvas drag; zoom `35%–200%` with `Ctrl/⌘+Wheel` or floating `CanvasToolbar`; 1-click **Fit**; optional `16px` snap-to-grid; interactive bottom-left `CanvasMinimap`; **double-click blank canvas** to drop a ready-to-edit sticky `note` at snapped world coordinates (undoable); and **`⌘F` / `Ctrl+F`** (`CanvasSearchOverlay`) to filter nodes in real time and cycle (`↑`/`↓`/`Enter`) with smooth viewport pan and highlight.
- **6 node kinds:**
  - `frame`: Resizable Topic/Module grouping container rendered behind cards.
  - `task`: Durable `creator_tasks` card with completion checkbox, priority, status and 1-click Agent dispatch.
  - `asset`: Linked Vault media thumbnail + star badge.
  - `note`: Inline-editable warm paper sticky card.
  - `digest`: Structured Agent research digest preview card.
  - `topic`: Linked Topic overview card.
- **Edges, Tidy Layout & Canvas -> Build export (`v1.4.0`):** Drag from node edge ports to draw smooth SVG cubic-bezier connectors (`solid` or `dashed`); click an edge to delete it; multi-select via marquee box or Shift-click to batch-drag nodes with debounced `POST /api/v1/canvas/nodes:batch-layout` persistence. Click **Tidy Layout** (`:auto-layout`) in `CanvasToolbar` for deterministic non-overlapping arrangement (`48px` frame spacing, `108px` horizontal card gaps) with full `⌘Z` restore via `:batch-layout`. Open `CanvasExportMenu` in `CanvasToolbar` to **Copy Structured Markdown** (`:export-markdown`) or **Export to Build Project** (`:export-project`, creating a `build` blueprint linking every canvas asset `ref_id` into `project_assets` and opening `/build?project=<id>`).
- **Starter seed:** `POST /api/v1/vault/starter:seed?locale=zh-CN|en` populates the `default` board with 2 topic frames, linked tasks, asset cards, 1 research digest card and 4 smooth edges.

### Compact Checklist (1-click toggle)

Switch `SegmentedPill` to **Compact Checklist** whenever you want a focused linear list with inline quick-add, checkbox toggle, `TaskDetailModal` (with `@` mentions) and 1-click Agent dispatch. All existing `/api/v1/tasks`, `POST /api/v1/projects/{id}:sync-tasks` and `weft task list` workflows continue unchanged.

### Spatial Canvas HTTP, CLI & SSE API

| Surface | Behavior |
| --- | --- |
| `GET /api/v1/canvas/boards` | List spatial canvas boards (`{boards: [{board_id, node_count, edge_count, updated_at}]}`). |
| `GET /api/v1/canvas/boards/{boardId}` | Load `{board_id, nodes, edges}` for a board (default board ID: `default`). |
| `POST /api/v1/canvas/boards/{boardId}:auto-layout` | Deterministic non-overlapping tidy layout (`48px` frame spacing, `108px` card gap); emits `canvas.updated`; returns `200` `{board_id, nodes, edges, updated}`. |
| `POST /api/v1/canvas/boards/{boardId}:export-markdown` | Serialize frames, checklists, `@[Title](weft://asset/<ref_id>)`, digest quotes and edge relations; returns `200` `{board_id, title, markdown, node_count}`. |
| `POST /api/v1/canvas/boards/{boardId}:export-project` | Optional `{title?, stage?}`; create a `build` `CreatorProject`, link all board asset `ref_id`s into `project_assets`, emit `creator.project` and return `201` `{project, linked_asset_count, markdown}`. |
| `POST /api/v1/canvas/boards/{boardId}:hydrate-topic` | Body `{topic_id, locale?}`; idempotent Topic frame + module/task/asset/digest hydration; emits `canvas.updated`; returns `200` `{board_id, nodes, edges, created_count}`. |
| `POST /api/v1/canvas/nodes`, `PATCH/DELETE /api/v1/canvas/nodes/{id}` | Create, edit, resize, collapse, recolor or delete canvas nodes. |
| `POST /api/v1/canvas/nodes:batch-layout` | Persist batched `{board_id?, items: [{id, x?, y?, w?, h?, z_index?, collapsed?}]}` coordinates in one transaction, returning `{updated, nodes}`. |
| `POST /api/v1/canvas/edges`, `DELETE /api/v1/canvas/edges/{id}` | Create or remove node-to-node cubic-bezier connectors. |
| `weft canvas <boards\|show\|export-md>` | CLI parity supporting `--board <id>`, `--no-daemon` and `--json`. |
| SSE `canvas.updated` | Sequenced update on `GET /api/v1/events` keeping open Studio tabs synchronized (also subscribable in Dynamic Engine rules). |

---

## 5. Autonomous Scheduled Agent Research Watches

Weft runs a lightweight autonomous research daemon (`internal/research/`) inside `weft up` backed by `research_watches` and `research_digests` (Migration `008`).

### How a research watch runs

1. **Create a watch** from `TopicModuleWorkspace`, `TopicsPage`, `AssetInspector` (for URL/spark assets) or `QuickCreateModal` (`Alt+N`): configure target (`topic` or `asset`), one or more public URLs, keywords, research prompt, schedule (`manual`, `6h`, `daily` or `weekly`) and Agent (built-in BYOK, local ACP or paired `acp_remote` agent).
2. **60-second background scheduler (`scheduler.go`):** During `weft up`, a 60s ticker checks enabled due watches and dispatches them cleanly without blocking HTTP traffic, shutting down cleanly on exit. You can also click **Run Now** (`POST /api/v1/research/watches/{id}:run` with `{"force": true}`) at any time.
3. **SSRF-safe URL fetcher (`fetcher.go`):**
   - Permits `http://` and `https://` only.
   - Resolves target IPs before dialing and blocks loopback (`127.0.0.0/8`, `::1`), RFC1918 private networks, link-local / cloud metadata (`169.254.0.0/16`, `fe80::/10`), multicast and unspecified addresses.
   - Caps concurrency at `<= 2` URLs per watch, response body size at **`1 MiB`**, and per-request timeout at **`12s`**, extracting `<title>`, meta description, readable excerpt and key links.
4. **Synthesis, diffs & automatic Vault attachments (`runner.go`):**
   - Invokes the bound Agent (or produces an honest structured `offline_digest` when offline / no remote provider is configured).
   - Computes `diff_highlights` comparing new findings against the watch's prior digest.
   - Saves newly discovered sources as **deduplicated Vault assets** (by URL/SHA-256) automatically linked to the target Topic or Asset.
   - Persists the digest in `research_digests`, updates `last_run_at`, `next_run_at`, `last_status` and `unread_count`, and broadcasts SSE `research.digest`.
5. **Review & act in Studio:** Digest cards in `ResearchWatchPanel` render Markdown summary, diff highlights, clickable auto-attached Vault asset chips, **Mark Read** (`:mark-read`) and **Send to Spatial Canvas** (creating a `digest` node on `/tasks`).

### Research Watches HTTP & SSE API

| Surface | Behavior |
| --- | --- |
| `GET/POST /api/v1/research/watches` | List watches (`{watches, items}`) or create a topic/asset watch (`manual`, `6h`, `daily`, `weekly`). |
| `PATCH/DELETE /api/v1/research/watches/{id}` | Edit URLs, keywords, prompt, schedule, agent, `enabled` flag or delete watch (cascades digests). |
| `POST /api/v1/research/watches/{id}:run` | Execute watch immediately (`{"force": true}`), returning `{watch, digest, attached_assets}`. |
| `GET /api/v1/research/digests` | List structured research digests (`{digests, items, unread_total}`; filterable by `watch_id`, `target_kind`, `target_id`, `unread_only`, `limit`; each digest stores structured `sources: [{url, title, excerpt, status?, error?}]`). |
| `POST /api/v1/research/digests/{id}:mark-read` | Mark a digest read and return updated `{digest, watch}` with decremented `unread_count`. |
| `weft research <list\|add\|run\|digests>` | CLI parity (`--topic`, `--asset`, `--name`, `--url`, `--schedule`, `--force`, `--no-daemon`, `--json`). |
| SSE `research.digest` | Sequenced EventHub notification when a scheduled or manual run completes (also triggers `research.digest` Dynamic Engine rules such as `research-digest-to-canvas`). |

See also: [Tasks, topics and modules](tasks-and-topics.md) · [Remote ACP guide](remote-acp.md) · [CLI and MCP reference](cli-and-mcp.md) · [Spatial canvas spec](../openspec/specs/spatial-canvas/spec.md) · [Scheduled research spec](../openspec/specs/scheduled-research/spec.md)
