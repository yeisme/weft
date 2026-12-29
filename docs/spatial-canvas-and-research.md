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

In the library (`LibraryFilterPopover`) and in `/search` (`SearchFilterSheet`), **Filter** opens a sheet held at its button, which also counts the filters that are on. What lies below does not move.

### Native macOS right-click `ContextMenu`

A right click opens the same kind of menu everywhere. It stays inside the window and works from the keyboard:

- **Library:** Quick Look, open in its application or show in the Finder (desktop app), open the page, put in a folder, tag, rate, set the stage, copy, download, ask the Agent, put on the canvas, look at it regularly, take out of this folder, move to the trash. With several things ticked the menu acts on all of them.
- **The canvas:** on the board itself new notes, tasks, assets and groups where you clicked; on a card what can be done with it, among it handing a task to an Agent, connecting it with another card, folding a group, a colour and a mark.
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

### Insights: `studio_pulse` (`v1.4.0`)

`GET /api/v1/insights` adds an additive `studio_pulse` payload (`tasks_total`, `tasks_done`, `tasks_in_progress`, `canvas_boards`, `canvas_nodes`, `canvas_edges`, `research_watches_active`, `research_digests_total`, `research_unread`, `remote_acp_nodes`, `remote_acp_online`, `remote_acp_redactions`, `automation_runs_7d`). `InsightsPage` shows them among its figures and under what helped, each leading to the tasks, the topics or the part of the settings it is about.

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

- **While you type (`TopSearchCapsule`, `SpotlightPreviewPopover`):** the first hits (`limit=6`) stand under the field. `↓` goes into them, `Enter` opens `/search?q=...` with all of them. On a page with a search of its own the field searches that page.
- **All results (`/search`, `SearchPage`):** the kinds with their counts above, the hits as an index with the words you looked for marked, the chosen one beside it, what you searched before, and **Save as smart folder**.
- **CLI parity (`weft search`, `v1.4.0`):** Run `weft search "<query>" [--scope all|assets|tasks|topics|projects|digests|tags] [--limit 20] [--no-daemon] [--json]` directly from the terminal.

---

## 4. Multi-Board Infinite Spatial Canvas (`/tasks`), Canvas -> Build & Compact Checklist

The canvas is one of the five views of [Tasks](tasks-and-topics.md) (`/tasks?view=canvas`):

### Several boards

Each board has an address of its own (`?board=<boardId>`). Its cards and lines are kept in `canvas_nodes` and `canvas_edges` (migration `008`).

- **Boards.** The name at the head of the page opens the list: the main board (`default`), one for every topic (`topic:<id>`) and your own. The empty board of a topic fills itself: Studio calls the idempotent `POST /api/v1/canvas/boards/topic:<id>:hydrate-topic`, which lays out a group for the topic, its tasks, its assets, what was researched, and the lines between them.
- **What lies on it is the thing itself.** A picture lies there as a picture with its name under it, whole and in its proportions. A film, a song, a link or a file looks as it does in the library, and a screen of a prototype is that screen. A note is a piece of coloured paper. A task, a topic and a report are words under one line. A group is a ground under what belongs together.
- **Write where it stands.** Double-click the board for a note. A click on a note, or on the name of a task or a group, writes there. A `json` block in a note is drawn as the table, the figures or the pairs it holds.
- **Move and look.** Drag the board, use two fingers on a trackpad, or hold `Space`. `⌘` with the wheel, or two fingers apart on a trackpad or a touch screen, zooms from 20% to 200% around the pointer. In the corner are the zoom, a button for the whole board and a small map. From afar only the names are left to read. `⌘F` finds a card.
- **Choose.** A press on a card shows what it is in **Details**: a file has the panel of the library, a group lists what is in it. `Shift`-click, or a frame drawn with `Shift` held, chooses several. A bar then gives them a colour, lines them up, duplicates them or takes them off.
- **Keys.** `Tab` goes from card to card and stops at each once. The arrows move a card, with `Shift` four times as far. `Enter` opens a task, or writes on a note or a group. `M` opens the menu of the card.
- **Lines.** Draw from the dot at the edge of a card to another one, or choose **Connect to…** in its menu and press the other card. A press on a line chooses it; its cross or `Delete` removes it. What is said about a line stands over it and keeps off the cards.
- **Tidy up** lays everything out so that nothing overlaps (`:auto-layout`, 48 px between groups, 108 px between cards), or puts it to the grid, in rows, or in columns by kind and colour. `⌘Z` brings the old places back.
- **Fold a group** and its cards go into it. Lines to them end at the group until it is opened again.
- **Take it along.** Saved as a picture (SVG) a board looks like the board, carries its photos in itself and says plain words; the same picture can go into the library. **Copy as Markdown** (`:export-markdown`) and **Make a document** (`:export-project`) write the notes in full, the tasks with their boxes, the assets as links and what the lines say.
- **Prototypes.** `POST /api/v1/prototypes/{id}:sync-canvas` puts the screens in a row below everything that is there, in their proportions, with the ways between them as lines. Doing it again adds only the screens that are missing.
- **Starter seed:** `POST /api/v1/vault/starter:seed?locale=zh-CN|en` fills the `default` board with two groups, tasks, assets, one report and four lines.

### The same tasks as a list

Choose **List** in the **View** menu for one line per task, with a line to write new ones, a tick, the details at the right (with `@` mentions) and Agent dispatch. All existing `/api/v1/tasks`, `POST /api/v1/projects/{id}:sync-tasks` and `weft task list` workflows continue unchanged.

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
