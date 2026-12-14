# M21 design

## Context and constraints

M21 is a frontend-only closure of the Editorial Atelier program. The design authority stays with the [M18 design system](../../../docs/m18-visual-design-system.md); M21 adds no new visual direction and no new token. Three constraints are locked: **zero Go change** (no migration, endpoint or dependency; `schema_version` stays 11), **zero new npm dependency**, and **every non-test `.tsx` at or below 400 lines** (360 where a file is touched). The baseline for this change is the post-M20 worktree: 728 passing Vitest tests across 69 files.

## Decisions

**Gate the contracts that were only documented.** M18 described the top-chrome budget and the motion tiers in prose. M21 turns both into executable contracts: `AtelierShell.test.tsx` asserts the three-zone bar, its 48px/56px heights, the in-bar read-only pill and the collapsed-by-default inspector, and `motionPolicy.test.ts` asserts the four durations, the easing tokens and the reduced-motion fallbacks for every shared motion surface. A regression now fails a test instead of a review.

**Keep the design change additive for OpenSpec.** The M15 change validates strictly only while `studio-craft-and-themes` keeps the exact requirement name `Primary workspace navigation for Search, Tasks and Topics` with its single scenario `Navigate to account and sync from a peek`. M21 therefore records every requirement as `ADDED` and never writes a `MODIFIED` block against that requirement.

**Treat identity color and semantic color as different systems.** Sticky notes, topic covers, tag colors and group colors come from the twelve `PAPER_SWATCHES`. The semantic tokens (`--ok`, `--signal`, `--star`, `--danger`) carry meaning only. M18 unified stage colors; M21 finishes the job by removing the last local hex arrays and `var(--chart-N, #hex)` fallbacks from the workflow pages, so a note keeps its identity across themes and a chart never renders a fallback that disagrees with its token.

**Make destructive canvas actions deliberate and reversible.** An edge is no longer deleted by a single click, and `Delete`/`Backspace` removes a selected node or edge only when focus is outside an editable field. Both paths register in the session undo store and announce with a toast, so the speed cost is one keystroke and the recovery cost is `⌘Z`.

**Drive the cover collapse with one CSS variable.** The Build reading flow updates `--cover-progress` from `scrollTop / 140` inside `requestAnimationFrame` and flips a single boolean in the UI store. The document tree never re-renders on scroll. Under `prefers-reduced-motion` the header swaps instantly.

**Isolate the Web Audio spectrum.** `createMediaElementSource` permanently routes an `<audio>` element through Web Audio, which can silence background playback on iOS. The spectrum therefore attaches only on desktop and only after a user gesture; phones render from the stored `waveform_peaks`.

## API and storage contracts

No API is added or changed. The single new persisted key is `weft-canvas-viewport:v1:<board>`, holding `{ x, y, zoom }` for one canvas board. It is additive, versioned and safe to delete: a missing key falls back to the default view. All other preferences reuse existing keys unchanged.

## Recovery and compatibility

Nothing in M21 migrates data, so recovery is a reload. A cleared or absent viewport key resets that board to the default view without affecting nodes or edges. Stored legacy tag and topic colors that predate `PAPER_SWATCHES` continue to render as-is; only the *picker* offers the twelve swatches. No existing test ID, route, localStorage key or bilingual copy key is renamed, so downstream tests and docs stay valid.

## Acceptance

Run the Studio typecheck, lint, full Vitest suite and build, the structural and contrast gates under `src/design`, the pure-Go test suite, and the strict OpenSpec validation of this change together with `m15-agent-ux-oauth-sync-dual-runtime` and `studio-craft-and-themes`. [Closure guide](../../../docs/m21-studio-atelier-closure.md)
