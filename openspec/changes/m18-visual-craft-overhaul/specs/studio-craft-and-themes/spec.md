## MODIFIED Requirements

### Requirement: Curated low-saturation theme set

Studio SHALL support five persisted themes selected through the `data-theme` attribute and stored under `weft-studio-theme`: `light` (Warm Paper), `dark` (Obsidian Dark), `sage` (Sage Paper), `sand` (Warm Sand) and `midnight` (Midnight Slate, a deep slate-blue dark theme). Every theme SHALL define the complete M18 semantic token set and MUST NOT use purple or neon gradients, left coloured accent stripes on cards or the Tailwind default blue `#2563eb`.

#### Scenario: Switch theme from TopQueryBar

- **WHEN** a creator opens the theme popover in `TopQueryBar` and selects `sage` or `sand`
- **THEN** `data-theme` updates immediately across surfaces, charts and Markdown syntax blocks and persists across reloads
- **AND** the popover shows one live preview card per theme instead of a colour dot

#### Scenario: Restore a legacy theme value

- **WHEN** `weft-studio-theme` holds the legacy value `darkroom` or a value Studio does not know
- **THEN** Studio loads `dark` for `darkroom` and falls back to `light` for any unknown value

#### Scenario: Switch to Midnight

- **WHEN** a creator chooses `theme-option-midnight`
- **THEN** `document.documentElement.dataset.theme` becomes `midnight`, `meta[name=theme-color]` follows `--bg-canvas` and the choice survives a reload

### Requirement: Symmetrical disappearing edge-hover drawers

`LeftDrawerHost` and `RightDrawerHost` SHALL support `pinned` and `collapsed` modes, and both collapsed sides SHALL keep an identical `6px` hover sensor and a `20px × 64px` centered pill handle. A pointer within `24px` of a collapsed edge SHALL widen that handle to `24px` and raise its contrast without enlarging the hit area. Hovering an edge SHALL open a floating drawer (`232px` left, `360px` right) after `120ms` with a 1-click Pin button and SHALL retract it `260ms` after the pointer leaves.

#### Scenario: Keep hover-peek open while typing or streaming

- **WHEN** the left or right drawer is in `collapsed` mode, slides open on edge hover, and the creator focuses an input inside the drawer or an agent is streaming chunks
- **THEN** moving the pointer outside the drawer does not retract it until focus clears and streaming finishes

#### Scenario: Glow the handle near an edge

- **WHEN** the pointer moves within `24px` of a collapsed edge without entering the sensor
- **THEN** the handle widens to `24px` and brightens while the content under the pointer stays clickable
- **AND** hovering the handle for `400ms` shows a Tooltip with `⌘B` on the left or `⌘.` on the right

### Requirement: Mutually exclusive direct Floating Agent bar

`FloatingAgentBar` MUST NOT render whenever `(!inspectorCollapsed || rightDrawerPeeking) && inspectorTab === 'ai'`. When rendered it SHALL use the `DynamicPill` shell centered above the bottom canvas edge as a translucent single-line direct-input capsule (`opacity-65 hover:opacity-90`), SHALL switch to an opaque `bg-[var(--bg-surface)]` surface on focus or input, and SHALL open or peek the right AI drawer when the creator presses `Enter`.

#### Scenario: Enforce mutual exclusion and direct send on FloatingAgentBar

- **WHEN** the right AI drawer is open or edge-peeking on the AI tab
- **THEN** `FloatingAgentBar` is not rendered
- **AND** when the right AI drawer is closed, typing directly into `FloatingAgentBar` with `@`/`/` and pressing `Enter` dispatches to the active agent and smoothly reveals the right AI drawer

#### Scenario: Attach the current context to a prompt

- **WHEN** a track is playing and the creator focuses `FloatingAgentBar` on `/music`
- **THEN** one dismissible context chip names the track inside the capsule and is sent with the instruction

### Requirement: Build header chrome and editor modes

