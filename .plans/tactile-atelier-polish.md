# Tactile Atelier — whole-product polish (material, light, typography)

## Goal

Make Weft Studio feel like a well-lit desk instead of a flat web app: paper that has an edge and a shadow, ink that has weight, glass that floats, and type that reads like a publication. One coherent system across all five themes, applied surface by surface, with no change to behaviour, routes, API contracts, test ids or accepted interactions.

The request: "自由发挥打磨整个产品，拟物感，提有质感和排版，安排 herdr gpt 6.3 astra persistent 推进". The model is pinned by the owner (`codex gpt-6.3-astra`), which is an explicit override of the usual tiering.

**Freedom is limited to the undetermined space.** Visual expression of surfaces (material, light, type, spacing rhythm, empty states, micro-motion) is open. Accepted designs, interaction habits, business semantics and interface contracts are not (see *Protected decisions*).

### Design direction (one archetype, five themes)

| Theme | Archetype (tactile-editorial-ui) |
| --- | --- |
| `light` | warm-paper editorial: bone paper, black ink, one terracotta signal |
| `dark` | obsidian darkroom: charcoal sheets, warm highlights, deep contact shadows |
| `sage` / `sand` | botanical / archival: cool-green and warm-sand paper stocks |
| `midnight` | midnight azurite: blue-black sheets, cool edge light |

- **One light source**, top-left. Raised things catch light on the top and left edge and fall into shade at the bottom and right. Depth is a theme input (`--depth`), so dark themes get deeper contact shadows and a much fainter highlight.
- **Three honest materials.** Paper (cards, sheets, the canvas), ink (primary action, selected index tab, code stage), glass (floating bar, popovers). No fourth material.
- **Type does the hierarchy.** Serif for titles, numerals and pull-quotes; sans for UI text; mono for kickers, folios, shortcuts and metadata. Fewer boxes, more hairlines and whitespace; no box-in-box borders.
- **Foundation is done** and lives in `studio/src/styles/atelier.css` (tokens `--edge-hi/lo`, `--lift-1/2/3`, `--deboss`, `--press`; classes `.at-paper/-sheet/-float/-well/-ink/-press/-stack/-mat/-fold` and the type roles `.at-kicker/-display/-section/-title/-standfirst/-numeral/-folio/-caption/-rule`). The five themes already route `--shadow-*` through it, so every card, stage and popover is lifted already. `.weft-kbd` is a keycap. Lanes adopt this vocabulary by name; they never hard-code shadow colours.
- **No new runtime dependency.** The tactile-editorial skill permits `motion/react`; this repo already has in-house pointer and spring hooks (`usePointerMotion`, `useSpringPointer`, `MagneticFace`, `Spotlight`), React is aliased to Preact compat in production and the app is local-first and size-conscious. Deviation noted for the report.

## Protected decisions (not up for restyling)

- Floating Agent bar is the fixed two-row, solid, `rounded-2xl`, 640px box. Only paint inside that geometry may change (surface, shadow, type).
- Unified model menu, history-share strip and session bar keep their structure and behaviour.
- Quick Look docks beside the global Agent sidebar; the `i` / Pixel Loupe behaviour and the z-ladder (`--z-lightbox-stage` 58 < agent bar 60 < lightbox 65) stay.
- The container-layout contract stays (no `lg:/xl:/2xl:` viewport utilities in `features/**`; container queries only on leaf wrappers).
- Every `data-testid`, ARIA role/label, keyboard shortcut, route, API call and i18n key stays. New copy goes in a new `studio/src/i18n/<lane>Copy.ts` with zh-CN and en keys plus a parity test.
- Theme ids and token names stay (additive only). `--accent` (the ink) and `--signal` (the one accent colour) keep their roles.
- No new dependency, no network font, no hard-coded colour outside tokens, non-test `.tsx` ≤ 400 lines, no native `<select>`.
- Animate only `transform`, `opacity`, `clip-path` (and CSS custom properties throttled by rAF). Every new motion has a `prefers-reduced-motion` fallback and respects `[data-reduced-motion="true"]`.

## File Plan & Leases

