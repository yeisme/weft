# Visual Craft System Specification

## Purpose

Defines the five-theme Editorial Atelier surface ladder, token contracts, layout invariants, and visual craft requirements introduced in M18 and locked by M21 executable tests.

## Requirements


### Requirement: M18-01 Five-level surface ladder and paper grain

Every theme SHALL render shell, rail, canvas, surface and elevated as five distinct surface tokens, with a `1px` specular top edge on glass and floating surfaces and the theme's paper grain on opted-in paper surfaces. Light themes MUST order relative luminance shell < rail < canvas < surface ≤ elevated, and dark themes MUST order shell < canvas < rail < surface < elevated.

#### Scenario: Compare surface levels

- **WHEN** the contrast gate reads the five surface tokens of each theme from `studio/src/index.css`
- **THEN** their relative luminance follows the required order for every theme

### Requirement: M18-02 Zen top bar and Display options

`TopQueryBar` SHALL group its controls into three zones — context title, a centered search capsule of at most `480px`, and actions — with no bordered icon buttons. On `/library` view mode, density presets and sort SHALL move into a `Display` popover while the Filter trigger and a borderless zoom slider stay inline, and Undo, Theme, Capture and Agent SHALL stay in the bar.

#### Scenario: Change the view mode from Display

- **WHEN** a creator clicks `top-display-btn` on `/library` and chooses Grid
- **THEN** `top-display-popover` opens on an opaque surface at `z-[80]` and the grid switches to Grid, persisted in `weft-library-view`
- **AND** `toggle-filter-strip` and `library-zoom-slider` remain directly in `top-query-bar`

### Requirement: M18-03 Pinned Spaces grid in LeftRail

LeftRail SHALL open with a 2×2 grid of pinned space tiles — All, Music, Build and Tasks, reusing the existing navigation labels — each at least `64px` tall with an icon, a tabular count and a calm hue tint, followed by collapsible Workspace, Smart Folders, Folders, Creator and Types groups whose open state persists in `weft-left-rail-sections:v1`. Types and any group with more than six entries SHALL start collapsed.

#### Scenario: Navigate from a pinned tile

- **WHEN** a creator clicks the Music tile in `left-rail`
- **THEN** Studio opens `/music` and the tile exposes `aria-current="page"`
- **AND** the rail header still holds exactly three buttons: language, theme and pin

### Requirement: M18-04 Collapsed-by-default inspector and Vault overview

When no preference is stored, `weft-right-drawer-mode` SHALL default to `collapsed` so the gallery spans the stage, and stored `pinned` or `collapsed` values MUST be respected. Opening the inspector with no asset selected SHALL show `VaultOverviewPanel` — the full library’s colour spectrum, a segmented media mix, filterable tags and a drop-to-import zone — instead of a hint sentence.

#### Scenario: Open the inspector with nothing selected

- **WHEN** a creator with no stored drawer preference presses `⌘.` on `/library` without a selection
- **THEN** `right-inspector` opens with `vault-overview-panel` showing the spectrum, media mix and top tags of the full library

#### Scenario: Inspect an asset while drafting

- **WHEN** a creator selects a tile with an open sidebar
- **THEN** the asset details appear and the session draft remains available
- **AND** a locked Agent stays in front and offers an explicit attach action

### Requirement: Compare assets across the workspace

Studio SHALL open the same comparison picker from the library, batch actions and `/compare`. A valid comparison SHALL render as two selectable columns in both a thread and a canvas note. The renderer SHALL ignore supplied actions and URLs.

#### Scenario: Reuse a comparison

- **WHEN** the creator chooses a different pair, enables differences only and saves the reply to the canvas
- **THEN** the saved note opens with that pair and filter and the complete set of alternatives
- **AND** the original message is unchanged and CSV output includes only the visible pair and fields

### Requirement: M18-05 Command palette with live preview

