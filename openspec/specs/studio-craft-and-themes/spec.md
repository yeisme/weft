# Studio craft, themes, Markdown and pure-SVG insights

## Purpose

Deliver a responsive, low-saturation desktop workbench across four themes and two languages without heavy frontend dependencies, visual clutter or structural bloat.

## Requirements

### Requirement: Four curated low-saturation themes

Studio SHALL support four persisted themes via `data-theme`: `light` (Swiss Warm Paper), `dark` (Obsidian Darkroom), `sage` (Sage Paper: canvas `#f3f6f3`, rail `#ebf0eb`, surface `#fbfdfb`, ink `#17211b`, accent `#1f6f5c`) and `sand` (Warm Sand Archive: canvas `#f6f2ea`, rail `#eee8dc`, surface `#fdfbf7`, ink `#241e18`, accent `#9a5b25`). All four themes SHALL define `--chart-1..5` and `--syn-{keyword,string,number,comment,fn}` tokens meeting WCAG AA contrast and MUST avoid purple/neon gradients or left colored accent stripes on cards.

#### Scenario: Switch theme from TopQueryBar

- **WHEN** a creator opens the 4-swatch theme popover in `TopQueryBar` and selects `sage` or `sand`
- **THEN** `data-theme` updates immediately across surfaces, charts and Markdown syntax blocks and persists across reloads

### Requirement: Symmetrical disappearing edge-hover drawers and mutually exclusive direct Floating Agent bar

`LeftDrawerHost` and `RightDrawerHost` SHALL symmetrically support `pinned` (flush rail) and `collapsed` (full-width main canvas with zero fixed collapsed icon strip, leaving only a `6px` edge hover sensor and a centered `20px × 64px` vertical pill handle). Hovering either edge SHALL open a floating frosted-glass drawer (`232px` on left, `340px` on right) after `120ms` with a 1-click Pin button and retract it `260ms` after pointer leave, EXCEPT while an input inside the drawer is focused, a dropdown menu is open or an agent response is actively streaming.

`FloatingAgentBar` SHALL enforce strict mutual exclusion with the right AI drawer: whenever `(!inspectorCollapsed || rightDrawerPeeking) && inspectorTab === 'ai'`, `FloatingAgentBar` MUST NOT render. When rendered, it SHALL mount centered above the bottom canvas edge (`pointer-events-none` outer wrapper) as a translucent single-line direct-input capsule (`opacity-65 hover:opacity-90`) ready for immediate typing without a two-step expand modal, transitioning to a solid opaque surface (`bg-[var(--bg-surface)]`) on focus or input, and opening/peeking the right AI drawer on send (`Enter`). Both `FloatingAgentBar` and `AgentThreadView` SHALL wire identical upward `MarkdownMentionPopover` (`placement="top"`) pickers for `@` (assets, tasks, topics, modules, projects, tags) and `/` (built-in commands including direct `/canvas` sticky-note creation and `/research` quick-create, plus ACP skills). `AgentThreadView` SHALL embed `AgentSessionBar` (opaque popover session switcher, New Session, Delete Session) and offer a 1-click **Save to Canvas** button on every assistant message bubble (creating an undoable sticky `note` on board `default`).

#### Scenario: Keep hover-peek open while typing or streaming

- **WHEN** the left or right drawer is in `collapsed` mode, slides open on edge hover, and the creator focuses an input inside the drawer or an agent is streaming chunks
- **THEN** moving the pointer outside the drawer does not retract it until focus clears and streaming finishes

#### Scenario: Enforce mutual exclusion and direct send on FloatingAgentBar

- **WHEN** the right AI drawer is open or edge-peeking on the AI tab
- **THEN** `FloatingAgentBar` is not rendered
- **AND** when the right AI drawer is closed, typing directly into `FloatingAgentBar` with `@`/`/` and pressing `Enter` dispatches to the active agent and smoothly reveals the right AI drawer

### Requirement: Apple Photos continuous adaptive Library zoom and zero-shift downward filter popovers

