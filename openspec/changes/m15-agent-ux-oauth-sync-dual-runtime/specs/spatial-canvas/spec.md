## MODIFIED Requirements

### Requirement: Multi-board Infinite Spatial Canvas workspace and 1-click Compact Checklist

`/tasks` (`TasksPage`) SHALL default to **Spatial Canvas** (`SpatialCanvas`) synced with `?board=` (default `default`) and a 1-click `SegmentedPill` toggle to **Compact Checklist**. `SpatialCanvas` SHALL provide:

- `CanvasBoardSelector` (opaque macOS popover, zero native `<select>`) switching between `default`, every Topic (`topic:<id>`, auto-hydrating via `:hydrate-topic` when empty), existing custom boards and inline custom board creation
- a dot-grid background adapting cleanly across `light`, `dark`, `sage` and `sand`
- pan via Space+drag, middle-mouse drag or blank-canvas drag, zoom from `35%` to `200%` via `Ctrl/⌘+Wheel` or toolbar, `Fit` viewport reset, optional `16px` snap-to-grid and double-click on blank canvas to drop an inline-editable sticky `note` (undoable)
- six node kinds: `frame` (resizable container rendered behind cards), `task` (checkbox, priority, status, action to stage Agent dispatch for confirmation), `asset` (visual thumbnail and star badge), `note` (inline-editable paper sticky card), `digest` (research digest preview) and `topic` (linked topic overview)
- node edge ports to draw smooth SVG cubic-bezier arrow connectors (`canvas_edges`) removable on click, resize handles, multi-select box / Shift-click batch drag, bottom-left interactive `CanvasMinimap`, bottom-center floating `CanvasToolbar` (including reversible **Tidy Layout** `:auto-layout`, **Search** lens and `CanvasExportMenu` for Build Project / Markdown export)
- `⌘F` / `Ctrl+F` solid opaque `CanvasSearchOverlay` filtering nodes in real time with `↑`/`↓`/`Enter` viewport pan and highlight
- native right-click `ContextMenu` on blank canvas and nodes plus local undo/redo bridged to global `⌘Z`/`⇧⌘Z` via `weft:register-undo`

#### Scenario: Connect two nodes with a cubic-bezier edge and undo

- **WHEN** a creator drags from a `frame` or `task` port to a `digest` node and then presses `⌘Z`
- **THEN** the connector persists via `POST /api/v1/canvas/edges` and pressing `⌘Z` removes it cleanly through the global undo stack