`CommandPalette` SHALL open on `⌘K` and `⌘P` as a `640px` glass dialog with filtered results on the left, a live preview of the focused item on the right (image, waveform, code or Markdown excerpt) and an action footer (`↵` open, `⌘↵` primary action, `⌥C` copy reference). `/` SHALL keep focusing the inline query capsule, and arrow keys MUST update the preview without moving focus out of the input.

#### Scenario: Preview a track before playing it

- **WHEN** a creator presses `⌘K`, types a track title and moves to it with `↓`
- **THEN** `command-palette-preview` shows its cover and waveform while focus stays in `command-palette-input`
- **AND** `⌘↵` starts playback in the global player

### Requirement: M18-06 Dynamic pill dock

The agent bar, batch dock, mini-player and phone tab bar SHALL share the `DynamicPill` shell and the dock stack defined by `studio-craft-and-themes`, SHALL animate offset changes with the drawer tier, and MUST never overlap each other or the last row of page content.

#### Scenario: Stack the docks on desktop

- **WHEN** a track is playing, `FloatingAgentBar` is visible and two assets are selected on a wide window
- **THEN** `floating-agent-bar`, `library-batch-dock` and `floating-mini-player` are all visible with no overlapping boxes

### Requirement: M18-07 Edge-peek pill

Collapsed drawer handles SHALL behave as the Edge-peek pill defined by `studio-craft-and-themes` — identical left and right geometry, a proximity glow within `24px` and a shortcut Tooltip — and MUST keep their existing accessible names, including `悬停或点击展开左侧导航` for the left handle in `zh-CN`.

#### Scenario: Find a hidden drawer

- **WHEN** both drawers are collapsed and the pointer approaches the right edge
- **THEN** `right-edge-handle` glows at the same `20px × 64px` geometry as `left-edge-handle` and a click pins the inspector

### Requirement: M18-08 Physical micro-motion and stacked toasts

`SegmentedPill` SHALL slide one indicator between options, interactive cards SHALL lift `2px` with a `1.03` media scale inside their clip, and `ToastViewport` SHALL stack up to three toasts as a fanned deck that expands on hover or focus, pauses its timers while expanded and uses `role="alert"` for errors. Toasts MUST sit above the phone tab bar and the dock stack.

#### Scenario: Read stacked toasts

- **WHEN** three toasts arrive within one second and the creator hovers the deck
- **THEN** the deck expands into a list with `8px` gaps and no toast dismisses itself while hovered

### Requirement: Studio shell motion and pointer feedback

Studio SHALL use `cubic-bezier(0.16, 1, 0.3, 1)` for shell movement. Navigation indicators SHALL translate without animating dimensions. Page headers and bodies SHALL enter 40ms apart with an 8px rise, opacity and up to 4px blur. Virtualized rows MUST NOT replay page entry when scrolling.

#### Scenario: Move across a card and a primary action

- **WHEN** a mouse moves across an opted-in card and a primary button
- **THEN** one pending animation frame updates local pointer variables, the surface and 1px rim follow the pointer, tilt stays within 2° per axis and the button face presses to 0.97 scale without moving its hit area
- **AND** keyboard users can reach card actions independently of the card's activation surface

#### Scenario: Reduce motion during navigation

- **WHEN** the system requests reduced motion or the Studio preference is enabled
- **THEN** navigation marks the current destination immediately and content stays readable without tilt, magnetic movement, shimmer or entrance motion

### Requirement: M18-09 Frameless editorial cards

Every Library card SHALL have at most one structural border, the tile edge. Inner previews, wells and pills MUST use fill, spacing or type instead of a second `1px` border, media corners SHALL follow the tile radius, and card footers SHALL show at most one metadata row at rest.

#### Scenario: Count borders on a note card

- **WHEN** a text asset card renders at the standard density
- **THEN** only the tile root draws a border and its excerpt sits on a borderless fill

### Requirement: M18-10 Full-bleed media cards

Image and video cards SHALL fill the tile edge to edge with no text over the media at rest. Hover or keyboard focus SHALL fade in a bottom scrim with the title, up to five palette dots and the rating, and the caption element `image-caption-<id>` SHALL stay in the DOM for assistive technology.

