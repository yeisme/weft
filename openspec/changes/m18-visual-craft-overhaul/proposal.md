# M18 · Visual craft overhaul (Editorial Atelier)

## Why

Weft works, but it does not yet look like a tool a creator would choose. An audit of the shipped Studio found 3 header bars (about 144px) above every Build document, a LeftRail of more than 20 same-weight rows, Library cards with two nested borders, a `/music` page with no artwork in its first viewport, and real accessibility debt: focus rings at 1.6–2.2:1 contrast, light-theme success and rating text below 4.5:1, and Quick Look painted under the floating docks. M18 turns the product into a calm, editorial creative studio without touching the Go backend.

## What Changes

- Retune the four themes and add `midnight` (Midnight Slate) on one semantic token ladder: five surface levels, an opaque focus ring, `--signal-fg`, `--line-control`, code-stage and chart tokens, verified by 540 WCAG 2.1 gates.
- Seed shared craft primitives (`Skeleton`, `Tooltip`, `EmptyState`, `DynamicPill`), motion tiers, a named layer scale and a zero-asset paper grain.
- Wave 1 (38 items): a de-cluttered shell with a single top bar, pinned spaces and a useful empty inspector; frameless gallery cards and Lightbox 2.0; a `/music` Listen Now stage with artwork rows, spectrum, vinyl and lyric posters; a one-row `/build` header with cover, typography, outline, Zen mode and visual diff; a floating glass phone tab bar, swipe sheets and PNG icons.
- Wave 2 (12 items): canvas guides and paper notes, moodboard topics, tag cloud, a 30-day activity heatmap, dual-pane search, an editorial agent thread with Before/After cards, a unified empty state, a keycap shortcut overlay and a visual craft regression contract.

## Capabilities

### New Capabilities

- `m18-visual-craft-system` — acceptance scenarios for the 50 M18 craft items and the no-migration and versioned-preference invariants.

### Modified Capabilities

- `studio-craft-and-themes` — five themes, the semantic token ladder and contrast gate, symmetrical edge handles, a single-row Build header, the named layer scale, motion tiers, paper grain, the dock stack, craft primitives and tightened structural invariants.

## Impact

Frontend only. No database migration, Go endpoint, Go dependency or npm dependency is added, and `weft doctor --json` keeps `schema_version` 11. Persistence reuses `creator_projects.cover_asset_id`, existing tag, metadata and audio endpoints, Markdown frontmatter and versioned `weft-*:v1` keys. Three existing tests receive deliberate, one-line fixture or assertion updates (listed in the design); every other selector, class and route contract the 36 Vitest files assert is preserved. [Design](design.md) · [Tasks](tasks.md) · [Design system](../../../docs/m18-visual-design-system.md) · [50-item blueprint](../../../docs/m18-50-details-blueprint.md) · [Product critique](../../../docs/m18-product-critique-and-polish.md)
