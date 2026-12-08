## ADDED Requirements

### Requirement: Multi-board Spatial Canvas, Topic auto-hydration and CLI parity

The Spatial Canvas SHALL support multiple boards (`default`, per-Topic `topic:<id>` and custom user boards) on top of Migration `008`:

- `POST /api/v1/canvas/boards/{boardId}:hydrate-topic` accepting `{"topic_id": string, "locale"?: string}` SHALL be idempotent: if `boardId` already has nodes, it returns HTTP `200` with `{board_id, nodes, edges, created_count: 0}`; if empty, it loads the Topic, its modules, tasks (`topic_id`), linked assets and latest topic research digests (`target_kind = 'topic' AND target_id = topic_id`), creates a Topic frame with tidy module/task/asset/digest cards and edges in SQLite, broadcasts `canvas.updated` and returns HTTP `200` `{board_id, nodes, edges, created_count}`.
- Studio `/tasks` (`TasksPage`) SHALL synchronize the active board with `?board=` (defaulting to `default`) and expose `CanvasBoardSelector` (opaque macOS popover, zero native `<select>`) listing `default`, every Topic (`topic:<id>`, auto-hydrating on selection when empty), custom boards from `GET /api/v1/canvas/boards` and inline custom board creation.
- The CLI SHALL expose `weft canvas <boards|show|export-md> [--board default] [--no-daemon] [--json]`.

#### Scenario: Open and auto-hydrate a Topic Spatial Canvas board

- **WHEN** a creator navigates to `/tasks?board=topic:<topicId>` or selects an unhydrated Topic in `CanvasBoardSelector`
- **THEN** Studio calls `POST /api/v1/canvas/boards/topic:<topicId>:hydrate-topic` and populates the board with the Topic frame, modules, tasks, assets, digests and edges without duplicating cards on subsequent opens

### Requirement: Deterministic tidy auto-layout, double-click sticky notes, `⌘F` node search and Canvas -> Build / Markdown export

The daemon SHALL expose three board transformation endpoints:

- `POST /api/v1/canvas/boards/{boardId}:auto-layout` SHALL compute a deterministic, non-overlapping layout arranging `frame` nodes in a balanced row/grid (`48px` spacing) and placing child/standalone cards with generous `108px` horizontal gaps so edge labels never clip, persist `(x, y, w, h, z_index)` atomically, broadcast `canvas.updated` and return HTTP `200` `{board_id, nodes, edges, updated}`.
- `POST /api/v1/canvas/boards/{boardId}:export-markdown` SHALL serialize frames, task checklists (preserving `@[Title](weft://...)`), asset links (`@[Title](weft://asset/<ref_id>)`), digest blockquotes, notes/topics and an edge relations section, returning HTTP `200` `{board_id, title, markdown, node_count}`.
- `POST /api/v1/canvas/boards/{boardId}:export-project` accepting optional `{"title"?: string, "stage"?: string}` SHALL reuse the board-to-Markdown helper to create a `CreatorProject` in `build` stage with a unique slug, link all board `asset` `ref_id`s into `project_assets`, broadcast `creator.project` and return HTTP `201` `{project, linked_asset_count, markdown}`.

In Studio:

- Double-clicking blank dot-grid canvas space SHALL create a ready-to-edit sticky `note` at snapped world coordinates and register an undo entry.
- Clicking **Tidy Layout** in `CanvasToolbar` SHALL snapshot prior positions, call `:auto-layout`, auto-fit the viewport and register a reversible undo action restoring prior positions via `:batch-layout`.
- Pressing `⌘F` / `Ctrl+F` on `/tasks` Spatial Canvas (or clicking the toolbar search button) SHALL open solid opaque `CanvasSearchOverlay` to filter nodes in real time and cycle (`↑`/`↓`/`Enter`) with smooth viewport pan and highlight.
- `CanvasExportMenu` in `CanvasToolbar` SHALL expose 1-click **Export to Build Project** (`:export-project` -> toast + navigate to `/build?project=<id>`) and **Copy Structured Markdown** (`:export-markdown`).

#### Scenario: Tidy layout with undo and export canvas to Build blueprint

- **WHEN** a creator clicks **Tidy Layout**, presses `⌘Z` to verify position restore, then triggers **Export to Build Project** from `CanvasExportMenu`
- **THEN** `:auto-layout` arranges nodes cleanly without overlap, `⌘Z` restores prior coordinates via `:batch-layout`, and `:export-project` returns HTTP `201` with a new Build project linking every canvas asset `ref_id` and opens `/build?project=<id>`
