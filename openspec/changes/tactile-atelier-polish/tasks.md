# Tactile Atelier polish acceptance

Plan, leases and the dispatch log are in [`.plans/tactile-atelier-polish.md`](../../../.plans/tactile-atelier-polish.md). Nothing here is committed; the working tree also holds unrelated in-flight work.

## 1. Foundation

- [x] 1.1 `studio/src/styles/atelier.css`: tokens, derived stacks, `.at-*` materials and type roles; theme inputs for all five themes; font stacks behind `font-serif`, `font-sans`, `font-mono`.
- [x] 1.2 `index.css`: the six shadow aliases of every theme reference the derived stacks; `.weft-kbd` is a keycap; mono stack from `--font-mono`.
- [x] 1.3 `design/atelierContract.test.ts`: inputs per theme, no literal colour in aliases or derived stacks, shared classes present, press state transform-free, no non-compositor animation.
- [x] 1.4 `docs/visual-design-system.md` §4.11 (and the page-title note in §3.2).

## 2. Lanes (all merged, each verified independently before merge)

- [x] 2.1 L1 controls and `PageFrame` (`components/ui/**`).
- [x] 2.2 L2 shell: desk and sheet frame, rail, index tabs, palette, mobile dock, theme previews (`app/**`).
- [x] 2.3 L3 library and media (`features/vault/**`).
- [x] 2.4 L4 reading and editing (`components/markdown/**`, `features/build/**`, the `.weft-prose*` block).
- [x] 2.5 L5 Agent surfaces (paint only).
- [x] 2.6 L6 tasks, topics, tags.
- [x] 2.7 L7 insights and music.
- [x] 2.8 L8 search, playbook, prototypes, AI admin, sync, share, auth, capsule, viewer.

## 3. Verification

- [x] 3.1 `tsc --noEmit`, `eslint .`, `vitest run` (160 files, 1248 tests) and `vite build` pass on the merged tree.
- [x] 3.2 Numeric probe over 12 routes x 5 themes x 2 viewports: no horizontal overflow, no console errors, no new small touch targets, no new clipped text.
- [x] 3.3 Real-browser contact sheets for all five themes at 1440x900, mobile at 390x844, Quick Look beside the Agent drawer.
- [x] 3.4 Independent design review: 18 findings, no P0; the real P1/P2 items fixed, the rest declined with reasons (see the plan's Outcome).
- [x] 3.5 `openspec validate tactile-atelier-polish --strict`.
- [x] 3.6 Redacted evidence saved under `temp/integration-test-runs/tactile-atelier-polish-20261219T164100Z` (all seven steps exit 0). The earlier run `...T162547Z` is kept: it failed one timing-sensitive test (`PaperStackAndTriage` keyboard triage) under full-suite load; the same suite also flaked once in five full runs on the pre-lane base (`SpatialCanvasM14`) and passed 5/5 on the merged tree.
