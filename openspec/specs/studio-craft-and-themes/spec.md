# Studio craft, themes, Markdown and pure-SVG insights

## Purpose

Deliver a responsive, low-saturation desktop workbench across four themes and two languages without heavy frontend dependencies, visual clutter or structural bloat.

## Requirements

### Requirement: Four curated low-saturation themes

Studio SHALL support four persisted themes via `data-theme`: `light` (Swiss Warm Paper), `dark` (Obsidian Darkroom), `sage` (Sage Paper: canvas `#f3f6f3`, rail `#ebf0eb`, surface `#fbfdfb`, ink `#17211b`, accent `#1f6f5c`) and `sand` (Warm Sand Archive: canvas `#f6f2ea`, rail `#eee8dc`, surface `#fdfbf7`, ink `#241e18`, accent `#9a5b25`). All four themes SHALL define `--chart-1..5` and `--syn-{keyword,string,number,comment,fn}` tokens meeting WCAG AA contrast and MUST avoid purple/neon gradients or left colored accent stripes on cards.

#### Scenario: Switch theme from TopQueryBar

- **WHEN** a creator opens the 4-swatch theme popover in `TopQueryBar` and selects `sage` or `sand`
- **THEN** `data-theme` updates immediately across surfaces, charts and Markdown syntax blocks and persists across reloads

### Requirement: Right edge hover-peek drawer and bottom floating Agent bar

`RightDrawerHost` SHALL support `pinned` (flush right rail with Details and AI tabs) and `collapsed` (full-width main canvas with a `6px` right-edge hover sensor and a centered `20px × 64px` vertical handle showing active agent status). Hovering the edge SHALL open a floating `weft-glass` preview drawer (`340px`) after `120ms` and retract it `260ms` after pointer leave, EXCEPT while an input inside the drawer is focused, a dropdown menu is open or an agent response is actively streaming. `FloatingAgentBar` SHALL mount centered above the bottom canvas edge (`pointer-events-none` outer wrapper), expand on click or `⌘J` / `⌘/`, display the active selection context pill, provide `@` asset and `/` skill pickers plus an Agent switcher, and stream output into the right Agent drawer via SSE.

#### Scenario: Keep hover-peek open while typing or streaming

- **WHEN** the right drawer is in `collapsed` mode, slides open on edge hover, and the creator focuses the reply box or an agent is streaming chunks
- **THEN** moving the pointer outside the drawer does not retract it until focus clears and streaming finishes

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

### Requirement: Primary workspace navigation for Tasks and Topics

`LeftRail` (and `60px` `LeftRailCollapsed`) SHALL expose primary entries for `/tasks` (with open task count) and `/topics` (with active topic count) alongside existing creator flow routes, and `CommandPalette` (`⌘P`) SHALL jump directly to `/tasks` and `/topics`. All new pages SHALL reuse `PageFrame` (`bottomClearance`), `SegmentedPill`, `weft-glass-float` and `weft-card-interactive` across all four themes.

### Requirement: Tags Visual Gallery and pure-SVG Insights charts

`TagsPage` SHALL default to a Visual Gallery view (`TagGalleryCard` displaying an adaptive 1–4 tile media/editorial collage, a `3px` dominant palette bar, `#tag`, pin star, tabular count and hover quick actions) with a toggle to a compact governance Table and sorting by usage or name. `InsightsPage` SHALL render zero-dependency pure-SVG charts (`InteractiveRingChart` with Media/Stage/Source switcher and click-to-filter, `StackedVelocityChart` 30-day trend with hover crosshair tooltip, and `TagCooccurrenceMatrix` clicking directly to `tag:a tag:b` Library search) plus custom `1.5px` stroke semantic icons from `WeftIcons.tsx`.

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
