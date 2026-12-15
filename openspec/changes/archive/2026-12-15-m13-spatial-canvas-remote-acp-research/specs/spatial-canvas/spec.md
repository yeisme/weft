## ADDED Requirements

### Requirement: Persistent spatial canvas nodes and edges (Migration 008)

Migration `008_m13_canvas_research_remote_acp.{up,down}.sql` SHALL define `canvas_nodes` and `canvas_edges` with matching down-migration rollback:

- `canvas_nodes(id, board_id DEFAULT 'default', kind CHECK('task','asset','note','topic','digest','frame'), ref_id, title, body_md, x, y, w DEFAULT 260, h DEFAULT 150, color, collapsed DEFAULT 0, z_index DEFAULT 1, meta_json DEFAULT '{}', created_at, updated_at)` indexed on `(board_id, z_index)`
- `canvas_edges(id, board_id DEFAULT 'default', source_node_id REFERENCES canvas_nodes(id) ON DELETE CASCADE, target_node_id REFERENCES canvas_nodes(id) ON DELETE CASCADE, label, style CHECK('solid','dashed'), color, created_at)` indexed on `(board_id)`

Starter workspace seeding (`POST /api/v1/vault/starter:seed?locale=zh-CN|en`) SHALL populate the `default` board with at least 2 topic frames, linked task cards, asset preview cards, 1 research digest card and 4 edges.

#### Scenario: Load seeded default spatial canvas board

- **WHEN** a client seeds a workspace and requests `GET /api/v1/canvas/boards/default`
- **THEN** the response returns HTTP `200` with non-empty `nodes` (spanning topic frames, tasks, assets and a research digest) and non-empty `edges`

### Requirement: Spatial canvas HTTP and SSE API

The daemon SHALL expose `GET /api/v1/canvas/boards`, `GET /api/v1/canvas/boards/{boardId}`, `POST/PATCH/DELETE /api/v1/canvas/nodes[/{id}]`, `POST /api/v1/canvas/nodes:batch-layout` and `POST/DELETE /api/v1/canvas/edges[/{id}]`. Every node or edge mutation SHALL broadcast `canvas.updated` over `GET /api/v1/events`.

#### Scenario: Persist multi-node drag positions in a single batch

- **WHEN** a creator drags multiple selected nodes on the canvas and releases the pointer
- **THEN** Studio sends a debounced `POST /api/v1/canvas/nodes:batch-layout` payload persisting updated coordinates and z-indices and broadcasts `canvas.updated`

### Requirement: Infinite Spatial Canvas workspace and 1-click Compact Checklist

`/tasks` (`TasksPage`) SHALL default to **Spatial Canvas** (`SpatialCanvas`) with a 1-click `SegmentedPill` toggle to **Compact Checklist** (retiring fixed 4-column Kanban). `SpatialCanvas` SHALL provide:

- a theme-adaptive dot-grid canvas across `light`, `dark`, `sage` and `sand`
- pan via Space+drag, middle-mouse drag or blank-canvas drag, zoom from `35%` to `200%` via `Ctrl/⌘+Wheel` or floating toolbar, `Fit` viewport action and optional `16px` snap-to-grid
- six node kinds (`frame`, `task`, `asset`, `note`, `digest`, `topic`) with resize handles, multi-select box / Shift-click batch drag and SVG cubic-bezier edge connectors created from node ports and removable on click
- bottom-left interactive `CanvasMinimap`, bottom-center floating `CanvasToolbar`, native right-click `ContextMenu` on blank canvas and nodes, and local undo/redo integrated with global `⌘Z`/`⇧⌘Z` via `weft:register-undo`

#### Scenario: Switch between Spatial Canvas and Compact Checklist

- **WHEN** a creator clicks **Compact Checklist** in `/tasks` and adds or checks off a task
- **THEN** the view switches immediately without losing board state, updates `creator_tasks`, and supports one-click Agent dispatch