`libraryZoom` (`weft-tile-size-px`) SHALL persist continuous `tileSizePx` in `[120, 420]` (default `236`) controlled by a continuous slider in `TopLibraryControls`, `⌘+`/`⌘-` and `Ctrl/⌘+Wheel` on `VirtualAssetGrid`. `VirtualAssetGrid` and `AssetTile` SHALL adapt columns, gap and density across three tiers: `< 168px` (Apple Photos compact contact sheet with `6–8px` gap, full-bleed thumbnails and hover-revealed title/actions), `168–290px` (standard 5-type living cards) and `> 290px` (hero gallery with expanded preview, excerpt and tag row).

Filter controls in Library (`LibraryFilterPopover`) and Search (`SearchFilterPopover`) SHALL open downward on solid opaque elevated surfaces (`z-[75]`–`z-[85]`) anchored beneath the Filter trigger with an active filter badge and 1-click Reset, causing `0px` vertical layout shift on the underlying content.

#### Scenario: Continuously zoom Library tiles and open filters without layout shift

- **WHEN** a creator drags the continuous zoom slider across `120–420px` and opens `LibraryFilterPopover`
- **THEN** the grid smoothly adapts across contact-sheet, living-card and hero-gallery densities and toggling filters shifts the grid by `0px`

### Requirement: Native macOS ContextMenu, `Alt+N` Quick-Create and global `⌘Z`/`⇧⌘Z` Undo/Redo

Studio SHALL provide:

- a reusable portaled `ContextMenu` (`document.body`, `z-[85]`, viewport-clamped, keyboard navigable, opaque surface) wired onto Library `AssetTile`, Spatial Canvas blank canvas and nodes, `TopicsPage` cards and `TagsPage`/`TagGalleryCard`
- a global `QuickCreateModal` triggered by `e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyN'` (macOS Option+N dead-key safe) plus direct creation shortcuts `Alt+Shift+T`, `Alt+Shift+P`, `Alt+Shift+U` and `Alt+Shift+B`
- a global `undoStore` (up to 30 reversible entries) listening on `window` for `CustomEvent('weft:register-undo', { detail: { label, undo, redo } })`, bound to `⌘Z`/`Ctrl+Z` and `⇧⌘Z`/`Ctrl+Shift+Z` (cleanly yielding when focus is inside `<input>`, `<textarea>` or `[contenteditable="true"]`), surfaced in `TopQueryBar` with Undo/Redo buttons and `UndoHistoryPopover`

#### Scenario: Open Quick-Create via macOS Option+N and undo a reversible action

- **WHEN** a creator presses Option+N (`e.code === 'KeyN'`) outside text inputs or triggers an undoable right-click action and presses `⌘Z`
- **THEN** `QuickCreateModal` opens without dead-key interference and `⌘Z` reverts the registered operation while updating `UndoHistoryPopover`

### Requirement: Hybrid live Markdown, readable `@[Title](weft://...)` mentions and 2-row Build chrome

`WeftMarkdown` and `LiveMarkdownEditor` SHALL parse, render and author:

- YAML frontmatter (`--- ... ---`) as a compact metadata badge bar
- interactive task checklists (`- [ ]` / `- [x]`) with `onToggleTask(lineIndex, nextChecked)` writeback and 2-way `POST /api/v1/projects/{id}:sync-tasks` integration in `ProjectEditor`
- `<details><summary>...</summary>...</details>` collapsible blocks and `:::note` / `:::tip` / `:::warn` semantic callouts
- readable multi-entity references `@[Title](weft://asset/<id>)`, `@[Title](weft://task/<id>)`, `@[Title](weft://topic/<id>)`, `@[Title](weft://module/<id>)` (100% backward-compatible with legacy bare `weft://asset/<id>`) and clickable inline `#tag` chips (never breaking `# Heading` syntax or hex colors like `#141413`)
- standalone asset references as horizontal visual preview cards, inline asset references with thumbnail + hover macOS Quick Look popover, and task/topic/module chips navigating to `/tasks` or `/topics`
- an editorial meta strip showing word/CJK character count, estimated reading time and heading outline navigation
- code blocks (`WeftMarkdownCodeBlock`) with optional line numbers, language badge, collapse toggle for long blocks and theme-adaptive `--syn-*` colors

