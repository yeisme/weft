# Tactile Atelier polish

## Why

Weft Studio was calm, warm and clean, but flat. Cards, buttons, inputs and menus shared one thin shadow, so nothing felt like a material; page titles were 15px sans; KPI figures, kickers and counters shared the same sans face; the dark themes had a white outline instead of depth; and the shell was one coplanar surface. The owner asked to polish the whole product for a skeuomorphic feel, better texture and better typography, within the designs and interactions already accepted.

## What Changes

- A shared material layer, `studio/src/styles/atelier.css`: one light source (top-left), three materials (paper, ink, glass), derived bevel and lift tokens, opt-in `.at-*` classes and publishing type roles. Each theme supplies four inputs and the existing `--shadow-*` aliases point at the derived stacks, so every card, stage and popover is lifted without component edits.
- Typography carries the hierarchy: serif page titles and numerals, mono kickers, folios and counters, a standfirst and short rule under page headers, real system font stacks behind `font-serif`, `font-sans` and `font-mono`, keycap `<kbd>`.
- A desk-and-sheet shell: the stage and the right drawer are separate sheets on the desk, drawer tabs are index tabs, pinned spaces and theme previews are paper tiles.
- Tactile controls: ink slab primary button, raised paper secondary, pressed-in wells for inputs and tracks, physical switch and checkbox, held sheets for menus, modals and toasts.
- Surfaces by area: library and media (print mats, record sleeves, dog-ears, ledger, glass Quick Look bars), reading and editing (editorial prose, ink-stage code, three-line tables), Agent (slips, ledger rows, held popovers), planning (index-card kanban, folder topics, letterpress tags), Insights and Music, search, playbook, prototypes, AI admin, share and sync.
- A contract test locks the foundation, and the docs record the vocabulary and the rules.

No behaviour, route, API, i18n key, test id or accepted interaction changes. No new runtime dependency and no network font.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `visual-craft-system`: adds the material and light model, publication type roles, the desk-and-sheet frame, tactile controls and editorial prose requirements.

## Impact

- **New code:** `studio/src/styles/atelier.css`, `studio/src/design/atelierContract.test.ts`, small lane-owned CSS files (`features/{tasks,topics,tags}/atelier*.css`, `features/ai/aiAdminCraft.css`, and similar).
- **Changed:** about 140 Studio files, almost all class names and CSS. `index.css` only re-points the shadow aliases of the five themes, upgrades `.weft-kbd` and rewrites the `.weft-prose*` block.
- **Behaviour:** none. `PageFrame` gains an optional `kicker` prop with no effect when omitted.
- **Docs:** `docs/visual-design-system.md` §4.11, CHANGELOG.
- **Not verified here:** the WebKit desktop shell (WKWebView) and a real daemon. Mobile touch targets below 44px that existed before this change are unchanged.
