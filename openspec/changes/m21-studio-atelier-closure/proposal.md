# M21 · Studio Atelier closure

## Why

M18 defined the Editorial Atelier design system and shipped most of its 50 craft items, and M19/M20 added the reading-first editor, rich Markdown blocks and a fifth theme. What remained was closure rather than invention: the shell's own layout contract had no regression test, the motion policy was documented but not gated, the workflow pages (`/tasks`, `/topics`, `/search`, `/insights`, `/tags`) still carried local color literals and instant destructive actions, and the design docs had drifted from the code that realizes them. This change records exactly what the closure delivered and locks it behind observable scenarios.

## What Changes

- Add a shell layout contract: a three-zone top bar at 48px desktop and 56px on phones, the read-only state rendered as an in-bar pill instead of a banner, and the right drawer collapsed for new users with a vault overview when nothing is selected.
- Add a motion policy contract: four shared durations, named easing, and a `prefers-reduced-motion` and `[data-reduced-motion]` fallback for every shared motion surface.
- Close the Spatial Canvas workflow: one grid spacing source, pointer-capture-safe dragging, an undoable `Delete` key that stays inert while typing, confirmed and undoable edge deletion, frames that carry their contained nodes, per-board viewport memory, identity-colored sticky notes and a single Canvas -> Build next-step action.
- Close the Topics, Search, Insights and Tags pages: moodboard topic covers with a labeled research-watch status, committed-only recent searches with full keyboard navigation, a token-only Insights chart set, swatch-only tag colors, confirmed merges and per-item confirmed, undoable auto-classify proposals.
- Add the Build publish affordance: a realized or monetized project shows exactly one next-step action pointing at `/monetize`, and restoring a revision requires confirmation after saving the current draft.
- Add a music Listen Now stage, a visible store-backed volume control, desktop-only and gesture-gated spectrum analysis, and surfaced track metadata.

## Capabilities

### New Capabilities

_None. Every requirement below extends an existing capability._

### Modified Capabilities

- `studio-craft-and-themes` — shell layout, motion policy, publish affordance, safe revision restore and the music listening surface.
- `spatial-canvas` — coordinate system, pointer safety, keyboard deletion, edge deletion, frame containment, viewport memory and note colors.
- `audio-mobile-markdown-undo` — Listen Now, volume, spectrum gating and track metadata.

## Impact

Frontend only. No database migration, Go endpoint, Go dependency or npm dependency is added, and `weft doctor --json` keeps `schema_version` 11. Persistence reuses the existing versioned `weft-*` local keys and adds `weft-canvas-viewport:v1:<board>`. No existing test ID, route or localStorage key is renamed. The `Primary workspace navigation for Search, Tasks and Topics` requirement is deliberately left untouched so `m15-agent-ux-oauth-sync-dual-runtime` keeps validating strictly. [Design](design.md) · [Tasks](tasks.md) · [Closure guide](../../../docs/m21-studio-atelier-closure.md)
