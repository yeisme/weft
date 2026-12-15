# M18 tasks

## 0. Wave 0 · Contract seed (sequential, one owner, before any lane forks)

- [ ] 0.1 Replace the four theme blocks in `studio/src/index.css` with the verified five-theme token table from `docs/m18-visual-design-system.md` §2, make `--bg-elevated` a real token, add `--signal-fg`, `--line-control`, `--focus-halo`, `--code-stage`, `--code-ink`, `--code-syn-*` and per-theme `--grain-url`, and remove the 15 dead alias tokens.
- [ ] 0.2 Add the global radius, type, motion and layer tokens, the `.weft-paper`, `.weft-skeleton`, `.weft-kbd` and `.weft-dynamic-pill` utilities, the opaque `:focus-visible` ring and the reduced-motion, print and `forced-colors` fallbacks.
- [ ] 0.3 Extend `studio/src/state/ui.ts` with the `midnight` theme, `zenMode`, the `collapsed` default for profiles without a stored `weft-right-drawer-mode`, and the top-bar slot flag; add `theme.midnight` to `zh-CN.ts` and `en.ts`.
- [ ] 0.4 Add `Skeleton.tsx`, `Tooltip.tsx`, `EmptyState.tsx`, `DynamicPill.tsx`, `TopBarSlot.tsx`, `useDockStack.ts` and `useSwipeDismiss.ts` under `studio/src/components/ui/` with unit tests, plus the shared `studio/src/i18n/m18CraftCopy.ts` bilingual module and its parity test.
- [ ] 0.5 Add `studio/src/design/themeContrast.test.ts`, which parses the five theme blocks from `index.css` and enforces the WCAG gates, and sync the `THEMES` fixture in `musicTint.test.ts` to the M18 values plus `midnight`.
- [ ] 0.6 Add `studio/src/design/swatches.ts` (the 12 verified identity swatches with zh/en names) and `studio/src/design/stageColors.ts` (one stage map for asset and project stages), and document the `application/x-weft-asset-ids` multi-select drag payload next to the existing single-id type.
- [ ] 0.7 Gate: `npm run lint && npm run typecheck && npm test && npm run build` pass with 284 or more tests, and no shared file changes after this merge without the integration owner.

## 1. Wave 1 · Lane 1 · Shell, chrome and mobile (#01–#08, #43, #44, #46–#48)

