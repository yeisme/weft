# Infinite spatial canvas

## Purpose

Provide an interactive spatial workspace on `/tasks` where creators arrange tasks, vault assets, topic frames, notes and autonomous research digests on an infinite dot-grid canvas with cubic-bezier connections, while keeping a 1-click Compact Checklist fallback backed by the same SQLite store.

## Requirements

### Requirement: Persistent spatial canvas nodes and edges (Migration 008)

Migration `008_m13_canvas_research_remote_acp.{up,down}.sql` SHALL define `canvas_nodes` and `canvas_edges` with matching down-migration rollback:

- `canvas_nodes(id, board_id DEFAULT 'default', kind CHECK('task','asset','note','topic','digest','frame'), ref_id, title, body_md, x, y, w DEFAULT 260, h DEFAULT 150, color, collapsed DEFAULT 0, z_index DEFAULT 1, meta_json DEFAULT '{}', created_at, updated_at)` indexed on `(board_id, z_index)`.
- `canvas_edges(id, board_id DEFAULT 'default', source_node_id REFERENCES canvas_nodes(id) ON DELETE CASCADE, target_node_id REFERENCES canvas_nodes(id) ON DELETE CASCADE, label, style CHECK('solid','dashed'), color, created_at)` indexed on `(board_id)`.

Starter workspace seeding (`POST /api/v1/vault/starter:seed?locale=zh-CN|en`) SHALL populate the `default` board with at least 2 topic frames, linked task cards, asset preview cards, 1 research digest card and 4 edges.

#### Scenario: Load seeded default spatial canvas board

- **WHEN** a client seeds a workspace and requests `GET /api/v1/canvas/boards/default`
- **THEN** the response returns HTTP `200` with non-empty `nodes` and non-empty `edges`

### Requirement: Spatial canvas HTTP and SSE API

The daemon SHALL expose:

- `GET /api/v1/canvas/boards` and `GET /api/v1/canvas/boards/{boardId}`
- `POST /api/v1/canvas/nodes`, `PATCH /api/v1/canvas/nodes/{id}`, `DELETE /api/v1/canvas/nodes/{id}`
- `POST /api/v1/canvas/nodes:batch-layout`
- `POST /api/v1/canvas/edges` and `DELETE /api/v1/canvas/edges/{id}`

Every mutation SHALL broadcast `canvas.updated` over `GET /api/v1/events`.

#### Scenario: Persist multi-node drag positions in a single batch

- **WHEN** a creator drags multiple selected nodes on the canvas and releases the pointer
- **THEN** Studio sends a debounced `POST /api/v1/canvas/nodes:batch-layout` payload persisting updated coordinates and z-indices and broadcasts `canvas.updated`

### Requirement: Infinite Spatial Canvas workspace and 1-click Compact Checklist

`/tasks` (`TasksPage`) SHALL default to **Spatial Canvas** (`SpatialCanvas`) with a 1-click `SegmentedPill` toggle to **Compact Checklist**. `SpatialCanvas` SHALL provide:

- a dot-grid background adapting cleanly across `light`, `dark`, `sage` and `sand`
- pan via Space+drag, middle-mouse drag or blank-canvas drag, zoom from `35%` to `200%` via `Ctrl/⌘+Wheel` or toolbar, `Fit` viewport reset and optional `16px` snap-to-grid
- six node kinds: `frame` (resizable container rendered behind cards), `task` (checkbox, priority, status, 1-click Agent dispatch), `asset` (visual thumbnail and star badge), `note` (inline-editable paper sticky card), `digest` (research digest preview) and `topic` (linked topic overview)
- node edge ports to draw smooth SVG cubic-bezier arrow connectors (`canvas_edges`) removable on click, resize handles, multi-select box / Shift-click batch drag, bottom-left interactive `CanvasMinimap`, bottom-center floating `CanvasToolbar`
- native right-click `ContextMenu` on blank canvas and nodes plus local undo/redo bridged to global `⌘Z`/`⇧⌘Z` via `weft:register-undo`

#### Scenario: Connect two nodes with a cubic-bezier edge and undo

- **WHEN** a creator drags from a `frame` or `task` port to a `digest` node and then presses `⌘Z`
- **THEN** the connector persists via `POST /api/v1/canvas/edges` and pressing `⌘Z` removes it cleanly through the global undo stack

See also: [Spatial canvas and research watches guide](../../../docs/spatial-canvas-and-research.md) · [M13 design](../../changes/m13-spatial-canvas-remote-acp-research/design.md)
