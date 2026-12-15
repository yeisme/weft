# M18 design

## Context and constraints

M18 is a frontend-only overhaul of Studio. Three decisions are locked: the **Editorial Atelier** direction (warm Swiss paper, Craft-like editorial type, restrained Liquid Glass; four retuned themes plus `midnight`), a **two-wave** rollout (38 items, then 12), and **zero Go change** (no migration, endpoint or dependency; `schema_version` stays 11). The audited baseline is commit `f0cf708`: 192 non-test `.tsx` files (28 already at 360 lines or more; the largest is `ProjectEditor.tsx` at 398), 36 Vitest files with 284 passing tests, and 77 class or style assertions that pin visual details. The full design system, the per-item blueprint and the product critique live in `docs/m18-visual-design-system.md`, `docs/m18-50-details-blueprint.md` and `docs/m18-product-critique-and-polish.md`.

## Decisions

**One token ladder, verified by arithmetic.** Each theme defines five surface levels (`--bg-shell` < `--bg-rail`/`--bg-canvas` < `--bg-surface` ≤ `--bg-elevated`), `--bg-elevated` becomes a real token instead of an alias of `--bg-rail`, and the new `--signal-fg`, `--line-control`, opaque `--focus-ring` plus `--focus-halo`, `--code-stage`, `--code-ink` and `--code-syn-*` tokens close gaps the audit found. The light signal moves from Tailwind `#2563eb` to terracotta `#a8482a`. A stdlib Python audit that parses the published token table straight out of `docs/m18-visual-design-system.md` runs 540 gates (385 text, 155 non-text and structural) with 0 failures and re-derives all 95 published matrix cells: every `--ink`, `--ink-2` and `--ink-3` pair on canvas, surface, elevated and rail is at least 4.5:1, including the worst case under paper grain and glass over pure black or white; focus rings, control borders and chart marks are at least 3:1; the `musicTint` soft and strong tint promises hold across 871 accent colours for all five themes. Fifteen dead alias tokens with zero consumers (`--bg-panel`, `--border-hairline`, `--border-strong`, `--text-primary`, `--text-secondary`, `--text-muted`, and the `--emerald*`, `--amber*` and `--info*` triples) are removed in Wave 0.

**Shared seed before parallel lanes.** Wave 0 is one short sequential step that owns every shared file: `studio/src/index.css` (tokens, grain, motion, radius, layer and skeleton utilities), `studio/src/state/ui.ts` (`midnight`, `zenMode`, the `collapsed` drawer default, the top-bar slot flag), the `theme.midnight` keys in `zh-CN.ts`/`en.ts`, the new primitives `Skeleton`, `Tooltip`, `EmptyState`, `DynamicPill`, `TopBarSlot`, `useDockStack` and `useSwipeDismiss`, the `m18CraftCopy` bilingual module, the contrast gate test, and two shared colour modules: `studio/src/design/swatches.ts` (12 identity swatches, each at least 3:1 on all 15 theme surfaces and at least 0.090 ΔOKLab apart) and `studio/src/design/stageColors.ts` (one stage map shared by assets and projects, at least 3.21:1 in every theme). It also fixes the drag payload contract: `application/x-weft-asset-id` stays, and `application/x-weft-asset-ids` (a JSON string array) is added for multi-select drags. After Wave 0 merges, no lane edits a shared file; a lane that needs extra CSS adds one lane-scoped stylesheet next to its feature (for example `features/music/musicCraft.css`) in the components cascade layer.

**Contracts that let lanes stay independent.**

- `TopBarSlot` portals a route's header into the shell bar and renders inline when no host is mounted, so `/build` gets one bar inside the shell while `BuildPage` tests that render without the shell keep finding `build-header-row-1`.
- `useDockStack()` returns class names for the agent bar, batch dock and mini-player from one store, and it keeps the class tokens tests already pin (`bottom-3`, `bottom-[4.5rem]`, `md:bottom-[5.5rem]`, `opacity-65`).
- `zenMode` in the UI store hides drawers, the top bar and docks by conditional rendering; `weft-shell` keeps its exact class string.
- `useSwipeDismiss()` gives `MobileBottomSheet` (Lane 1) and `NowPlayingSheet` (Lane 3) one gesture model: dismiss past `90px` or `0.5px/ms`, spring back otherwise, `0.2×` rubber band upward.
- `DynamicPill` is the one capsule shell (full radius, `--bg-glass-strong`, `blur(24px) saturate(1.5)`, specular edge, `--shadow-float`).

**Named layers.** The audit found 18 ad hoc `z` values and one real bug: Quick Look (`z-50`) is painted over by the mini-player (`z-[55]`) and the agent bar (`z-[60]`). M18 keeps every value tests pin and adds Quick Look at `65`: header `20`, canvas toolbar `25`, edge sensors `30`, peek drawers `40`, batch dock `45`, phone tab bar `50`, mini-player `55`, agent bar `60`, Quick Look `65`, phone drawer and slash menu `70`, sheets `72`, modal `75`, popovers `80`–`82`, toasts and context menus `85`.

