# Studio craft, themes, Markdown and pure-SVG insights

## Purpose

Deliver a responsive, low-saturation desktop and phone workbench across curated themes and two languages without heavy frontend dependencies, visual clutter or structural bloat. Each requirement states one behaviour so later milestones can modify exactly the contract they change.

## Requirements

### Requirement: Curated low-saturation theme set

Studio SHALL support a curated set of persisted themes selected through the `data-theme` attribute and stored under `weft-studio-theme`: `light` (Swiss Warm Paper), `dark` (Obsidian Darkroom), `sage` (Sage Paper) and `sand` (Warm Sand Archive). Every theme SHALL define the full semantic token set, including `--chart-1..5` and `--syn-{keyword,string,number,comment,fn}` with WCAG AA contrast on `--bg-surface`, and MUST NOT use purple or neon gradients or left coloured accent stripes on cards.

#### Scenario: Switch theme from TopQueryBar

- **WHEN** a creator opens the theme popover in `TopQueryBar` and selects `sage` or `sand`
- **THEN** `data-theme` updates immediately across surfaces, charts and Markdown syntax blocks and persists across reloads

#### Scenario: Restore a legacy theme value

- **WHEN** `weft-studio-theme` holds the legacy value `darkroom` or a value Studio does not know
- **THEN** Studio loads `dark` for `darkroom` and falls back to `light` for any unknown value

### Requirement: Symmetrical disappearing edge-hover drawers

`LeftDrawerHost` and `RightDrawerHost` SHALL support `pinned` (flush rail) and `collapsed` (full-width main canvas without a fixed icon strip) modes. A collapsed side SHALL keep only a thin edge hover sensor and a centered vertical pill handle (a `6px` sensor and a `20px × 64px` handle on the left). Hovering an edge SHALL open a floating drawer (`232px` left, `360px` right) after `120ms` with a 1-click Pin button and SHALL retract it `260ms` after the pointer leaves.

#### Scenario: Keep hover-peek open while typing or streaming

- **WHEN** the left or right drawer is in `collapsed` mode, slides open on edge hover, and the creator focuses an input inside the drawer or an agent is streaming chunks
- **THEN** moving the pointer outside the drawer does not retract it until focus clears and streaming finishes

### Requirement: Mutually exclusive direct Floating Agent bar

`FloatingAgentBar` MUST NOT render whenever `(!inspectorCollapsed || rightDrawerPeeking) && inspectorTab === 'ai'`. When rendered it SHALL mount centered above the bottom canvas edge as a translucent single-line direct-input capsule (`opacity-65 hover:opacity-90`) that accepts typing without a two-step expand, SHALL switch to an opaque `bg-[var(--bg-surface)]` surface on focus or input, and SHALL open or peek the right AI drawer when the creator presses `Enter`.

#### Scenario: Enforce mutual exclusion and direct send on FloatingAgentBar

- **WHEN** the right AI drawer is open or edge-peeking on the AI tab
- **THEN** `FloatingAgentBar` is not rendered
- **AND** when the right AI drawer is closed, typing directly into `FloatingAgentBar` with `@`/`/` and pressing `Enter` dispatches to the active agent and smoothly reveals the right AI drawer

### Requirement: Agent pickers, session bar and Save to Canvas

`FloatingAgentBar` and `AgentThreadView` SHALL wire identical upward `MarkdownMentionPopover` pickers (`placement="top"`) for `@` (assets, tasks, topics, modules, projects and tags) and `/` (built-in commands, including `/canvas` sticky notes and `/research` quick-create, plus ACP skills). `AgentThreadView` SHALL embed `AgentSessionBar` with a session switcher, New Session and Delete Session, and SHALL offer a 1-click Save to Canvas action on every assistant message.

#### Scenario: Save an assistant reply to the canvas

- **WHEN** a creator clicks Save to Canvas on an assistant message in `AgentThreadView`
- **THEN** an undoable sticky `note` holding the reply is created on canvas board `default`

### Requirement: Continuous adaptive Library zoom

`libraryZoom` (`weft-tile-size-px`) SHALL persist a continuous `tileSizePx` in `[120, 420]` (default `236`) controlled by a continuous slider in `TopLibraryControls`, `⌘+`/`⌘-` and `Ctrl/⌘+Wheel` on `VirtualAssetGrid`. The grid SHALL adapt columns, gap and density across three tiers: below `168px` a compact contact sheet with full-bleed thumbnails and hover-revealed titles, `168–290px` standard living cards, and above `290px` a hero gallery with expanded previews.