#### Scenario: Reveal an image caption

- **WHEN** a creator hovers or tabs onto an image card
- **THEN** `image-caption-<id>` fades in within `120ms` over a dark scrim and fades out when the pointer and focus leave

### Requirement: M18-11 Paper note cards

Thought and Markdown note cards SHALL render on a warm paper tint with an editorial title, up to six lines of excerpt and a faint folded corner, and SHALL reveal their tags and character count only on hover or keyboard focus.

#### Scenario: Read a note card at rest

- **WHEN** a Markdown note card renders at the standard density without hover
- **THEN** it shows the title and excerpt only, and its tags appear when the card is hovered or focused

### Requirement: M18-12 Ink-stage code cards

Code cards SHALL render as a full-bleed `--code-stage` card with `--code-syn-*` highlighting, a language dot and a hover copy button that confirms with a check for `1.2s` before resetting. The copied text MUST be the full source, not the visible excerpt.

#### Scenario: Copy a code asset from its card

- **WHEN** a creator clicks the copy button on a code card
- **THEN** the clipboard receives the complete source and the button shows a check for `1.2s`

### Requirement: M18-13 Magazine bookmark cards

Web-clip cards SHALL show a `3px` domain colour band derived from the page palette through `clampAccent`, a favicon or initial badge, a high-contrast headline and excerpt, and a hover action that opens the source URL in a new tab with `rel="noopener noreferrer"`.

#### Scenario: Open a web clip's source

- **WHEN** a creator hovers a web-clip card and activates its open action
- **THEN** the source URL opens in a new tab and the Library selection does not change

### Requirement: M18-14 Colour spectrum ribbon and colour copy

Library SHALL offer a collapsible ribbon of 12 hue buckets plus `mono`, `warm` and `cool` tone chips built from `top_colors`, and choosing one SHALL toggle a single `color:` predicate. Inspector swatches SHALL copy their value as HEX, RGB or OKLCH, with the format persisted in `weft-color-format:v1`, and SHALL keep Filter by colour as a secondary action.

#### Scenario: Filter by a hue from the ribbon

- **WHEN** a creator opens `library-color-ribbon` and clicks the teal bucket
- **THEN** the query gains exactly one `color:` predicate and the grid refreshes with matching assets

### Requirement: M18-15 Hover quick rating and drag stack ghost

The card hover bar SHALL allow a 1–5 star scrub that saves immediately and registers an undo entry, and dragging one or more selected cards SHALL show a stacked thumbnail ghost with a count badge. Drag payloads SHALL add `application/x-weft-asset-ids` next to the existing single-id type, and LeftRail folder drops MUST add every selected asset.

#### Scenario: Drag three cards onto a folder

- **WHEN** a creator drags three selected cards onto a LeftRail folder
- **THEN** a stacked ghost shows the count `3` during the drag and all three assets join the folder

### Requirement: M18-16 Darkroom lightbox 2.0

`AssetLightbox` SHALL paint above the dock stack, tint its backdrop with a blurred ambient glow from the asset palette, show a bottom filmstrip of neighbouring assets, a zoom pill toggling `Fit` and `100%`, and an optional compare divider between two assets. Below `768px` its inspector rail MUST become a bottom sheet so the stage keeps the full width.

#### Scenario: Jump through the filmstrip

- **WHEN** a creator opens Quick Look and clicks the third thumbnail in `lightbox-filmstrip`
- **THEN** the stage shows that asset and the filmstrip scrolls it to the centre

### Requirement: M18-17 Listen Now Bento stage

`/music` SHALL open with a two-column Listen Now stage — a featured album card tinted by its cover palette with one-click play, and a shelf of recent albums and playlists ordered by `last_played_at` then `play_count` — above the tabs and track list. Without listening history the stage SHALL feature the newest album, and without audio it SHALL show `EmptyState`.

