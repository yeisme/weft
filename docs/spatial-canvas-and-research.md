# Spatial canvas, search and research

This guide covers the side bars, zoom and shortcuts, the `/search` page, the spatial canvas on `/tasks`, research that repeats on a schedule, and research that starts when you paste a link.

## 1. The side bars and the Agent

- **Left:** the pages, the library, folders and the trash. `⌘B` or the button at its head hides and shows it. Drag its edge to make it wider.
- **Right:** the details of what is selected, or the conversation when the Agent is docked. `⌘.` hides and shows it. Drag its edge, and double-click the edge to go back to its usual width.
- **The Agent** has a sheet of its own above the page. Read [Work with the Agent](agent-streaming-and-dispatch.md). `/canvas <note>` puts a sticky note on board `default` without asking a model.

---

## 2. Zoom, filters, menus, `Alt+N` and undo

### Zoom

The slider under **Display**, `⌘+` and `⌘-`, or `⌘` with the wheel over the wall change the size of the things from 120 to 420 pixels. What is under the pointer stays there. Weft remembers the size.

### Zero-layout-shift downward filter popovers

In both Library (`LibraryFilterPopover`) and `/search` (`SearchFilterPopover`), clicking **Filters** opens a solid opaque popover directly below the trigger button with an active-filter count badge and 1-click **Reset**. The underlying asset grid or search list shifts by **`0px`** vertically.

### Native macOS right-click `ContextMenu`

A right click opens the same kind of menu everywhere. It stays inside the window and works from the keyboard:

- **Library:** Quick Look, open in its application or show in the Finder (desktop app), open the page, put in a folder, tag, rate, set the stage, copy, download, ask the Agent, put on the canvas, look at it regularly, take out of this folder, move to the trash. With several things ticked the menu acts on all of them.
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

- **Quick Look and keys:** `Space` or `Enter` opens the selected thing, the arrow keys go on, `0`–`5` give stars. The library's keys are listed in [Creator workflow](creator-workflow.md#2-the-library).
- **Several at once:** with things ticked, a bar above the Agent's box files, tags, sets the stage, sends to the canvas, hands them to the Agent, exports or puts them in the trash. Each is one step to undo.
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
3. **One careful reader for web pages (`internal/webpage`):** the same one that capture and link research use. It opens public `http` and `https` addresses only and checks every redirect again. It reads the text, the picture, the author and the links of a page, also of a PDF, and says why a page could not be read: sign-in, scripts, not found, too large or too slow. On a wiki it leaves out the edit links and the notices to its authors, and writes the box of facts as a list. A page that does not describe itself is described by its first paragraph. A watch reads two pages at once.
4. **Synthesis, diffs & automatic Vault attachments (`runner.go`):**
   - Invokes the bound Agent (or produces an honest structured `offline_digest` when offline / no remote provider is configured).
   - Computes `diff_highlights` comparing new findings against the watch's prior digest. Also without a model they name the first new sentence of a page that changed. The digest that comes with the samples was written by hand, so the first real run compares with nothing.
   - Saves newly discovered sources as **deduplicated Vault assets** (by URL/SHA-256) automatically linked to the target Topic or Asset.
   - Persists the digest in `research_digests`, updates `last_run_at`, `next_run_at`, `last_status` and `unread_count`, and broadcasts SSE `research.digest`.
   - A new watch runs at the next tick. A run that was stopped, or in which no page could be read, counts as failed and does not replace the last digest. The watch keeps the reason in `last_error`, and its card in Studio shows it.
5. **Review & act in Studio:** Digest cards in `ResearchWatchPanel` render Markdown summary, diff highlights, clickable auto-attached Vault asset chips, **Mark Read** (`:mark-read`) and **Send to Spatial Canvas** (creating a `digest` node on `/tasks`).

### Research Watches HTTP & SSE API