Lanes work in isolated plain copies under `/tmp/weft-polish/lanes/<lane>/` (not git worktrees: the tree has ~600 uncommitted files that a worktree would not carry, and nothing may be committed without the owner's say). Each lane only edits files in its lease; port-back checks the lease and 3-way merges.

`studio/src/index.css`, `studio/src/styles/atelier.css` and `studio/src/design/**` belong to the orchestrator. A lane that needs a global rule writes the exact CSS under "Core change requests" in its report. The one exception is the `.weft-prose*` block of `index.css`, which belongs to L4.

### Wave 2

| Lane | Owns |
| --- | --- |
| **L1 controls & frame** | `studio/src/components/ui/**`, `studio/src/app/studioMotion.css`. `PageFrame` header (kicker, serif title, standfirst), `Button`, `Input`, `SegmentedPill`, `Switch`, `Checkbox`, `Badge`, `Modal`, `Toast`, `Tooltip`, `ContextMenu`, `CustomSelect*`, `EmptyState`, `Skeleton`, `Disclosure`, `ShortcutsModal` |
| **L2 shell** | `studio/src/app/**` except `studioMotion.css`. Left rail, pinned spaces, query bar, search capsule, right drawer host chrome (tabs as index tabs), mobile nav, command palette, quick create, theme switcher, `desktopChrome.css`, `railMotion.css` |
| **L3 library & media** | `studio/src/features/vault/**` (not `lightboxLayout.ts`, `useLightboxDrawerDock.ts`, or any hook/logic file). Cards, tiles, deck / ledger / timeline, stacks, Quick Look chrome, `paperReader.css`, `editorialCards.css`, `libraryWorkspace.css`, `fanningFolder.css`, `paperDrag.css`, `triageDeck.css` |
| **L4 reading & editing** | `studio/src/components/markdown/**`, `studio/src/features/build/**`, the `.weft-prose*` block of `index.css`. Prose, standfirst, drop cap, pull-quote, callouts, three-line tables, ink-stage code, build chrome and header |

### Wave 3 (after wave 2 is merged and the baseline refreshed)

| Lane | Owns |
| --- | --- |
| **L5 agent surfaces** | `features/ai/{AgentThreadView,AgentThreadBubble,AgentStreamTimeline,AgentRunTimeline,AgentExecutionCaption,AgentSessionBar,AgentComposerTopRail,AgentStarterPrompts,AgentCardRow,FloatingAgentBar,FloatingAgentIslandParts,FloatingAgentPickers,FloatingContextChip,FloatingEntityIsland,ComposerInlineMirror,ComposerMentionList,AgentMentionPopover,AgentMentionResults,OutputFormatChips,ModelMenu,HistoryShareStrip,ProposalDiffCard,DispatchConfirmBar,ContextBudgetMeter,EntityChipPreview,SlashCommandPreview,AiDockPanel,AiDockJobsTab,AgentMarkdownComposer,RichMentionComposer}.tsx`, `composer.css`, `agentDock.css` (paint only) |
| **L6 work surfaces A** | `features/tasks/**`, `features/topics/**`, `features/tags/**` |
| **L7 work surfaces B** | `features/insights/**`, `features/music/**` |
| **L8 work surfaces C** | `features/search/**`, `features/playbook/**`, `features/prototypes/**`, `features/{sync,share,auth,capsule}/**`, `viewer/**`, and the AI admin files `features/ai/{AiHubPage,McpPanel,ExternalMcpPanel,SkillsPanel,AutomationRulesPanel,RuleCreateModal,RemoteAcpPanel,RemoteAcpSecurityLab,RemoteNodeCard,RemoteNodeEnrollModal,ProvidersPanel,AgentManagerPanel,AgentEditModal,AgentPromptLibrary,AgentQuickTest,LiveEventFeedCard,DecisionEvalPanel,DecisionLensControls,DecisionMatrixModal,DecisionRadarChart,AssetComparisonDialog,PlaybookPromptSection,ModelSelect,AgentVisualPresets}.tsx` |

`features/monetize/**` is being deleted by `export-only-sharing` and is out of scope. Go, API and i18n core files are out of scope.

### Wave 4

Independent design review (Astra `high`, read-only) of the merged result across five themes and two viewports, one fix lane per cluster of findings, then docs, spec and changelog by the orchestrator.

## Worker Dispatch Tier

| Lane | Worker | Notes |
| --- | --- | --- |
| L1–L8 | `codex gpt-6.3-astra`, `model_reasoning_effort=medium`, `-s workspace-write -a never` | Pinned by the owner. Never `xhigh` for coding, never `gpt-6.2`. |
| Review | `codex gpt-6.3-astra`, `high`, `-s read-only` | Wave 4, read-only. |
| Orchestrator | this session | Briefs, port-back with lease checks, independent verification, real-browser QA, docs. |

At most four panes at a time. After two reconnect or capacity failures on one worker the orchestrator reduces concurrency or takes over that lane. The workers' sandbox cannot bind localhost or launch a browser (probed), so the orchestrator builds each lane, renders it and drops screenshots into `<lane>/.shots/` for the worker to view and critique.

## Verification

Per lane, from the lane's `studio/`: `npx tsc --noEmit && npx eslint . && npx vitest run && npx vite build --outDir .tmp-dist --emptyOutDir`, all exit 0.

After port-back, in the real tree (`studio/`): the same gates plus `npx vitest run src/design` (token, contrast, motion, layout and atelier contracts). Build only into `/tmp`.

Real-browser QA with the mock API harness (see the project memory `weft-studio-browser-smoke-without-daemon`): per lane at 1440×900 and 390×844, across the five themes, with and without `prefers-reduced-motion`; zero console errors; `scrollWidth <= clientWidth` on page roots at 390px; touch targets ≥ 44px on mobile; no new horizontal overflow. Visual check against the direction above, not just "it renders".

Evidence goes under `temp/integration-test-runs/` (redacted) and the report uses the `auto-report` three-section format.

## Out of this plan

WebKit / WKWebView desktop shell and a real daemon end to end were never exercised in this session; `scripts/share-e2e.sh` is untouched. Nothing is committed.

## Outcome (2026-12-20)

**Done and merged into the working tree (nothing committed).**

| Step | Result |
| --- | --- |
| Foundation | `studio/src/styles/atelier.css`, shadow aliases of the five themes, `.weft-kbd` keycap, `design/atelierContract.test.ts`, docs §4.11 |
| Wave 2 (L1 controls, L2 shell, L3 library, L4 reading) | two refinement rounds each (screenshots fed back), L4 a third; merged after independent gates |
| Wave 3 (L5 agent, L6 tasks/topics/tags, L7 insights/music, L8 search/playbook/prototypes/AI admin/sync) | two refinement rounds each, merged after independent gates |
| Independent review (Astra `high`, report only) | 18 findings, no P0. Fixed in a third round: dark Kanban separation, over-boxed filter strip and inspector, faint waveform, dark code wells, quiet dark selected states, mobile tab overflow cue, dark empty states, mobile library footer, KPI plate separation. Not changed, with reasons: content hidden behind the fixed bars (the scroll end clears the bar and the dock: measured 8px, 55px, 104px, 152px), Library and Kanban headers (the Zen top bar owns that chrome, accepted M18 design), white prototype preview in dark themes (the prototype's own content in a sandboxed iframe), Build toolbar weight, mobile playlist icon |
| Orchestrator fixes after review | `.at-press` made transform-free (it moved hit areas and fought the shell's press motion), paper-theme shadow depth raised to 1.15 / 1.25 / 1.2, an undefined `--dur-panel` that silently disabled the Insights chart rise, four unused `container-type` page-level wrappers removed |

Gates on the merged tree: `tsc --noEmit` 0, `eslint .` 0, `vitest run` 160 files / 1248 tests, `vite build` 0, `openspec validate tactile-atelier-polish --strict` valid. Numeric probe (12 routes x 5 themes x 2 viewports = 120 combinations) against the pre-change baseline: 0 regressions in horizontal overflow, console errors, clipped text and touch targets under 44px.

**Open follow-ups.** WebKit/WKWebView and a real daemon were not exercised. About 80 touch targets per page under 44px at 390px existed before this change and are untouched (the Library is the worst). Three tests are timing sensitive and fail intermittently under full-suite load, before and after this work (`CapsuleApp` loupe overlay, `PaperStackAndTriage` keyboard triage, `SpatialCanvasM14` board switching): one of five full runs on the pre-lane base failed, five of five passed on the merged tree, each passes alone. Evidence: `temp/integration-test-runs/tactile-atelier-polish-20261219T164100Z` (passed) and `...T162547Z` (the flaky failure, kept on purpose). Lane CSS uses a handful of `!important` declarations to beat Tailwind utilities (11 in `prototypesCraft.css`, 4 in `aiAdminCraft.css`).