**Motion and material.** Four tiers (micro `120ms`, popover `180ms`, drawer `260ms`, sheet `320ms`) on `--ease-spring`, exits at 70%, and a `linear()` spring for drag release with a cubic fallback. Every animation has a reduced-motion equivalent of at most `120ms` opacity or a static frame. The paper grain is a per-theme inline SVG `feTurbulence` tile with baked opacity, applied only through `.weft-paper` on named surfaces, never nested and never fixed, so it costs one cached raster and no scroll repaint.

**Audio safety.** The spectrum (#19) uses one lazily created `AnalyserNode` on desktop only after a user gesture, because routing an element through Web Audio can silence iOS background and lock-screen playback. Phones and environments without Web Audio draw from `waveform_peaks`.

**Honest data limits.** Insights only returns 30 days of `daily_velocity`, so the activity heatmap (#37) shows 30 days; a 365-day range is an M19 backlog item that needs an additive API field. `/bookmark` (#30) references captured web clips because no link-unfurl endpoint exists.

## Persistence contracts

No server schema changes. Projects reuse `cover_asset_id` through `PATCH /api/v1/projects/{id}`; page icon and cover focal point live in the Markdown frontmatter keys `icon` and `cover_y`, which the badge bar hides and translation already protects. New device preferences are JSON with a `v` field and safe defaults:

| Key | Owner | Default |
|---|---|---|
| `weft-doc-typography:v1` | Lane 4 | `{v:1, family:"sans", size:"comfortable", measure:820}` |
| `weft-zen-focus:v1` | Lane 4 | `{v:1, paragraphFocus:false}` |
| `weft-left-rail-sections:v1` | Lane 1 | Types closed; groups over six entries closed |
| `weft-color-format:v1` | Lane 2 | `{v:1, format:"hex"}` |
| `weft-color-ribbon:v1` | Lane 2 | `{v:1, open:false}` |
| `weft-mini-lyrics:v1` | Lane 3 | `{v:1, enabled:false}` |
| `weft-music-visualizer:v1` | Lane 3 | `{v:1, mode:"bars"}` |

`weft-right-drawer-mode` keeps its key and values; only the default for profiles without a stored value becomes `collapsed`. The sleep timer is session state and is never persisted.

## Test compatibility

All 284 tests must stay green after each lane merges. Three tests change on purpose, each by one fixture or assertion line:

1. `studio/src/features/build/BuildWorkspace.test.tsx` expects `build-header-row-2`; the single-row header retires it, so the assertion becomes `queryByTestId('build-header-row-2')` is null.
2. `studio/src/features/vault/LibraryWorkspace.test.tsx` relies on the old `pinned` drawer default; its `beforeEach` sets `rightDrawerMode: 'pinned'`. Measured: seeding the new default into the unchanged suite through a temporary config outside the repository leaves 282 of 284 tests passing, and both failures are in this file and need the inspector pinned.
3. `studio/src/features/music/musicTint.test.ts` mirrors theme tokens; its `THEMES` fixture takes the M18 values and adds `midnight`, and its guard rail (worst strong-tint `--ink-2` below 4.5) still holds at 3.65.

Everything else is preserved: 294 asserted `data-testid`s live in files M18 touches, plus the exact desktop shell class string, the phone shell padding classes, the left handle geometry and label, the `opacity-65` agent bar, the mini-player offsets, the `music-tonal-*` classes, the popover layers and every `*-page-body` `pb-24`. The blueprint lists them per lane.

## Lanes

Wave 1 runs four lanes after Wave 0: Lane 1 shell and mobile (#01–#08, #43, #44, #46–#48), Lane 2 gallery (#09–#16, #22, #45), Lane 3 music (#17–#21, #23, #24 and the sheet gesture), Lane 4 Build and Markdown (#25–#32). Wave 2 runs two lanes: Lane 5 canvas, topics, tags, insights and search (#33–#38), and Lane 6 agent, empty states, shortcuts and the regression contract (#39–#42, #49, #50). File leases are exclusive. Every new or touched non-test `.tsx` stays at or below 360 lines, below the hard 400 line cap; the blueprint names each extraction.

## Risks

- **Grain and blur cost on large screens.** Mitigation: one cached tile per theme, no `background-attachment: fixed`, and blur only on floating capsules and drawers, never on scrolling content.
- **`color-mix()` support.** Mitigation: keep the M17 `@supports not` fallbacks and extend them to the new tinted cards and backdrops.
- **Shortcut change.** `⌘K` now opens the palette, which already searches everything, instead of focusing the inline query; `/` keeps focusing the query and `⌘P` keeps opening the palette.
- **Lane drift on shared visuals.** Mitigation: Wave 0 seeds the primitives and tokens, and lanes only consume them.

## Acceptance

Wave gates run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` in `studio/`, the Go gates with `CGO_ENABLED=0`, `bash scripts/release-verify.sh`, `openspec validate m18-visual-craft-overhaul --strict` and a dual-viewport browser pass at `1440×900` and `390×844` across all five themes in `zh-CN` and `en`, with zero horizontal overflow and zero console errors.