#### Scenario: Resume from Listen Now

- **WHEN** a creator opens `/music` after playing an album yesterday
- **THEN** `music-listen-now` features that album with a play button that starts it in the global player

### Requirement: M18-18 Artwork track rows

Track rows SHALL show a `44×44` rounded cover that darkens with a play glyph on hover or focus and shows the equalizer while playing, a separate album column from `1024px`, and a quiet spec label such as `24-bit / 96 kHz` for Hi-Res tracks. Rows MUST keep `min-h-16`, `44px` touch targets and the `track-row-<id>` test ids.

#### Scenario: Play from a row's artwork

- **WHEN** a creator hovers a track row and clicks its cover
- **THEN** the track starts in the global player and the cover shows the playing equalizer

### Requirement: M18-19 Real-time spectrum visualizer

The full-screen player SHALL offer a 24-bar spectrum and a thin oscilloscope line from one lazily created `AnalyserNode`, built on desktop only after a user-initiated play. Studio MUST NOT route phone playback through Web Audio, SHALL fall back to the stored `waveform_peaks` when Web Audio is unavailable, and SHALL freeze to a static frame under reduced motion.

#### Scenario: Keep phone playback on the media element

- **WHEN** a creator opens the spectrum view at a `390px` wide viewport
- **THEN** the bars are drawn from `waveform_peaks` and progress, and no `AudioContext` is created

### Requirement: M18-20 Vinyl turntable view

`NowPlayingSheet` SHALL offer Cover, Vinyl, Lyrics and Queue segments. Vinyl SHALL render a CSS disc with concentric grooves, a specular sweep and the cover as its centre label, turning once every `1.8s` while playing and easing to rest within `600ms` on pause, and MUST stay static under reduced motion.

#### Scenario: Pause the record

- **WHEN** a creator pauses playback in the Vinyl segment
- **THEN** the disc decelerates and stops within `600ms` at its current angle

### Requirement: M18-21 Fluid palette backdrop

The now-playing backdrop SHALL blend three to five radial light fields from the track `palette` (blur `64px`, a slow `24s` drift) over the soft tonal tint, and every text colour on it MUST keep the `musicTint` contrast promises. Without a `palette` it SHALL fall back to the existing tonal sheet.

#### Scenario: Open a track without palette data

- **WHEN** a track with an empty `palette` opens in `now-playing-sheet`
- **THEN** the sheet keeps `music-tonal-sheet` with no light fields and text stays at or above 4.5:1

### Requirement: M18-22 Tinted audio cards

Library audio cards SHALL show a rounded cover, a soft cover-tinted base, a borderless 48-point waveform scrubber and a hover action that opens the full-screen player, while keeping `audio-play-toggle-<id>`, `audio-tile-wave-<id>` and the `audio-progress-<id>` width contract.

#### Scenario: Scrub an audio card

- **WHEN** a creator plays a Library audio card and drags across its waveform to the middle
- **THEN** playback seeks to half the duration and `audio-progress-<id>` reports a width of `50%`

### Requirement: M18-23 Mini-player volume, sleep timer and mini lyrics

On desktop `FloatingMiniPlayer` SHALL add a hover volume slider bound to `setVolume`, a sleep timer for 15, 30 or 60 minutes or the end of the track that pauses playback when it expires, and a toggle for a one-line Mini Lyrics pill showing the active synced line. The timer MUST clear when playback stops or the queue is cleared.

#### Scenario: Fall asleep to a track

- **WHEN** a creator sets the sleep timer to end of track
- **THEN** playback pauses when the current track ends and the timer indicator disappears

### Requirement: M18-24 Lyric poster export

`SyncedLyricsView` SHALL let a creator select one to four lines and open `LyricPosterModal`, which renders them with the cover thumbnail, a palette gradient and editorial type as an SVG preview and a `2x` PNG. The poster SHALL download or save to the Library through the existing capture endpoint, and click-to-seek MUST keep working outside selection mode.

#### Scenario: Save a lyric poster to the Library