Build SHALL default to `Live` mode with `Split`, `Source` and `Preview` one click away and SHALL render one `48px` header row (`build-header-row-1`) with the project switcher and stage, the mode switch, save state, history and an overflow menu. Language, typography, linked assets, sync tasks, export and the format bar toggle SHALL stay mounted and fold into the overflow menu by width. Inside the shell the row SHALL fill the top bar slot so `/build` shows one bar.

#### Scenario: Open a project in Live mode

- **WHEN** a creator opens `/build/<id>`
- **THEN** `live-markdown-editor` renders under the single `build-header-row-1`, with no `build-header-row-2`, no `<aside>` element and no `markdown-format-bar`
- **AND** `build-linked-assets-trigger` opens `build-linked-assets-popover`

#### Scenario: Keep editor modes one click away

- **WHEN** a creator opens the mode control in the header row
- **THEN** `build-mode-split`, `build-mode-edit` and `build-mode-preview` are reachable in one click and the choice applies immediately

### Requirement: Shared page frame and floating surface layering

All routed pages SHALL reuse `PageFrame` (with `bottomClearance`), `SegmentedPill`, `weft-glass-float` and `weft-card-interactive`, and every floating layer SHALL follow one named scale: header `20`, canvas toolbar `25`, edge sensors `30`, peek drawers `40`, batch dock `45`, phone tab bar `50`, mini-player `55`, agent bar `60`, Quick Look `65`, phone drawer `70`, sheets `72`, modal `75`, popovers `80` to `82`, toasts and context menus `85`. Popovers SHALL use opaque elevated surfaces.

#### Scenario: Clear the floating docks at the bottom of a page

- **WHEN** `/tags`, `/tasks` or `/topics` renders its page body
- **THEN** `tags-page-body`, `tasks-page-body` and `topics-page-body` carry `pb-24` so the last row stays above the floating docks

#### Scenario: Keep Quick Look above the floating docks

- **WHEN** a track is playing and a creator opens `asset-lightbox` on desktop
- **THEN** the lightbox, its filmstrip and its rating dock paint above `floating-mini-player` and `floating-agent-bar`

### Requirement: Repository structural invariants

The repository SHALL keep every non-test `.tsx` file under `studio/src/` at or below 400 lines (and every file touched by M18 at or below 360), `desktop/main.go` at or below 150 lines, zero native `<select>`, zero `allow-same-origin`, zero absolute host home paths, zero `#2563eb`-family literals in non-test `.ts`/`.tsx`, and a Vitest gate that parses all five theme blocks in `studio/src/index.css` and enforces the WCAG thresholds.

#### Scenario: Audit Chinese mode and component bounds

- **WHEN** `npm run typecheck && npm test && npm run build` and `scripts/release-verify.sh` structural guards run
- **THEN** ZH/EN parity tests pass, all non-test `.tsx` files stay at or below 400 lines, and zero forbidden HTML controls, CSP directives or host paths are present

#### Scenario: Reject a low-contrast or hard-coded colour

- **WHEN** a change sets `--ink-3` below 4.5:1 on any surface in any theme or adds `#2563eb` to a non-test component
- **THEN** the contrast gate or the release structural guard fails and names the theme, token pair or file

## ADDED Requirements

### Requirement: Semantic token ladder and WCAG contrast gate

Every theme SHALL define the surface ladder `--bg-shell`, `--bg-rail`, `--bg-canvas`, `--bg-surface` and `--bg-elevated`, the glass pair, `--ink`, `--ink-2`, `--ink-3`, `--accent`/`--accent-fg`, `--signal`/`--signal-fg`, `--star`, `--ok`, `--danger`, an opaque `--focus-ring`, `--line-control`, and chart, syntax and code-stage tokens. Text pairs MUST reach 4.5:1 and focus rings, control borders and chart marks MUST reach 3:1 on canvas, surface and elevated.

#### Scenario: Read body text on every surface

- **WHEN** the contrast gate evaluates `--ink`, `--ink-2` and `--ink-3` on `--bg-canvas`, `--bg-surface` and `--bg-elevated` in all five themes
- **THEN** every pair is at least 4.5:1, including the worst case under the theme's paper grain

