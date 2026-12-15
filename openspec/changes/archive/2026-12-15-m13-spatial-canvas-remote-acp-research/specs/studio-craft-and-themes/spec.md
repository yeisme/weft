## MODIFIED Requirements

### Requirement: Symmetrical disappearing left and right edge-hover drawers and mutually exclusive direct Floating Agent Bar

Studio SHALL remove the fixed `60px` `LeftRailCollapsed` icon strip and provide symmetrical disappearing left (`LeftDrawerHost`) and right (`RightDrawerHost`) edge-hover drawers:

- When collapsed (`⌘B` on left, collapse button on right), the sidebar disappears 100% so `<main>` spans full width, leaving only a `6px` edge hover sensor and a vertically centered `20px × 64px` pill handle.
- Hovering either edge slides out a floating frosted-glass drawer (`120ms` open delay, `260ms` retract delay) with a 1-click Pin button and focus/dropdown/streaming lock so typing or active streams never retract the drawer.
- `LeftRail` SHALL include a dedicated `/search` navigation item directly beneath Workbench.

`FloatingAgentBar` SHALL enforce strict mutual exclusion with the right AI drawer: whenever `(!inspectorCollapsed || rightDrawerPeeking) && inspectorTab === 'ai'`, `FloatingAgentBar` MUST NOT render. When rendered, it SHALL appear as a translucent centered single-line direct-input capsule (`opacity-65 hover:opacity-90`) ready for immediate typing (no two-step expand modal), transitioning to a solid opaque surface (`bg-[var(--bg-surface)]`) on focus or input. Both `FloatingAgentBar` and `AgentThreadView` SHALL wire identical upward `MarkdownMentionPopover` (`placement="top"`) pickers for `@` (assets, tasks, topics, modules, projects, tags) and `/` (built-in commands and ACP skills).

#### Scenario: Mutual exclusion when opening or peeking the right AI drawer

- **WHEN** a creator opens or edge-peeks the right drawer on the AI tab
- **THEN** `FloatingAgentBar` unmounts cleanly so only one Agent composer is visible on screen

#### Scenario: Direct-input send from FloatingAgentBar with `@` and `/`

- **WHEN** the right AI drawer is closed and a creator clicks `FloatingAgentBar`, types `@` or `/` to insert context or a skill and presses `Enter`
- **THEN** `FloatingAgentBar` transitions to a solid opaque surface during input, dispatches the prompt to the active Agent session and smoothly opens/peeks the right AI drawer to stream the reply

## ADDED Requirements

### Requirement: Apple Photos continuous adaptive Library zoom and zero-shift downward filter popovers

`libraryZoom` (`weft-tile-size-px`) SHALL persist a continuous `tileSizePx` value in `[120, 420]` (default `236`) controlled by a continuous slider in `TopLibraryControls`, `⌘+`/`⌘-` and `Ctrl/⌘+Wheel` on `VirtualAssetGrid`. `VirtualAssetGrid` and `AssetTile` SHALL adapt columns, gap and density across three breakpoints:

- `< 168px`: compact contact sheet (`6–8px` gap, full-bleed thumbnails, title and quick actions revealed on hover)
- `168–290px`: standard living cards across 5 media types
- `> 290px`: hero gallery with expanded preview, excerpt and tag row

Filter controls in Library (`LibraryFilterPopover`) and Search (`SearchFilterPopover`) SHALL open downward on solid opaque surfaces (`z-[75]`–`z-[85]`) anchored under the Filter trigger with an active-count badge and 1-click Reset, causing `0px` vertical layout shift on the underlying grid or results.

#### Scenario: Resize Library grid continuously and toggle filters without shifting the grid

- **WHEN** a creator drags the continuous zoom slider from `140px` to `340px` and toggles the Library Filter popover
- **THEN** the grid smoothly transitions from contact sheet to hero gallery cards and opening the filter popover shifts the grid by `0px`

### Requirement: Native macOS ContextMenu, `Alt+N` Quick-Create and global `⌘Z`/`⇧⌘Z` Undo/Redo

Studio SHALL provide:

- a reusable portaled `ContextMenu` (`document.body`, `z-[85]`, viewport-clamped, keyboard navigable) wired onto Library `AssetTile`, Spatial Canvas blank canvas and nodes, `TopicsPage` cards and `TagsPage`/`TagGalleryCard`
- a global `QuickCreateModal` triggered by `e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyN'` (macOS Option+N dead-key safe) plus direct shortcuts `Alt+Shift+T`, `Alt+Shift+P`, `Alt+Shift+U` and `Alt+Shift+B`
- a global `undoStore` (up to 30 entries) listening to `window` `CustomEvent('weft:register-undo', { detail: { label, undo, redo } })`, bound to `⌘Z`/`Ctrl+Z` and `⇧⌘Z`/`Ctrl+Shift+Z` (yielding cleanly when focus is inside `<input>`, `<textarea>` or `[contenteditable="true"]`), surfaced in `TopQueryBar` with Undo/Redo buttons and `UndoHistoryPopover`

#### Scenario: Trigger `Alt+N` on macOS and undo an asset action via `⌘Z`

- **WHEN** a creator presses Option+N (`e.code === 'KeyN'`) outside text inputs or stars an asset via right-click `ContextMenu` and presses `⌘Z`
- **THEN** `QuickCreateModal` opens reliably without inserting a dead-key tilde, and `⌘Z` invokes the registered undo callback and updates `UndoHistoryPopover`
