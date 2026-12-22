# Tactile Atelier polish: design

## 1. Light and tokens

**One light source, top-left.** A raised surface catches light on its top and left edge and falls into shade on its bottom and right edge. Everything is derived from four per-theme inputs:

| Input | Meaning |
|---|---|
| `--shadow-rgb` | colour of the shade (warm brown for `light` and `sand`, green-black for `sage`, black for `dark`, blue-black for `midnight`) |
| `--hi-rgb` | colour of the light |
| `--depth` | shadow strength multiplier (1.15 to 1.25 on paper themes, 2.1 and 2.3 on `dark` and `midnight`) |
| `--hi-strength` | highlight strength (1 on paper, 0.085 and 0.09 on dark themes: a strong highlight on a dark surface reads as a white outline) |

Derived once, in `atelier.css`: `--edge-hi`, `--edge-lo` (bevel), `--lift-1/2/3` (contact + ambient + penumbra shadow, three heights), `--deboss` (pressed in, with a lip of light under it), `--press`. The six existing aliases (`--specular-top`, `--shadow-card`, `--shadow-card-hover`, `--shadow-stage`, `--shadow-float`, `--shadow-popover`) now reference these in all five themes, so every `weft-card`, `weft-stage`, `weft-popover` and `weft-glass*` is lifted without a component edit. A sixth theme needs four lines.

## 2. Materials

Paper (`.at-paper`, `.at-sheet`, `.at-stack`, `.at-mat`, `.at-fold`), ink (`.at-ink`) and glass (`.at-float` over the existing glass tokens). `.at-well` is paper pressed into paper. `.at-press` marks a pressable surface: it only changes state (`--press` inset shadow while held). It has no transform and no transition. That is deliberate: the shell motion system already owns `transform` on the magnetic button face (0.97), on plain buttons (0.98) and on card tilt, transforms from two classes do not compose, and the Studio spec requires that a primary button's hit area does not move. The first draft of `.at-press` lifted by 0.5px and scaled on press; it was dropped for these reasons (and because half-pixel transforms blur text on 1x displays).

## 3. Type

Serif (`--font-serif`: New York, Iowan Old Style, Charter, Songti SC, Noto Serif SC as fallbacks) for page titles, section and card titles, KPI numerals, pull-quotes; sans for UI text; mono for kickers, folios, counters, keycaps and code. Chinese text never gets letter-spacing; tracked kickers are Latin or numerals. Page headers: optional kicker, serif title (`--text-section`), standfirst, short rule. A kicker never repeats the title: pages use the rail group names that already exist in the i18n catalogue ("工作台", "创作流"). The documented scale in `docs/visual-design-system.md` §3.2 lists `--text-title` for page titles; page headers now use `--text-section` serif and §3.2 and §4.11 say so.

## 4. The frame

The shell colour is the desk (`--bg-shell`). The stage and the right drawer are sheets on it: an inset reveal of the desk, a hairline, a lit top/left edge and a contact shadow from the same light. The rail is a board beside them. Drawer tabs are index tabs: the active tab belongs to the sheet below it, inactive tabs are recessed. No container is created on the stage (the container-layout contract is unchanged); Quick Look still renders inside `<main>` and the Floating Agent bar keeps its fixed geometry.

## 5. Surfaces

Each lane composed the shared vocabulary for its area and wrote only presentation: class names, new lane-owned CSS inside `@layer components`, and wrappers that do not change semantics. Notable decisions:

- **Controls** (`components/ui`): primary button is `.at-ink` on the existing `MagneticFace` (pointer-follow kept); inputs and select triggers are wells; the segmented thumb is a raised paper chip moved by `transform` only.
- **Library and media**: the print mat is the card chrome (the outer border is dropped where a mat applies, to avoid three nested frames); captions get a real single-line ellipsis; the 3D flip and page-turn behaviour is untouched.
- **Reading**: serif headings, body stays sans for CJK, a measure of about 68ch (34 to 38em for Chinese), lead paragraph after an H1, an opt-in drop cap, pull-quotes instead of boxed quotes, callouts as paper notes with a coloured spine, three-line tables with numerals aligned with their headers, fenced code on the ink stage with a lit edge in every theme.
- **Agent**: paint only inside the fixed two-row composer; user messages are paper slips, tool calls are ledger lines with small status LEDs.
- **Work and admin surfaces**: trays and index cards for tasks, folder tabs for topics, letterpress tags, report plates for Insights, a deck for Music, module cards with an LED and a text label for MCP and providers.

## 6. Decisions and deviations

- **No `motion/react`.** The tactile-editorial skill allows adding a gesture-physics library. Studio already has `usePointerMotion`, `useSpringPointer`, `MagneticFace` and `Spotlight`, React is aliased to Preact compat in production, and the app is local-first and size-conscious. No dependency was added.
- **Isolated lane copies instead of git worktrees.** The tree held about 600 uncommitted files that a worktree would not carry, and nothing may be committed without the owner. Lanes worked in plain copies with a frozen base, file leases and a 3-way port-back (`.plans/tactile-atelier-polish.md`).
- **Workers cannot see.** The Codex sandbox cannot bind localhost or launch a browser (probed), so the orchestrator built every lane, rendered it in a real browser in five themes at two viewports and fed the screenshots back for refinement rounds.

## 7. Verification

- `npx tsc --noEmit`, `npx eslint .`, `npx vitest run` (160 files, 1248 tests with the new contract) and `vite build` on the merged tree; every lane also passed them independently before merge.
- A numeric probe per route, theme and viewport (120 combinations) compared with the pre-change baseline: horizontal overflow, console errors, touch targets under 44px, clipped text. No regression; 100 pages now use a serif page title.
- Human-eye review of contact sheets for all five themes, plus an independent design review (see the report in `temp/integration-test-runs/`).

## 8. Risks

- Layered shadows are three to four box-shadows per surface. They are not animated and sit on cards, not on full-page layers; `backdrop-filter` stays on small floating bars only.
- WebKit (the desktop shell) was not exercised. `color-mix(in oklab, ...)` and `text-wrap: pretty` are progressive enhancements with sensible fallbacks.
- jsdom tests cannot see paint. The contract tests lock tokens, class presence and the transform-free press state; visual checks rely on the real-browser screenshots.
- Touch targets below 44px on mobile that existed before this change (about 80 per page on the Library at 390px) were not part of this pass.