- **WHEN** a creator selects two lines, opens the poster and chooses Save to Library
- **THEN** a PNG asset is captured through the existing file-capture endpoint and a toast links to it

### Requirement: M18-25 Single-row header and cover banner

Build SHALL use the single-row header defined by `studio-craft-and-themes` and SHALL show an optional cover banner from `cover_asset_id` or a curated gradient, with a page icon above the title. The icon and the cover focal point SHALL persist as the `icon` and `cover_y` frontmatter keys, hidden from the metadata badge bar, so no database migration is needed.

#### Scenario: Pick a cover from the Library

- **WHEN** a creator chooses an image as the cover and drags its focal point
- **THEN** `PATCH /api/v1/projects/{id}` stores `cover_asset_id` and the Markdown gains `cover_y` without showing it in the badge bar

### Requirement: M18-26 Typography popover

An `Aa` control SHALL open `DocumentTypographyPopover` with Sans, Serif and Mono families, Compact (`14px`), Comfortable (`16px`) and Generous (`18px`) sizes, and `680px`, `820px` and full measures. The choice SHALL persist per device in `weft-doc-typography:v1` with defaults Sans, Comfortable and `820px`.

#### Scenario: Read in the serif family

- **WHEN** a creator chooses Serif and `680px`
- **THEN** the Build document uses the serif stack at the narrow measure and keeps it after a reload

### Requirement: M18-27 Floating outline rail

Documents with two or more headings SHALL show a thin tick rail on the right edge of the editor, one tick per H1–H3, highlighting the section in view. Hovering or focusing the rail SHALL expand a glass outline card whose entries scroll smoothly to their heading. The rail MUST be a `<nav>` landmark and never an `<aside>`, and SHALL hide below `1024px`.

#### Scenario: Jump to a section from the rail

- **WHEN** a creator hovers `md-outline-rail` and clicks the third entry
- **THEN** the editor scrolls to that heading and its tick becomes the highlighted one

### Requirement: M18-28 Zen mode and paragraph focus

`⇧⌘F` SHALL toggle Zen mode, hiding both drawers, the top bar and the floating docks through the UI store flag `zenMode` without changing the shell class names. An optional paragraph focus SHALL dim every block except the active one to `35%` opacity, and `Esc` MUST exit Zen mode.

#### Scenario: Write in Zen mode

- **WHEN** a creator presses `⇧⌘F` in Build and then `Esc`
- **THEN** the drawers, top bar and docks disappear and return, and `weft-shell` keeps its original class string

### Requirement: M18-29 Warm reference chips with delayed preview

Inline `@asset` and `[[wikilink]]` chips SHALL use a warm neutral chip — a `--bg-well` fill, a `--line` edge, `--ink` text and a `16×16` thumbnail — instead of signal-coloured fills, and SHALL open their preview card after `200ms` of hover or on keyboard focus, closing on `Esc` or blur.

#### Scenario: Preview a chip from the keyboard

- **WHEN** a creator tabs onto an inline asset chip
- **THEN** its preview card opens without a pointer and closes on `Esc`

### Requirement: M18-30 Bookmark block and Callout 2.0

The slash menu SHALL add `/bookmark`, which inserts a standalone reference to a web-clip asset rendered as a two-column bookmark card, and a raw URL SHALL offer capturing it as a web clip first because M18 adds no link-unfurl endpoint. `:::` callouts and `> [!kind]` alerts SHALL share one `CalloutShell` with a tinted wash, a coloured label row and an animated height change when they collapse.

#### Scenario: Insert a bookmark

- **WHEN** a creator types `/bookmark` in a live block and picks a web clip
- **THEN** the block becomes a bookmark card with the clip's title, excerpt, domain band and URL

### Requirement: M18-31 Document status micro-bar

Live mode SHALL show an `11px` tabular status line in the editor's bottom-right corner — word or character count, reading time, backlink count and save state — whose parts open the outline or the backlinks panel when activated, and which MUST NOT overlap the agent bar or the last line of text.