- [ ] 1.1 Apply `.weft-paper`, the specular edge and the surface ladder to the shell surfaces (#01) without changing the `weft-shell` class string.
- [ ] 1.2 Rebuild `TopQueryBar` into three zones with borderless icon actions, host `TopBarSlot`, add `TopDisplayPopover` for view mode, density and sort, and keep `toggle-filter-strip`, `library-zoom-slider`, `theme-switcher-btn`, `top-capture-btn` and the `Agent` button mounted (#02).
- [ ] 1.3 Add `PinnedSpacesGrid` and collapsible groups persisted in `weft-left-rail-sections:v1`, keeping the three-button rail header and every `left-rail-*` id, and make folder drops read `application/x-weft-asset-ids` so a multi-select drag adds every asset (#03, #15).
- [ ] 1.4 Add `VaultOverviewPanel` to `RightDrawerHost` for the no-selection state (#04).
- [ ] 1.5 Rebuild `CommandPalette` as a two-pane dialog with `CommandPalettePreview`, bind `⌘K` and `⌘P` to it and keep `/` on the inline query (#05).
- [ ] 1.6 Adopt `DynamicPill` and `useDockStack` for the shell-owned docks and the phone tab bar (#06).
- [ ] 1.7 Make both edge handles `6px` sensor plus `20px × 64px` pill with the proximity glow and shortcut Tooltip through a shared `EdgePeekHandle` (#07).
- [ ] 1.8 Add the sliding `SegmentedPill` indicator, card hover physics and the stacked `ToastViewport` deck with `role="alert"` errors and phone-safe placement (#08).
- [ ] 1.9 Float `MobileBottomNav` as a glass capsule with a sliding active pill while keeping `md:hidden`, `safe-area-inset-bottom` and `--mobile-nav-h` (#43).
- [ ] 1.10 Move `MobileBottomSheet` onto `useSwipeDismiss` with the grabber, velocity dismissal, spring back and exit animation (#44).
- [ ] 1.11 Generate and wire `icon-192.png`, `icon-512.png`, `icon-512-maskable.png` and `apple-touch-icon.png`, keeping the SVG icon and no service worker (#46).
- [ ] 1.12 Rebuild `ThemeSwitcher` with five live preview cards, `menuitemradio` semantics and arrow keys, and add `midnight` to the palette's theme action (#47).
- [ ] 1.13 Roll out `Skeleton`, `Tooltip` and the `44px` `Button` size on shell surfaces and give `Modal` a focus trap, initial focus and `aria-labelledby` (#48).
- [ ] 1.14 Replace `TOPIC_COLORS` in `QuickCreateModal.tsx` with the shared swatches.

## 2. Wave 1 · Lane 2 · Gallery and lightbox (#09–#16, #22, #45)

- [ ] 2.1 Remove every second border from Library cards and align media radii with the tile (#09).
- [ ] 2.2 Make image and video cards full-bleed with hover or focus captions while keeping `image-caption-<id>` mounted (#10).
- [ ] 2.3 Add the paper note card, ink-stage code card and magazine bookmark card as extracted components (#11–#13).
- [ ] 2.4 Add `LibraryColorRibbon` and swatch copy with `weft-color-format:v1` (#14).
- [ ] 2.5 Add the hover star scrub and `DragStackGhost` with the multi-id payload (#15).
- [ ] 2.6 Lift `AssetLightbox` to layer `65` and add the ambient glow, `LightboxFilmstrip`, the zoom pill, the compare divider and the phone sheet rail (#16).
- [ ] 2.7 Redesign `AudioCardPreview` as a tinted artwork card while keeping the audio test ids and the progress width contract (#22).
- [ ] 2.8 Add `MobileAssetSheet` mounted from `LibraryPage` below `768px` (#45).
- [ ] 2.9 Adopt `useDockStack` in `LibraryBatchDock`, restore the tile focus ring, and update the `LibraryWorkspace.test.tsx` fixture to `rightDrawerMode: 'pinned'`.
- [ ] 2.10 Replace the hard-coded stage colours in `AssetCardPreview.tsx` with `stageColors.ts`, and the dot colours in `SmartFolderModal.tsx` and `LibraryWelcomeCanvas.tsx` with the shared swatches.

## 3. Wave 1 · Lane 3 · Music (#17–#21, #23, #24, sheet gesture of #44)

- [ ] 3.1 Add `MusicListenNow` with the featured card and the recent shelf from `last_played_at` and `play_count` (#17).
- [ ] 3.2 Extract `MusicTrackRow` with the `44×44` artwork, hover play, equalizer, album column and spec label (#18).
- [ ] 3.3 Add `useAudioAnalyser` and `AudioSpectrumCanvas` with the desktop-only Web Audio rule and the `waveform_peaks` fallback (#19).
- [ ] 3.4 Add the Vinyl segment with `VinylDiscArtwork` and `FluidPaletteBackdrop`, keeping `music-tonal-sheet` and `inset-0` (#20, #21).
- [ ] 3.5 Add the volume slider, `SleepTimerMenu` and `MiniLyricsPill` to `FloatingMiniPlayer` through `useDockStack` while keeping its pinned offset classes (#23).
- [ ] 3.6 Add lyric selection, `LyricPosterModal` and the poster renderer with download and Save to Library (#24).
- [ ] 3.7 Move `NowPlayingSheet` onto `useSwipeDismiss` (#44).

## 4. Wave 1 · Lane 4 · Build and Markdown (#25–#32)

- [ ] 4.1 Render the single-row header through `TopBarSlot` with width-based overflow, keep every `build-*` control id mounted, add `ProjectCoverBanner` with `icon` and `cover_y` frontmatter, and update the `build-header-row-2` assertion (#25).
- [ ] 4.2 Add `DocumentTypographyPopover` with `weft-doc-typography:v1` (#26).
- [ ] 4.3 Add the `<nav>` `MarkdownOutlineRail` (#27).
- [ ] 4.4 Add the `⇧⌘F` Zen toggle and paragraph focus with `weft-zen-focus:v1` (#28).
- [ ] 4.5 Restyle `AssetRefChip` and wikilink chips as warm neutral chips with a `200ms` hover or focus preview (#29).
- [ ] 4.6 Add `/bookmark`, `BookmarkBlock` and the shared `CalloutShell` with animated collapse (#30).
- [ ] 4.7 Add `DocumentStatusBar` in Live mode (#31).
- [ ] 4.8 Add `revisionDiff.ts`, `RevisionDiffView` and restore confirmation to `ProjectRevisionsDrawer` (#32).
- [ ] 4.9 Extract `useProjectDraft` and `ProjectDocumentBody` so `ProjectEditor.tsx` and `ProjectRevisionsDrawer.tsx` end at or below 360 lines.

## 5. Wave 1 merge and preview

- [ ] 5.1 Merge Lanes 1–4 in the order 1, 2, 3, 4 after each lane's gates pass, then run the full Studio and Go gates.
- [ ] 5.2 Run the dual-viewport five-theme browser pass on `/library`, `/music`, `/build`, `⌘K` and the phone shell, and capture redacted evidence before Wave 2 starts.

## 6. Wave 2 · Lane 5 · Canvas, topics, tags, insights and search (#33–#38)

- [ ] 6.1 Add the zoom-stepped dot lattice, `smartGuides.ts` with `CanvasSmartGuides` and the bottom-right `CanvasZoomIsland` (#33).
- [ ] 6.2 Add paper sticky tokens, frames that move their contents, audio nodes and `Delete`/`Backspace` removal with undo (#34).
- [ ] 6.3 Add `TopicMoodboardCover` and the research watch status dot (#35).
- [ ] 6.4 Add `TagCloud`, the 12-swatch tag palette and confirmed magnetic merge (#36).
- [ ] 6.5 Add the KPI sparklines and the 30-day `ActivityHeatmap` (#37).
- [ ] 6.6 Add grouped results, `SearchPreviewPane` and `useSearchKeyboard`, storing only submitted queries in recents (#38).
- [ ] 6.7 Replace the colour presets in `topicHelpers.ts`, `TagsToolbar.tsx` and `SearchFilterPopover.tsx` with the shared swatches, and delete the stale `var(--chart-N, #hex)` fallbacks in the Insights charts.

## 7. Wave 2 · Lane 6 · Agent, empty states, shortcuts and regression contract (#39–#42, #49, #50)

- [ ] 7.1 Render assistant replies as borderless editorial prose with a right-aligned user well and one `AgentStepTimeline` (#39).
- [ ] 7.2 Add the context chip and two quick actions to `FloatingAgentBar` while keeping `opacity-65` and its test ids (#40).
- [ ] 7.3 Add `ProposalDiffCard` with word-level highlights, per-proposal checkboxes and one batch undo entry (#41).
- [ ] 7.4 Sweep the remaining `border-dashed` empty boxes outside Lane 5's lease to `EmptyState` (#42).
- [ ] 7.5 Rebuild `ShortcutsModal` as a filtered keycap overlay generated from the bound shortcut table (#49).
- [ ] 7.6 Add `studio/src/design/m18VisualCraft.test.ts` and the matching `scripts/release-verify.sh` structural guards (#50).

## 8. Release verification

- [ ] 8.1 Run `cd studio && npm run lint && npm run typecheck && npm test && npm run build` and the `CGO_ENABLED=0` Go gates, and confirm `weft doctor --json` still reports `schema_version` 11.
- [ ] 8.2 Run `bash scripts/release-verify.sh` and `openspec validate m18-visual-craft-overhaul --strict`.
- [ ] 8.3 Run the final dual-viewport pass at `1440×900` and `390×844` for all five themes in `zh-CN` and `en` across all eleven routes with zero horizontal overflow, zero console errors and all phone targets at least `44px`.
- [ ] 8.4 Update README and prepend the v1.8.0 changelog entry.