#### Scenario: Continuously zoom Library tiles

- **WHEN** a creator drags the continuous zoom slider from `140px` to `340px`
- **THEN** `library-virtual-canvas` moves from `data-tile-density="compact"` to `"hero"` and from `data-card-scale="sm"` to `"lg"` without a page reload

### Requirement: Zero-shift downward filter popovers

Filter controls in Library (`LibraryFilterPopover`) and Search (`SearchFilterPopover`) SHALL open downward on solid opaque elevated surfaces between `z-[75]` and `z-[85]`, anchored beneath the Filter trigger, SHALL show an active-filter badge and a 1-click Reset, and MUST cause `0px` vertical layout shift in the underlying grid or results.

#### Scenario: Open filters without layout shift

- **WHEN** a creator toggles the Library Filter trigger
- **THEN** `library-filter-popover` opens on `bg-[var(--bg-surface)]` at `z-[80]`, no inline filter strip is rendered and the grid shifts by `0px`

### Requirement: Portaled native ContextMenu

Studio SHALL provide a reusable `ContextMenu` portaled to `document.body` at `z-[85]`, clamped to the viewport, keyboard navigable and painted on an opaque surface, wired onto Library `AssetTile`, Spatial Canvas blank canvas and nodes, `TopicsPage` cards, LeftRail folders and smart folders, and `TagsPage`/`TagGalleryCard`.

#### Scenario: Open a context menu near the viewport edge

- **WHEN** a creator right-clicks an asset tile close to the right edge of the window
- **THEN** the menu opens fully inside the viewport on an opaque surface
- **AND** arrow keys move between items and `Escape` closes the menu

### Requirement: Option+N Quick-Create

A global `QuickCreateModal` SHALL open on `e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyN'` so the macOS Option+N dead key never inserts a character, and `Alt+Shift+T`, `Alt+Shift+P`, `Alt+Shift+U` and `Alt+Shift+B` SHALL open the matching direct creation flows. These shortcuts MUST NOT fire while focus is inside an editable field or while the vault is read-only.

#### Scenario: Open Quick-Create with Option+N

- **WHEN** a creator presses Option+N (`e.code === 'KeyN'`) outside text inputs
- **THEN** `QuickCreateModal` opens without inserting a dead-key character

### Requirement: Global undo stack and history popover

Studio SHALL keep a session `undoStore` that listens on `window` for `CustomEvent('weft:register-undo', { detail: { label, undo, redo } })`, SHALL bind `⌘Z`/`Ctrl+Z` and `⇧⌘Z`/`Ctrl+Shift+Z` while yielding inside `<input>`, `<textarea>` and `[contenteditable="true"]`, and SHALL surface Undo, Redo and `UndoHistoryPopover` in `TopQueryBar`. Stack size and coalescing follow the session Undo stack requirement of `audio-mobile-markdown-undo`.

#### Scenario: Undo a registered action with ⌘Z

- **WHEN** a creator stars an asset through the right-click `ContextMenu` and presses `⌘Z` outside text inputs
- **THEN** the registered undo callback runs and `UndoHistoryPopover` lists the action as redoable

### Requirement: Structured Markdown blocks

`WeftMarkdown` and `LiveMarkdownEditor` SHALL render YAML frontmatter as a compact metadata badge bar, interactive task checklists with `onToggleTask(lineIndex, nextChecked)` writeback and `POST /api/v1/projects/{id}:sync-tasks` integration, `<details>` blocks, `:::note`/`:::tip`/`:::warn` callouts, and `WeftMarkdownCodeBlock` code blocks with optional line numbers, a language badge, a collapse toggle for long blocks and theme-adaptive `--syn-*` colours.

#### Scenario: Toggle a checklist item from Build live preview

- **WHEN** a creator clicks an unchecked `- [ ]` checkbox in `ProjectEditor` live or split preview
- **THEN** `onToggleTask` updates the corresponding source line to `- [x]` without reformatting unrelated Markdown lines

### Requirement: Readable entity references and tag chips

Markdown SHALL author and render readable references `@[Title](weft://asset|task|topic|module/<id>)` while staying compatible with bare `weft://asset/<id>`, SHALL render standalone asset references as preview cards and inline ones as thumbnail chips with a hover Quick Look, SHALL route task, topic and module chips to `/tasks` or `/topics`, and SHALL render inline `#tag` chips that MUST NOT capture `# Heading` syntax or hex colours such as `#141413`.

#### Scenario: Keep headings and hex colours out of tag chips