#### Scenario: Open backlinks from the status line

- **WHEN** a creator clicks the backlink count in `md-status-bar`
- **THEN** `md-backlinks-bar` expands and lists the citing entities

### Requirement: M18-32 Visual revision diff

`ProjectRevisionsDrawer` SHALL let a creator switch each revision between Rendered and Diff views. Diff SHALL compare the revision line by line against the current draft, with added lines on a soft green wash and removed lines struck through on a soft red wash, and restoring SHALL ask for a confirmation that summarises the change.

#### Scenario: Review a diff before restoring

- **WHEN** a creator opens Diff for a revision and clicks restore
- **THEN** the drawer shows coloured line changes and a confirmation with the added and removed line counts before anything is restored

### Requirement: M18-33 Canvas density grid, smart guides and zoom island

The canvas dot grid SHALL step its spacing with zoom on the `16px` snap lattice (16, 32 or 64 world px). Dragging a node SHALL show alignment guides when its edges or centre come within `6px` of another node, and zoom, fit and the minimap SHALL merge into one glass zoom island in the bottom-right corner that keeps the existing toolbar test ids.

#### Scenario: Align two notes

- **WHEN** a creator drags a note so its left edge is within `6px` of another note's left edge
- **THEN** a vertical guide appears and the note snaps to the shared edge on release

### Requirement: M18-34 Canvas node family

The canvas SHALL offer four paper sticky colours — cream, sage, mist and clay — as dedicated tokens independent of `--signal`, `--ok`, `--star` and `--danger`, named group frames that move the nodes they contain, and audio asset nodes that play in the global player. `Delete` and `Backspace` SHALL remove the selection with undo.

#### Scenario: Move a frame with its notes

- **WHEN** a creator drags a frame that contains two notes
- **THEN** both notes move with the frame and one undo entry restores all three positions

### Requirement: M18-35 Moodboard topic cards

Topic cards SHALL show a seamless 2×2 collage of the first four asset thumbnails across the topic's modules, or the cover when fewer exist, and a breathing status dot when a research watch targeting the topic is running. The dot MUST stay static under reduced motion.

#### Scenario: See a running watch on a topic

- **WHEN** a research watch with `target_kind` topic and `last_status` running targets a topic
- **THEN** that topic's card shows the breathing dot with an accessible label

### Requirement: M18-36 Tag cloud and paper palette

`/tags` SHALL add a weighted tag cloud with five size steps by usage, a 12-swatch low-saturation tag palette that writes the existing tag colour field, and a magnetic highlight ring on the merge target while dragging. Merging SHALL ask for confirmation and remain undoable.

#### Scenario: Merge two tags by dragging

- **WHEN** a creator drops one tag card onto another and confirms
- **THEN** the tags merge, an undo banner appears and the cloud re-weights

### Requirement: M18-37 Insights Bento and activity heatmap

`/insights` SHALL show four equal KPI cards with seven-day sparklines and a 30-day activity heatmap (a 5×7 calendar of cells in five `--chart-1` intensity steps) built from `daily_velocity`. A longer range MUST wait for an additive API field and SHALL NOT be simulated from partial data.

#### Scenario: Read thirty days of activity

- **WHEN** `/insights` loads with a 30-day `daily_velocity`
- **THEN** `insights-activity-heatmap` shows 30 dated cells and each cell names its date and count to assistive technology

### Requirement: M18-38 Dual-pane search

`/search` SHALL render results grouped by entity on the left and a live preview pane on the right from `1024px`. `↑`/`↓` SHALL move the active result and update the preview, `Enter` SHALL open it, and recent searches SHALL store only submitted queries.

#### Scenario: Browse results with the keyboard

- **WHEN** a creator searches `瑞士` and presses `↓` twice
- **THEN** `search-preview-pane` shows the third result and `Enter` opens its route

### Requirement: M18-39 Editorial agent thread and step timeline

