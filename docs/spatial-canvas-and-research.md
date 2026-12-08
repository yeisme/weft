# Spatial canvas, cross-entity search, macOS craft and autonomous research watches

Weft `v1.3.0` (M13) upgrades Studio's daily ergonomics across four connected workflows: symmetrical disappearing drawers and direct-input Agent chat, Apple Photos continuous zoom with zero-shift filters and dedicated `/search`, an Infinite Spatial Canvas on `/tasks` with 1-click Compact Checklist, and SSRF-safe Scheduled Autonomous Agent Research Watches.

## 1. Symmetrical edge-hover drawers & mutually exclusive Floating Agent Bar

### Disappearing left and right drawers (`LeftDrawerHost` & `RightDrawerHost`)

The legacy `60px` collapsed left icon rail is retired. Both sidebars now behave with exact symmetry:

- **Collapse (`⌘B` on left, collapse button on right):** The sidebar disappears 100%, giving `<main>` full horizontal width and leaving only a `6px` screen-edge hot zone with a centered `20px × 64px` pill handle.
- **Hover peek (`120ms` open / `260ms` close):** Moving the pointer to either edge slides out a floating frosted-glass drawer (`232px` left navigation with `/search`, `/tasks`, `/topics`; `340px` right Details/AI drawer) with a 1-click **Pin** button.
- **Focus & streaming lock:** Neither drawer retracts while an input is focused, a popover is open or an Agent reply is actively streaming.

### Strictly mutually exclusive direct-use `FloatingAgentBar` + dual `@`/`/`

- **One Agent composer at a time:** Whenever the right drawer is pinned or edge-peeking on the **AI** tab, `FloatingAgentBar` unmounts completely so two composers never compete.
- **Zero-click direct typing:** When the right AI drawer is hidden, `FloatingAgentBar` floats centered above the bottom edge as a subtle translucent single-line capsule (`opacity-65`, rising on hover). Click or press `⌘J` / `⌘/` to type immediately—no intermediate expand modal—and the capsule transitions cleanly to a solid opaque surface.
- **Shared `@` and `/` popovers on BOTH composers:** Typing `@` in either `FloatingAgentBar` or the right drawer's `AgentThreadView` opens the upward `MarkdownMentionPopover` across Assets, Tasks, Topics, Modules, Projects and Tags; typing `/` opens built-in commands (`/summarize`, `/tag`, `/translate`, `/research`, `/new-task`, `/new-topic`, `/undo`) plus installed ACP skills. Pressing `Enter` dispatches to the active agent and smoothly opens/peeks the right AI drawer to stream the reply.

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

---

## 4. Infinite Spatial Canvas (`/tasks`) & 1-click Compact Checklist

`/tasks` retires fixed 4-column Kanban in favor of a dual-mode workspace controlled by `SegmentedPill`:

### Spatial Canvas (default)

Built on SQLite tables `canvas_nodes` and `canvas_edges` (Migration `008`), `SpatialCanvas` provides an Apple Freeform × Heptabase × Obsidian Canvas environment:

- **Navigation:** Fine theme-adaptive dot-grid (`light`/`dark`/`sage`/`sand`); pan with Space+drag, middle-mouse drag or blank-canvas drag; zoom `35%–200%` with `Ctrl/⌘+Wheel` or floating `CanvasToolbar`; 1-click **Fit**; optional `16px` snap-to-grid; interactive bottom-left `CanvasMinimap`.
- **6 node kinds:**
  - `frame`: Resizable Topic/Module grouping container rendered behind cards.
  - `task`: Durable `creator_tasks` card with completion checkbox, priority, status and 1-click Agent dispatch.
  - `asset`: Linked Vault media thumbnail + star badge.
  - `note`: Inline-editable warm paper sticky card.
  - `digest`: Structured Agent research digest preview card.
  - `topic`: Linked Topic overview card.
- **Edges & layout persistence:** Drag from node edge ports to draw smooth SVG cubic-bezier connectors (`solid` or `dashed`); click an edge to delete it; multi-select via marquee box or Shift-click to batch-drag nodes with debounced `POST /api/v1/canvas/nodes:batch-layout` persistence and local + global `⌘Z`/`⇧⌘Z` undo/redo.
- **Starter seed:** `POST /api/v1/vault/starter:seed?locale=zh-CN|en` populates the `default` board with 2 topic frames, linked tasks, asset cards, 1 research digest card and 4 smooth edges.

### Compact Checklist (1-click toggle)

Switch `SegmentedPill` to **Compact Checklist** whenever you want a focused linear list with inline quick-add, checkbox toggle, `TaskDetailModal` (with `@` mentions) and 1-click Agent dispatch. All existing `/api/v1/tasks`, `POST /api/v1/projects/{id}:sync-tasks` and `weft task list` workflows continue unchanged.

### Spatial Canvas HTTP & SSE API

| Surface | Behavior |
| --- | --- |
| `GET /api/v1/canvas/boards` | List spatial canvas boards (`{boards: [{board_id, node_count, edge_count, updated_at}]}`). |
| `GET /api/v1/canvas/boards/{boardId}` | Load `{board_id, nodes, edges}` for a board (default board ID: `default`). |
| `POST /api/v1/canvas/nodes`, `PATCH/DELETE /api/v1/canvas/nodes/{id}` | Create, edit, resize, collapse, recolor or delete canvas nodes. |
| `POST /api/v1/canvas/nodes:batch-layout` | Persist batched `{board_id?, items: [{id, x?, y?, w?, h?, z_index?, collapsed?}]}` coordinates in one transaction, returning `{updated, nodes}`. |
| `POST /api/v1/canvas/edges`, `DELETE /api/v1/canvas/edges/{id}` | Create or remove node-to-node cubic-bezier connectors. |
| SSE `canvas.updated` | Sequenced update on `GET /api/v1/events` keeping open Studio tabs synchronized. |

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
| SSE `research.digest` | Sequenced EventHub notification when a scheduled or manual run completes. |

See also: [Tasks, topics and modules](tasks-and-topics.md) · [Remote ACP guide](remote-acp.md) · [Spatial canvas spec](../openspec/specs/spatial-canvas/spec.md) · [Scheduled research spec](../openspec/specs/scheduled-research/spec.md)