`LiveMarkdownEditor` SHALL split Markdown along block boundaries so unfocused blocks render via `WeftMarkdown` and clicking any block switches that block into an auto-growing `<textarea>` returning to rendered preview on blur or `⌘/Ctrl+Enter`. Build SHALL default to `Live` mode alongside `Split`, `Source` and `Preview` via `SegmentedPill`, compress its top chrome from 5 rows to 2 compact rows (reclaiming `+130px` of writing height with a collapsible `ProjectAssetStrip` glass popover), and insert readable `@[Title](weft://asset/<id>)` tokens rather than bare ULIDs.

`MarkdownMentionPopover` (portaled to `document.body` and viewport-clamped) SHALL trigger on `@` (filtering All / Assets / Tasks / Topics / Modules / Tags) and line-start `/` (block insert commands) in Build editors, and on `@` inside `AssetInspector` creator notes.

#### Scenario: Author and live-preview a readable mention in Build

- **WHEN** a creator clicks a paragraph in `LiveMarkdownEditor`, types `@` and selects an asset from `MarkdownMentionPopover`, then presses `⌘Enter`
- **THEN** the editor inserts `@[Title](weft://asset/<id>)` (never a raw bare ULID) and immediately returns the block to live rendered preview with an asset chip and hover Quick Look

#### Scenario: Toggle a checklist item from Build live preview

- **WHEN** a creator clicks an unchecked `- [ ]` checkbox in `ProjectEditor` live or split preview
- **THEN** `onToggleTask` updates the corresponding source line to `- [x]` without reformatting unrelated Markdown lines

### Requirement: Primary workspace navigation for Search, Tasks and Topics

`LeftRail` (and its symmetrical edge-hover drawer `LeftDrawerHost`) SHALL expose primary entries for `/search` (directly beneath Workbench), `/tasks` (Spatial Canvas & Compact Checklist with open task count) and `/topics` (with active topic count) alongside existing creator flow routes, and `CommandPalette` (`⌘P`) SHALL jump directly to `/search`, `/tasks` and `/topics`. All pages SHALL reuse `PageFrame` (`bottomClearance`), `SegmentedPill`, `weft-glass-float` and `weft-card-interactive` across all four themes, with all floating popovers using solid opaque elevated surfaces at `z-[70]`–`z-[85]` and `<header>` at `relative z-20`.

The account capsule in LeftRail SHALL link to `/sync` in both pinned and peek modes.

#### Scenario: Navigate to account and sync from a peek

- **WHEN** a creator opens the collapsed left rail and activates the account capsule
- **THEN** Studio opens Account & Sync with the active user, workspace and runtime

### Requirement: Library Spacebar Quick Look, floating Batch Dock, full-window Finder drop and Similar Assets

Studio Library (`/library`) SHALL provide:

- macOS Spacebar Quick Look toggling `AssetLightbox` when an asset is selected outside editable inputs/buttons, plus `←`/`→` asset stepping and `1`–`5` quick star ratings inside `AssetLightbox`
- a floating `LibraryBatchDock` when `>= 2` assets are selected (cleanly offset above `FloatingAgentBar` when visible), offering count badge, opaque **Batch Tag** and **Batch Stage** popovers, **Batch Send to Spatial Canvas** (staggered cards via `createCanvasNode`), **Batch Delete** (with confirmation/undo notice) and **Clear Selection**
- a full-window Finder drag-and-drop overlay (`LibraryDropOverlay`) ingesting dropped files sequentially through the file-capture endpoint with query invalidation and summary toast
- `AssetSimilarSection` inside `AssetInspector` backed by `GET /api/v1/vault/assets/{id}/similar?limit=6`, rendering compact thumbnails with similarity % badges, localized reasons (`visual_phash`, `shared_tags`, `same_kind_palette`) and click-to-select navigation

#### Scenario: Inspect similar assets and act via Spacebar or Batch Dock

