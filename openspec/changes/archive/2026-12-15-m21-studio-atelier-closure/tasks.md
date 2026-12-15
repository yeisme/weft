# M21 acceptance

## 1. Design contracts

- [x] 1.1 Add a shell layout contract covering the three-zone top bar, its 48px desktop and 56px phone heights, the in-bar read-only pill and the collapsed-by-default inspector (`AtelierShell.test.tsx`).
- [x] 1.2 Add a motion policy contract covering the four shared durations, easing tokens and the reduced-motion fallback of every shared motion surface (`motionPolicy.test.ts`), and bar raw millisecond literals on shared surfaces.
- [x] 1.2b Add a token contract (`tokenContract.test.ts`) after a read-only review found three `/music` headings referencing a `--text-*` scale that was never defined; add the nine-level UI type scale, replace two unnamed layers above the toast lane with `--z-nested-popover` and `--z-modal`, and return the card-hover and music-sheet animations to the duration tiers.
- [x] 1.3 Confirm the five-theme WCAG contrast gate, the 400-line structural guard and the dock-stack collision policy still pass after the shell work.

## 2. Spatial Canvas

- [x] 2.1 Share one spacing constant across the dot grid, snap grid and smart guides.
- [x] 2.2 Use pointer capture and handle `pointercancel` for node and viewport dragging.
- [x] 2.3 Add an undoable `Delete`/`Backspace` removal that stays inert inside editable fields.
- [x] 2.4 Require an explicit, undoable action to delete an edge.
- [x] 2.5 Move and arrange a frame together with the nodes it contains.
- [x] 2.6 Persist and restore the viewport per board under a versioned key.
- [x] 2.7 Color sticky notes from the shared paper swatches.
- [x] 2.8 Surface exactly one Canvas -> Build next-step action.

## 3. Topics, Search, Insights and Tags

- [x] 3.1 Build topic covers from linked assets and show a labeled research-watch status.
- [x] 3.2 Record recent searches only on commit and support full keyboard navigation.
- [x] 3.3 Order Insights as Pulse, KPI, trend and relationship charts with token-only colors.
- [x] 3.4 Offer only the shared swatches in every tag and group color picker.
- [x] 3.5 Confirm tag merges and apply auto-classify proposals per item through the undo store.

## 4. Build, Library and Music

- [x] 4.1 Show one publish next step for realized and monetized projects and keep it out of the overflow menu.
- [x] 4.2 Require confirmation and save the current draft before a revision restore.
- [x] 4.3 Keep asset cards to one structural border with full-bleed media, `--star` ratings and an explicit zoom reset.
- [x] 4.4 Add the Listen Now stage, a persisted volume control and a gesture-gated desktop spectrum.

## 5. Documentation and verification

- [x] 5.1 Publish this OpenSpec package and the closure guide.
- [x] 5.2 Update the architecture, creator workflow and audio guides plus `README.md` and the changelog.
- [x] 5.3 Run the Studio typecheck, lint, full test suite and build, the pure-Go suite and strict OpenSpec validation of this change, `m15-agent-ux-oauth-sync-dual-runtime` and `studio-craft-and-themes`.
- [x] 5.4 Run real-browser visual QA across five themes at 1440×900 and a phone at 390×844 and record console errors, overflow and dock overlap. Found and fixed one sub-44px touch target in the top bar that layout-free tests could not detect.
