# Infinite spatial canvas

## Purpose

Provide an interactive spatial workspace on `/tasks` where creators arrange tasks, vault assets, topic frames, notes and autonomous research digests on an infinite dot-grid canvas with cubic-bezier connections, while keeping a 1-click Compact Checklist fallback backed by the same SQLite store.

## Requirements

### Requirement: Persistent spatial canvas nodes and edges (Migration 008)

Migration `008_m13_canvas_research_remote_acp.{up,down}.sql` SHALL define `canvas_nodes` and `canvas_edges` with matching down-migration rollback:

- `canvas_nodes(id, board_id DEFAULT 'default', kind CHECK('task','asset','note','topic','digest','frame','prototype'), ref_id, title, body_md, x, y, w DEFAULT 260, h DEFAULT 150, color, collapsed DEFAULT 0, z_index DEFAULT 1, meta_json DEFAULT '{}', created_at, updated_at)` indexed on `(board_id, z_index)` (extended with `prototype` in Migration `013`).
- `canvas_edges(id, board_id DEFAULT 'default', source_node_id REFERENCES canvas_nodes(id) ON DELETE CASCADE, target_node_id REFERENCES canvas_nodes(id) ON DELETE CASCADE, label, style CHECK('solid','dashed','flow'), color, created_at)` indexed on `(board_id)` (extended with `flow` in Migration `013`).

Starter workspace seeding (`POST /api/v1/vault/starter:seed?locale=zh-CN|en`) SHALL populate the `default` board with at least 2 topic frames, linked task cards, asset preview cards, 1 research digest card and 4 edges.

#### Scenario: Load seeded default spatial canvas board

- **WHEN** a client seeds a workspace and requests `GET /api/v1/canvas/boards/default`
- **THEN** the response returns HTTP `200` with non-empty `nodes` and non-empty `edges`

### Requirement: Spatial canvas HTTP, CLI and SSE API

The daemon SHALL expose:

- `GET /api/v1/canvas/boards` and `GET /api/v1/canvas/boards/{boardId}`
- `POST /api/v1/canvas/boards/{boardId}:auto-layout` (deterministic non-overlapping tidy arrangement with `48px` frame spacing and `108px` horizontal card gaps; returns `200` `{board_id, nodes, edges, updated}`)
- `POST /api/v1/canvas/boards/{boardId}:export-markdown` (structured board Markdown preserving frames, task checklists, `@[Title](weft://asset/<ref_id>)`, digest quotes and edge relations; returns `200` `{board_id, title, markdown, node_count}`)
- `POST /api/v1/canvas/boards/{boardId}:export-project` (optional `{title?, stage?}`; creates a `build` `CreatorProject`, links all board `asset` `ref_id`s into `project_assets`, broadcasts `creator.project` and returns `201` `{project, linked_asset_count, markdown}`)
- `POST /api/v1/canvas/boards/{boardId}:hydrate-topic` (body `{topic_id, locale?}`; idempotent: returns `{created_count: 0}` when the board already has nodes, or hydrates the Topic frame, modules, tasks, linked assets, research digests and edges and returns `200` `{board_id, nodes, edges, created_count}`)
- `POST /api/v1/canvas/nodes`, `PATCH /api/v1/canvas/nodes/{id}`, `DELETE /api/v1/canvas/nodes/{id}`
- `POST /api/v1/canvas/nodes:batch-layout`
- `POST /api/v1/canvas/edges` and `DELETE /api/v1/canvas/edges/{id}`

Every canvas mutation SHALL broadcast `canvas.updated` over `GET /api/v1/events`. The CLI SHALL expose `weft canvas <boards|show|export-md> [--board default] [--no-daemon] [--json]`.

#### Scenario: Persist multi-node drag positions in a single batch

- **WHEN** a creator drags multiple selected nodes on the canvas and releases the pointer
- **THEN** Studio sends a debounced `POST /api/v1/canvas/nodes:batch-layout` payload persisting updated coordinates and z-indices and broadcasts `canvas.updated`

#### Scenario: Tidy layout, export to Build and auto-hydrate a Topic board

- **WHEN** a client calls `POST /api/v1/canvas/boards/default:auto-layout`, `POST /api/v1/canvas/boards/default:export-markdown`, `POST /api/v1/canvas/boards/default:export-project` and `POST /api/v1/canvas/boards/topic:<topicId>:hydrate-topic`
- **THEN** `:auto-layout` returns HTTP `200` with `updated >= 1`, `:export-markdown` returns HTTP `200` with structured `markdown`, `:export-project` returns HTTP `201` with `project` and `linked_asset_count`, and `:hydrate-topic` returns HTTP `200` with populated `nodes` without duplicating cards on repeat calls

### Requirement: Multi-board Infinite Spatial Canvas workspace and 1-click Compact Checklist

`/tasks` (`TasksPage`) SHALL default to **Spatial Canvas** (`SpatialCanvas`) synced with `?board=` (default `default`) and a 1-click `SegmentedPill` toggle to **Compact Checklist**. `SpatialCanvas` SHALL provide:

- `CanvasBoardSelector` (opaque macOS popover, zero native `<select>`) switching between `default`, every Topic (`topic:<id>`, auto-hydrating via `:hydrate-topic` when empty), existing custom boards and inline custom board creation
- a dot-grid background adapting cleanly across `light`, `dark`, `sage` and `sand`
- pan via Space+drag, middle-mouse drag or blank-canvas drag, zoom from `35%` to `200%` via `Ctrl/⌘+Wheel` or toolbar, `Fit` viewport reset, optional `16px` snap-to-grid and double-click on blank canvas to drop an inline-editable sticky `note` (undoable)
- seven node kinds: `frame` (resizable container rendered behind cards), `task` (checkbox, priority, status, action to stage Agent dispatch for confirmation), `asset` (visual thumbnail and star badge), `note` (inline-editable paper sticky card), `digest` (research digest preview), `topic` (linked topic overview) and `prototype` (synced prototype screen card with device badge and direct link to `/prototypes/:id`, connected by `flow` edges via `POST /api/v1/prototypes/{id}:sync-canvas`)
- node edge ports to draw smooth SVG cubic-bezier arrow connectors (`canvas_edges`) removable on click, resize handles, multi-select box / Shift-click batch drag, bottom-left interactive `CanvasMinimap`, bottom-center floating `CanvasToolbar` (including reversible **Tidy Layout** `:auto-layout`, **Search** lens and `CanvasExportMenu` for Build Project / Markdown export)
- `⌘F` / `Ctrl+F` solid opaque `CanvasSearchOverlay` filtering nodes in real time with `↑`/`↓`/`Enter` viewport pan and highlight
- native right-click `ContextMenu` on blank canvas and nodes plus local undo/redo bridged to global `⌘Z`/`⇧⌘Z` via `weft:register-undo`

#### Scenario: Connect two nodes with a cubic-bezier edge and undo

- **WHEN** a creator drags from a `frame` or `task` port to a `digest` node and then presses `⌘Z`
- **THEN** the connector persists via `POST /api/v1/canvas/edges` and pressing `⌘Z` removes it cleanly through the global undo stack

See also: [Spatial canvas and research watches guide](../../../docs/spatial-canvas-and-research.md) · [M14 design](../../changes/m14-studio-flow-cli-automation-closure/design.md) · [M13 design](../../changes/m13-spatial-canvas-remote-acp-research/design.md)