#### Scenario: See a focus ring on every surface

- **WHEN** a keyboard user tabs onto a button, a card or a chip in any theme
- **THEN** a `2px` `--focus-ring` outline at least 3:1 against the surrounding surface is visible

### Requirement: Top chrome budget

On every desktop route the top chrome SHALL be one bar no taller than `52px` (target `48px`) with three zones — context, search and actions — and at most one filled control. Read-only and undo notices SHALL appear as an inline pill or a toast instead of stacking extra bars, and Build SHALL place its header in the same bar. Below `768px` the top bar SHALL stay `56px` high with `44px` targets.

#### Scenario: Measure the chrome on Build

- **WHEN** `/build/<id>` renders at `1440×900`
- **THEN** exactly one bar of at most `52px` sits above the document
- **AND** when the project has no cover banner, the document title starts within `112px` of the stage top

#### Scenario: Show the read-only notice without a second bar

- **WHEN** the daemon reports `readonly_mode`
- **THEN** a read-only pill appears inside the top bar and the page body does not move down

### Requirement: Motion tiers and reduced motion

Interactive motion SHALL use four tiers — micro `120ms`, popover `180ms`, drawer `260ms` and sheet `320ms` — with `--ease-spring` for entrances and exits at 70% of the entrance duration. Under `prefers-reduced-motion: reduce` Studio MUST replace translation, scaling, rotation, spectrum and vinyl motion with an opacity change of at most `120ms` or a static state.

#### Scenario: Open a popover with reduced motion

- **WHEN** reduced motion is requested and a creator opens the theme popover
- **THEN** the popover appears with an opacity change of at most `120ms` and no translation or scale

### Requirement: Paper grain surfaces

Surfaces opted in with `.weft-paper` SHALL show a zero-asset inline SVG `feTurbulence` grain tile whose strength is baked per theme into `--grain-url` (opacity `0.026` to `0.045`). The grain MUST be a static background without fixed attachment or animation, MUST NOT be nested inside another `.weft-paper`, MUST NOT intercept pointer events and MUST be removed for print and `forced-colors: active`.

#### Scenario: Scroll a grained page

- **WHEN** a creator scrolls `/library` on a paper surface
- **THEN** the grain stays a static background with no per-frame repaint and text contrast stays at or above 4.5:1

### Requirement: Dynamic pill dock stack

Bottom capsules — `FloatingAgentBar`, `LibraryBatchDock`, `FloatingMiniPlayer` and the phone tab bar — SHALL share the `DynamicPill` shell and one stack so none overlap: the agent bar rests lowest, the batch dock sits `8px` above it, and the mini-player keeps its own right-hand column or collapses to a `52px` artwork island when the stage is narrower than `1180px` while the batch dock is visible.

#### Scenario: Select assets while music plays on a narrow window

- **WHEN** a track is playing, the stage is `1024px` wide and a creator selects two assets
- **THEN** `library-batch-dock` appears above `floating-agent-bar` and `floating-mini-player` collapses to its artwork island instead of overlapping the dock

### Requirement: Craft primitives

Studio SHALL provide `Skeleton`, `Tooltip`, `EmptyState` and `DynamicPill` in `studio/src/components/ui/`. Content regions at least `64px` tall SHALL show `Skeleton` instead of loading text, icon-only buttons SHALL expose an accessible name and a `Tooltip` (with `<kbd>` keys when a shortcut exists), and empty collections SHALL use `EmptyState` with one primary action.

#### Scenario: Load the Library

- **WHEN** `/library` waits for its first page of assets
- **THEN** shimmer `Skeleton` tiles in the current density replace the `Loading…` text and stop animating under reduced motion

#### Scenario: Hover an icon button

- **WHEN** a creator hovers the Agent button in the top bar for `500ms` or focuses it with the keyboard
- **THEN** a Tooltip names the action and shows its shortcut as keycaps