- **WHEN** a creator presses `Space` on a selected Library asset, inspects `AssetSimilarSection`, or multi-selects 3 assets in `LibraryBatchDock`
- **THEN** `AssetLightbox` opens immediately with `←`/`→` and `1`–`5` keyboard controls, `AssetInspector` displays scored visual/tag matches, and `LibraryBatchDock` executes batch tag, stage, canvas-send or delete actions without overlapping `FloatingAgentBar`

### Requirement: Tags Visual Gallery, Studio Pulse Bento and pure-SVG Insights charts

`TagsPage` SHALL default to a Visual Gallery view (`TagGalleryCard` displaying an adaptive 1–4 tile media/editorial collage, a `3px` dominant palette bar, `#tag`, pin star, tabular count and hover quick actions) with a toggle to a compact governance Table and sorting by usage or name. `InsightsPage` SHALL render `StudioPulseSection` at the top of `/insights` (4 click-through Bento cards for Spatial Canvas & Tasks -> `/tasks`, Scheduled Research Radar -> `/topics`, Remote ACP Security Shield -> `/ai` and Dynamic Engine 7-Day Runs -> `/ai` backed by `studio_pulse`), followed by zero-dependency pure-SVG charts (`InteractiveRingChart` with Media/Stage/Source switcher and click-to-filter, `StackedVelocityChart` 30-day trend with hover crosshair tooltip, and `TagCooccurrenceMatrix` clicking directly to `tag:a tag:b` Library search) plus custom `1.5px` stroke semantic icons from `WeftIcons.tsx`.

#### Scenario: Pivot from tag co-occurrence matrix to Library search

- **WHEN** a creator clicks a non-zero cell for tags `swiss` and `editorial` in `TagCooccurrenceMatrix`
- **THEN** Studio navigates to `/library` filtered by `tag:swiss tag:editorial`

### Requirement: Complete Chinese localization and structural invariants

Studio SHALL maintain 100% key parity between `zh-CN` and `en` dictionaries, render zero raw internal enum names (`live_llm`, `acp_stdio`, `read_only`, etc.) or English leaks in `zh-CN` UI (including built-in Smart Folders, built-in skills, monetization tiers and insights next actions), and satisfy repository structural guards:

- every non-test `.tsx` file under `studio/src/` `<= 400` lines
- `desktop/main.go <= 150` lines
- `0` native `<select>` elements in non-test `.tsx`
- `0` `allow-same-origin` directives in non-test source
- `0` absolute host home-path leaks in non-test source, scripts or documentation

#### Scenario: Audit Chinese mode and component bounds

- **WHEN** `npm run typecheck && npm test && npm run build` and `scripts/release-verify.sh` structural guards run
- **THEN** ZH/EN parity tests pass, all non-test `.tsx` files stay at or below 400 lines, and zero forbidden HTML controls, CSP directives or host paths are present

### Requirement: Single sidebar control and account capsule

Each sidebar header SHALL own exactly one pin/unpin action. TopQueryBar SHALL have no sidebar collapse controls. Peek SHALL retain pointer-leave retraction and the existing focus and streaming guards without an extra close ×. The bottom of LeftRail SHALL show UserSyncFooter in pinned and peek modes, with the active avatar or initial, display name, runtime, asset count, sync state, open-conflict count when positive and a separate shortcuts action.

#### Scenario: Dock a peek and open Account & Sync

- **WHEN** a creator hovers either collapsed edge and clicks its pin, then uses the left footer
- **THEN** the selected rail docks and the account capsule navigates to `/sync`
- **AND** the left and right keyboard toggles (⌘B and ⌘.) still work with the single header controls

### Requirement: Rich mention composer in both Agent surfaces

RichMentionComposer SHALL support asset, task, topic, module, project and tag attachments. Selecting an entity SHALL replace the typed trigger with a titled, removable visual pill and keep raw `weft://` syntax out of the input. The floating and drawer composers SHALL submit asset IDs and readable entity context with the instruction.

#### Scenario: Remove a reference while editing

- **WHEN** the creator selects an asset using `@` and types an instruction
- **THEN** the thumbnail or type icon and title appear in a pill alongside the plain editable instruction
- **AND** the pill can be removed via its button or by pressing Backspace on the empty input