- **WHEN** a document contains `# Heading`, the colour `#141413` and the tag `#暖纸排版`
- **THEN** only `#暖纸排版` renders as a clickable tag chip
- **AND** the heading and the colour stay plain text

### Requirement: Block-level live Markdown editor

`LiveMarkdownEditor` SHALL split Markdown along block boundaries so unfocused blocks render through `WeftMarkdown`, and clicking a block SHALL switch only that block into an auto-growing `<textarea>` that returns to rendered preview on blur or `⌘/Ctrl+Enter`. References inserted while editing MUST use readable `@[Title](weft://asset/<id>)` tokens rather than bare ULIDs.

#### Scenario: Author and live-preview a readable mention in Build

- **WHEN** a creator clicks a paragraph in `LiveMarkdownEditor`, types `@` and selects an asset from `MarkdownMentionPopover`, then presses `⌘Enter`
- **THEN** the editor inserts `@[Title](weft://asset/<id>)` (never a raw bare ULID) and immediately returns the block to live rendered preview with an asset chip and hover Quick Look

### Requirement: Build header chrome and editor modes

Build SHALL default to `Live` mode alongside `Split`, `Source` and `Preview` through a `SegmentedPill`, SHALL compress its header into two compact rows (`build-header-row-1` for project, title, stage and save actions; `build-header-row-2` for language, history, linked assets, mode and format controls), and SHALL keep the format bar collapsed and linked assets inside a floating glass popover until requested.

#### Scenario: Open a project in Live mode

- **WHEN** a creator opens `/build/<id>`
- **THEN** `live-markdown-editor` renders with `build-header-row-1` and `build-header-row-2`, no `<aside>` element and no `markdown-format-bar`
- **AND** `build-linked-assets-trigger` opens `build-linked-assets-popover`

### Requirement: Markdown mention and slash triggers

`MarkdownMentionPopover`, portaled to `document.body` and clamped to the viewport, SHALL open on `@` (filtering All, Assets, Tasks, Topics, Modules and Tags) and on a line-start `/` (block insert commands) in Build editors, and on `@` inside `AssetInspector` creator notes.

#### Scenario: Mention a task from a Build block

- **WHEN** a creator types `@校验` inside an active live block
- **THEN** `markdown-mention-popover` opens in `mention` mode and lists the matching task
- **AND** choosing it inserts `@[校验双语翻译](weft://task/tsk_demo_1)`

### Requirement: Editorial meta strip

Rendered Markdown in Preview and Split SHALL show an editorial meta strip with the word or CJK character count, an estimated reading time, task progress when checklists exist, an outline toggle when two or more headings exist, and copy actions for plain text and Markdown.

#### Scenario: Read document statistics in Preview

- **WHEN** a document with three headings is shown in Preview
- **THEN** `weft-md-meta-strip` shows the count and reading time
- **AND** `weft-md-toc-toggle` reveals `weft-md-toc` with the three headings

### Requirement: Primary workspace navigation for Search, Tasks and Topics

`LeftRail` (and its edge-hover drawer `LeftDrawerHost`) SHALL expose primary entries for `/search` (directly beneath Workbench), `/tasks` (with the open task count) and `/topics` (with the active topic count) alongside the creator flow routes, and `CommandPalette` (`⌘P`) SHALL jump directly to `/search`, `/tasks` and `/topics`.

The account capsule in LeftRail SHALL link to `/sync` in both pinned and peek modes.

#### Scenario: Navigate to account and sync from a peek

- **WHEN** a creator opens the collapsed left rail and activates the account capsule
- **THEN** Studio opens Account & Sync with the active user, workspace and runtime

### Requirement: Shared page frame and floating surface layering

All routed pages SHALL reuse `PageFrame` (with `bottomClearance`), `SegmentedPill`, `weft-glass-float` and `weft-card-interactive` across all themes. Floating popovers SHALL use solid opaque elevated surfaces between `z-[70]` and `z-[85]`, and each page `<header>` SHALL sit at `relative z-20` so popovers never fall behind page chrome.

#### Scenario: Clear the floating docks at the bottom of a page

- **WHEN** `/tags`, `/tasks` or `/topics` renders its page body
- **THEN** `tags-page-body`, `tasks-page-body` and `topics-page-body` carry `pb-24` so the last row stays above the floating docks

### Requirement: Spacebar Quick Look lightbox

With a Library asset selected and focus outside editable inputs and buttons, `Space` SHALL toggle `AssetLightbox`, which SHALL support `←`/`→` stepping, `1`–`5` star ratings with `0` clearing the rating, `i` to toggle its inspector rail and `Esc` to close.