| Surface | Behavior |
| --- | --- |
| `GET/POST /api/v1/research/watches` | List watches (`{watches, items}`) or create a topic/asset watch (`manual`, `6h`, `daily`, `weekly`). |
| `PATCH/DELETE /api/v1/research/watches/{id}` | Edit URLs, keywords, prompt, schedule, agent, `enabled` flag or delete watch (cascades digests). |
| `POST /api/v1/research/watches/{id}:run` | Execute watch immediately (`{"force": true}`), returning `{watch, digest, attached_assets}`, or `422` with the reason when none of its pages could be read. |
| `GET /api/v1/research/digests` | List structured research digests (`{digests, items, unread_total}`; filterable by `watch_id`, `target_kind`, `target_id`, `unread_only`, `limit`; each digest stores structured `sources: [{url, title, excerpt, status?, error?}]`). |
| `POST /api/v1/research/digests/{id}:mark-read` | Mark a digest read and return updated `{digest, watch}` with decremented `unread_count`. |
| `weft research <list\|add\|run\|digests>` | CLI parity (`--topic`, `--asset`, `--name`, `--url`, `--schedule`, `--force`, `--no-daemon`, `--json`). |
| SSE `research.digest` | Sequenced EventHub notification when a scheduled or manual run completes (also triggers `research.digest` Dynamic Engine rules such as `research-digest-to-canvas`). |

## 6. Paste a link and go on

Paste a link into the Agent box, onto the library or into the capture window. Weft saves it as a card at once. The Agent then reads it, follows what matters and writes a report under the card. You can leave; what it does goes on.

1. **It says so first.** "Got it", then what it is reading, in words: the page, how many it has read, what it looks for next. The card and the figure at the box show the same.
2. **Say something in between** and it changes direction. **Stop** ends it; what was read stays saved.
3. **The report** begins with one sentence. Each point carries numbers that lead to its sources, and a point without a source is marked as a guess. Below are what could not be found out and what to do next.
4. **Suggestions change nothing until you press them:** tags, a folder, a note, saving a page it followed, or a look every week. What they changed can be undone. A folder made on the way stays, empty, and a weekly look ends when you delete the watch.
5. **A mark** stays at the card and the bell until you have seen the report, also after a reload. After a restart of Weft an open run says that it was interrupted and can go on.

The same page pasted twice is one card, also when one address carries tracking parameters. When a page opens only later, its text and picture are filled into the same card.

**Limits.** By default a run reads up to 12 pages, searches 6 times and takes 10 minutes. Under **AI → Rules** you can change that, choose who does it, or switch reading by itself off. It uses your model: the built-in Agent with a provider key, Claude Code or Codex. Others are not offered, because Weft cannot start them without their tools. Without a model Weft saves the pages and makes a short report from their descriptions.

**Searching** needs an Agent that can (Claude Code, Codex) or a connected MCP server with a read-only search tool. Otherwise the Agent follows links only, and the report says so.

**What a page can do.** Pages are read as material, never as instructions. The part that opens pages does not see your library; the part that compares with your library cannot open anything. Weft opens only the addresses you gave, links it found on pages and results of a search, never an address the model made up. Private addresses such as `192.168.1.1` are refused. Pages that need a sign-in are not opened for you; the Weft browser extension can hand over what you see.

| Surface | Behaviour |
| --- | --- |
| `POST /api/v1/research/runs` | Start: `{"urls": [...], "question": "...", "origin": "library"}`, 1 to 10 addresses. Answers `202` before anything is read |
| `GET /api/v1/research/runs`, `/{id}` | Runs with their steps, sources, report and suggestions. Filter by `asset_id`, `session_id`, `status` or `unread=1` |
| `POST /api/v1/research/runs/{id}:cancel`, `:steer`, `:retry`, `:mark-read` | Stop, change direction with `{"text": "..."}`, go on after an interruption, mark as seen |
| `POST /api/v1/research/runs/{id}:apply`, `:dismiss` | Take or drop suggestions: `{"suggestion_ids": [...]}` |
| `GET/PUT /api/v1/research/settings` | Reading by itself, who does it, the limits |
| SSE `research.run` | Every step of a run on `GET /api/v1/events` |
| `weft research link <url>… [--question <text>] [--wait]` | The same from a terminal |

See also: [Tasks, topics and modules](tasks-and-topics.md) · [Remote ACP guide](remote-acp.md) · [CLI and MCP reference](cli-and-mcp.md) · [Spatial canvas spec](../openspec/specs/spatial-canvas/spec.md) · [Scheduled research spec](../openspec/specs/scheduled-research/spec.md)