Assistant replies SHALL render as borderless editorial prose with the provider and duration in a quiet meta line, user turns SHALL align right in a soft well, and tool calls SHALL collapse into one step timeline with a pulsing active dot and check marks. Error and cancelled states MUST use the shared alert styles.

#### Scenario: Follow a streaming tool run

- **WHEN** an agent streams two tool calls and a reply
- **THEN** one step timeline shows two checked steps above the reply and `agent-streaming-bubble` ends without a bordered card

### Requirement: M18-40 Agent capsule 2.0

`FloatingAgentBar` SHALL keep its idle `opacity-65` capsule and SHALL attach one dismissible context chip for the current route (selected asset, open project or playing track) plus up to two quick actions from `buildContextualIntents`, all within the capsule height.

#### Scenario: Use a quick action

- **WHEN** a creator focuses the capsule with an asset selected and picks the first quick action
- **THEN** the prompt is prefilled for that asset and nothing is sent until `Enter`

### Requirement: M18-41 Before and After suggestion cards

Skill proposals SHALL render as Before → After cards with word-level highlights, a checkbox per proposal and an Apply selected action that applies only the checked proposals and registers one undo entry for the batch.

#### Scenario: Apply two of three proposals

- **WHEN** a creator unchecks one of three proposals and applies the rest
- **THEN** exactly two changes are applied and one `⌘Z` reverts both

### Requirement: M18-42 Unified EmptyState

Every empty list, empty filter result and first-run surface SHALL use `EmptyState` — a `1.5px` stroke geometric badge, one short sentence, one primary action and an optional shortcut hint. After M18 no non-test `.tsx` SHALL use `border-dashed` except drag-and-drop targets.

#### Scenario: Clear an empty filter

- **WHEN** a Library query matches nothing
- **THEN** an `EmptyState` offers Clear query as its only primary action

### Requirement: M18-43 Floating glass tab bar

Below `768px` `MobileBottomNav` SHALL float as a rounded glass capsule inset `16px` from the sides and `8px` above the safe area, with a sliding active pill and `44px` targets, while keeping `md:hidden`, the `safe-area-inset-bottom` padding and `--mobile-nav-h` reserving its full height.

#### Scenario: Switch tabs on a phone

- **WHEN** a creator taps Music in `mobile-bottom-nav` at `390×844`
- **THEN** the active pill slides to Music, `/music` opens and no page content sits under the capsule

### Requirement: M18-44 Physical swipe sheets

`MobileBottomSheet` and `NowPlayingSheet` SHALL show a grabber and follow the finger with `translateY`. Releasing beyond `90px` or faster than `0.5px/ms` SHALL dismiss with the sheet tier exit, otherwise the sheet SHALL spring back, and upward drags SHALL rubber-band at `0.2×` of the finger travel.

#### Scenario: Flick a sheet closed

- **WHEN** a creator flicks `now-playing-sheet` down `40px` at `0.8px/ms`
- **THEN** the sheet closes and the mini-player returns

### Requirement: M18-45 Mobile asset sheet

Below `768px`, tapping a Library asset SHALL open a full-height asset sheet with the media on top, a horizontally scrollable palette row, tappable tag chips and, for audio, a play action that hands off to the mini-player, so asset details are reachable on phones.

#### Scenario: Inspect an asset on a phone

- **WHEN** a creator taps an image card at `390×844`
- **THEN** `mobile-asset-sheet` opens with the image, palette and tags, and its tag chips are at least `44px` tall

### Requirement: M18-46 PNG web app icons

Studio SHALL ship `icon-192.png`, `icon-512.png`, a maskable `icon-512-maskable.png` and a `180px` `apple-touch-icon.png` generated from the Weft mark, list them in `manifest.webmanifest`, link the touch icon from `index.html`, keep the SVG icon and register no service worker.

#### Scenario: Add Weft to a home screen

- **WHEN** a creator adds Studio to an iOS or Android home screen
- **THEN** the platform uses the PNG icons and the installed app still fetches every API and media request live