#### Scenario: Step and rate inside Quick Look

- **WHEN** a creator presses `Space` on a selected asset, then `→` and `4`
- **THEN** `asset-lightbox` shows the next asset and stores a rating of four stars for it

### Requirement: Floating Batch Dock

When two or more assets are selected and the vault is writable, `LibraryBatchDock` SHALL float above the canvas, offset above `FloatingAgentBar` when it is visible, with a count badge, opaque Batch Tag and Batch Stage popovers, Batch Send to Spatial Canvas (staggered cards via `createCanvasNode`), Batch Delete with confirmation and undo, and Clear Selection.

#### Scenario: Tag three selected assets

- **WHEN** a creator selects three assets and applies a tag from `batch-dock-tag-popover`
- **THEN** all three assets carry the tag and the change can be undone with `⌘Z`

### Requirement: Full-window Finder drop

Dragging files from the operating system over the Library SHALL show a full-window `LibraryDropOverlay`, and dropping them SHALL ingest the files sequentially through the file-capture endpoint, invalidate the asset queries and report a summary toast.

#### Scenario: Drop files onto the window

- **WHEN** a creator drops three image files anywhere over the Library window
- **THEN** the overlay closes, the three files are captured one after another and a toast summarises the result

### Requirement: Similar Assets in the inspector

`AssetInspector` SHALL include `AssetSimilarSection` backed by `GET /api/v1/vault/assets/{id}/similar?limit=6`, rendering compact thumbnails with similarity percentage badges, localized reasons (`visual_phash`, `shared_tags`, `same_kind_palette`) and click-to-select navigation.

#### Scenario: Jump to a similar asset

- **WHEN** the inspector lists similar assets and the creator clicks one
- **THEN** the selection moves to that asset and its reason is shown in the active language instead of the raw enum

### Requirement: Tags visual gallery

`TagsPage` SHALL default to a Visual Gallery of `TagGalleryCard`s (an adaptive 1–4 tile collage, a `3px` dominant palette bar, `#tag`, a pin star, a tabular count and hover quick actions) with a toggle to a compact governance table and sorting by usage or name.

#### Scenario: Switch tags to the governance table

- **WHEN** a creator clicks `tags-view-table` on `/tags`
- **THEN** the governance table replaces `tags-gallery-grid` with the same tags and counts

### Requirement: Studio Pulse Bento

`InsightsPage` SHALL open with `StudioPulseSection`, four click-through Bento cards backed by `studio_pulse` for Spatial Canvas and Tasks (`/tasks`), Scheduled Research Radar (`/topics`), Remote ACP Security Shield (`/ai`) and Dynamic Engine 7-day runs (`/ai`).

#### Scenario: Open the canvas from the pulse

- **WHEN** a creator clicks `pulse-card-canvas` on `/insights`
- **THEN** Studio navigates to `/tasks`

### Requirement: Pure-SVG Insights charts

Insights charts SHALL be zero-dependency SVG: `InteractiveRingChart` with Media, Stage and Source modes and click-to-filter, `StackedVelocityChart` for the 30-day trend with a hover crosshair tooltip, and `TagCooccurrenceMatrix` whose non-zero cells open a `tag:a tag:b` Library search, all using `1.5px` stroke icons from `WeftIcons.tsx`.

#### Scenario: Pivot from tag co-occurrence matrix to Library search

- **WHEN** a creator clicks a non-zero cell for tags `swiss` and `editorial` in `TagCooccurrenceMatrix`
- **THEN** Studio navigates to `/library` filtered by `tag:swiss tag:editorial`

### Requirement: Complete Chinese localization

Studio SHALL keep 100% key parity between the `zh-CN` and `en` dictionaries and SHALL render zero raw internal enum names (such as `live_llm`, `acp_stdio` or `read_only`) or English leaks in `zh-CN` UI, including built-in Smart Folders, built-in skills, monetization tiers and Insights next actions.

#### Scenario: Browse Studio in Chinese

- **WHEN** a creator switches Studio to `zh-CN` and opens Library, AI and Insights
- **THEN** smart folders, skills, tiers and next actions read in Chinese with no raw enum names

### Requirement: Repository structural invariants

The repository SHALL keep every non-test `.tsx` file under `studio/src/` at or below 400 lines, `desktop/main.go` at or below 150 lines, zero native `<select>` elements in non-test `.tsx`, zero `allow-same-origin` directives in non-test source and zero absolute host home-path leaks in non-test source, scripts or documentation.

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