### Requirement: M18-47 Five themes with live previews

The theme switcher SHALL list the five themes as mini preview cards showing canvas, surface, ink lines and the signal dot, with `menuitemradio` semantics and arrow-key navigation, and `midnight` SHALL be available everywhere a theme can be chosen, including the command palette.

#### Scenario: Choose a theme by keyboard

- **WHEN** a creator opens `theme-switcher-popover` and presses `↓` then `Enter`
- **THEN** the next theme is applied and focus returns to `theme-switcher-btn`

### Requirement: M18-48 Atomic primitives rollout

Wave 1 surfaces SHALL replace loading text with `Skeleton` shimmer, icon-only controls SHALL use `Tooltip` with `<kbd>` hints, `SegmentedPill` SHALL use the sliding indicator and `Button` SHALL gain a `44px` touch size that is used below `768px`.

#### Scenario: Load the music library

- **WHEN** `/music` waits for `GET /api/v1/audio/library`
- **THEN** skeleton rows in the track-row geometry appear instead of loading text

### Requirement: M18-49 Visual keyboard overlay

`ShortcutsModal` SHALL group every bound shortcut into Global, Library, Music and Build sections rendered as raised keycaps, SHALL filter as the creator types and MUST list only shortcuts that are actually bound, including Option+N, `⌘.`, `⇧⌘Z`, zoom and `⇧⌘F`.

#### Scenario: Find a shortcut by name

- **WHEN** a creator presses `?` and types `zoom`
- **THEN** only the zoom shortcuts remain, shown as keycaps under Library

### Requirement: M18-50 Visual craft regression contract

Studio SHALL ship `studio/src/design/m18VisualCraft.test.ts` and release-verify guards that fail on WCAG token regressions in any of the five themes, `#2563eb`-family literals, native `<select>`, non-test `.tsx` files above 400 lines, `border-dashed` outside drop targets and phone shell targets under `44px`.

#### Scenario: Catch a regression before release

- **WHEN** a contributor lowers `--ink-3` in `midnight` or adds a dashed empty box
- **THEN** `npm test` or `scripts/release-verify.sh` fails with the offending theme pair or file

### Requirement: M18 shared identity swatches and stage colours

User-chosen colours for topics, smart folders, tag groups and search colour chips SHALL come from one shared set of 12 named swatches, each at least 3:1 on the canvas, surface and elevated surfaces of all five themes. Asset stages and project stages SHALL share one stage colour map, and stage colour MUST always appear next to the stage name.

#### Scenario: Pick a topic colour in Midnight

- **WHEN** a creator opens the colour picker for a new topic while `midnight` is active
- **THEN** the picker offers the 12 shared swatches with their names and the chosen dot stays at least 3:1 against the card surface

#### Scenario: Read the same stage in two places

- **WHEN** an asset at stage `building` and a project at stage `building` are both visible
- **THEN** both show the same stage colour beside the same stage label

### Requirement: M18 persistence without migration

M18 MUST NOT add a database migration, a Go endpoint or a Go dependency. It SHALL reuse `cover_asset_id`, the existing tag, metadata and audio endpoints, Markdown frontmatter and versioned `localStorage` keys, so `weft doctor --json` keeps reporting `schema_version` 11.

#### Scenario: Upgrade a vault to M18

- **WHEN** a schema 11 vault starts Weft built with M18
- **THEN** `weft doctor --json` reports `schema_version` 11 and every M17 endpoint answers as before

### Requirement: M18 versioned local preferences

Every new M18 `localStorage` key SHALL use the `weft-` prefix and a `:v1` suffix, store JSON with a `v` field and fall back to documented defaults on parse errors or unknown versions. Keys MUST NOT hold asset content, tokens or credentials.

#### Scenario: Recover from a corrupt preference

- **WHEN** `weft-doc-typography:v1` holds invalid JSON
- **THEN** Build opens with Sans, Comfortable and `820px` and rewrites a valid value on the next change
