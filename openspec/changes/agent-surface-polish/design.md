# Agent surface polish: design

## 1. One model menu

**Before.** `ModelPicker` opened a `Modal` that held an agent select, a provider select and a free-text model field with a "List models" button. `AgentSessionBar` had a second agent dropdown. `ProvidersPanel` and `AgentEditModal` asked for the default model as text.

**Now.** The composer's model button opens `ModelMenu`, a portaled popover (`role="dialog"`, opens upward) or, when `useIsMobile()`, a `MobileBottomSheet`. Contents, top to bottom:

1. a search field (`role="combobox"`; ↑/↓ move, Enter picks, Esc closes);
2. one tab per enabled agent;
3. for the BYOK agent, one `role="group"` per usable provider (default first, disabled filtered out), for every other agent one group;
4. rows (`role="option"`): "Agent default", catalogue models, then presets that the catalogue did not return;
5. one "Use “…”" row that appears while the search text is not a listed ID;
6. footer links to manage agents and providers.

`ModelPicker` keeps `useAgentTarget` and `AgentTarget {agent_id, provider_id?, model?}`, which `FloatingAgentBar`, `AgentThreadView`, `DispatchConfirmBar`, `AgentEditModal` and `AgentManagerPanel` already consume. `agentTarget.ts` holds the plain types and `targetKey` so nothing imports a component at runtime. `useAgentTarget` exposes `byokOffline`; the button reads "Local tools" in that case and the menu makes no catalogue request, because a provider without credentials has no catalogue to list.

Where each list comes from:

| Destination | Source | Fallback |
|---|---|---|
| BYOK provider with a key | `GET /agent/providers/{id}/models`, fetched when the menu opens, `staleTime` 10 minutes | built-in presets (Anthropic only), then "Use “…”" |
| Provider that is not saved | `POST /agent/providers:models` on "Fetch models" in the provider form | presets, then "Custom…" |
| ACP stdio agent | `POST /acp/agents/{id}:models`, only when that agent's tab is selected | "Agent default" plus a quiet note |
| Headless CLI agent | presets keyed by the executable (Claude → opus, sonnet, haiku) | "Agent default" |

Presets are hints. They are never a gate, and they never hide the "Use “…”" row. The current model is always rendered, even if every request failed.

**History sharing.** The daemon's rule is unchanged: consent is required only when the destination (agent, provider, endpoint) changes under a thread that already has messages. `HistoryShareStrip` renders the same preview (`confirmation_required`, `history_token`) as a strip above the composer. The primary action takes focus, `Esc` cancels, and focus returns to the element that had it.

**Session bar.** `AgentSessionBar` shows the agent as a read-only label (`bound-session-agent` for a bound session, `session-agent-label` otherwise). Choosing an agent for a new thread goes through the menu, which persists it as the default.

## 2. Model catalogue API

`POST /api/v1/agent/providers:models` is `providerModels` for a provider that has no ID yet. `NormalizeProvider` is split into `NormalizeEndpoint` (kind, base URL, scheme and loopback checks) and the name/default-model checks, so `Runner.Models` validates only the endpoint. The two body forms are exclusive; `provider_id` with `kind`, `base_url` or `api_key` is a `400`. The key is used for one call, never stored, logged or echoed, and the response is `Cache-Control: no-store`.

`POST /api/v1/acp/agents/{id}:models` starts the peer the way `:health` does, runs `initialize` and `session/new` with an empty `mcpServers` list, reads the `configOptions` entry with `category: "model"` and `type: "select"`, and closes the peer's process group. It returns only IDs that the later session negotiation (`newSession`) can apply. A peer that exposes models in another way (`models.availableModels` with `session/set_model`) is reported as `unavailable`; adding that negotiation is a follow-up.

Guards, because this starts a local process on a user action: the agent must be enabled; `exec.LookPath`; `ValidateWorkdir`; `BuildSanitizedEnv`; an eight-second deadline; a 10-minute in-memory cache of successes (at most 64 entries, keyed by agent ID and a hash of command, arguments, workdir, env allow-list and `updated_at`); single-flight per key; panic-safe. Expected conditions (disabled, missing command, refused workdir, timeout, no model option) return `source: "unavailable"` with a redacted message and HTTP 200, so the menu degrades quietly.

## 3. Fixed composer

`FloatingAgentBar` loses `twoTier` and `multilineSurface`. The container is always `data-surface="solid" data-layout="two-row"`, `rounded-2xl`, `max-w-[640px]`, opaque `bg-[var(--bg-surface)]`, `shadow-[var(--shadow-float)]`. `composer.css` makes the input row an unconditional grid (`auto minmax(0,1fr) repeat(5,auto)`; the text spans every column, the model button sits at `1/3`). The quick-intent chips keep following `isEngaged`, but they sit above the box and do not move it. The drawer composer in `AgentThreadView` is always `rounded-2xl`.

## 4. Quick Look beside the sidebar

`AssetLightbox` is `absolute inset-0` inside `<main>` at `--z-lightbox-stage` (58, between the mini-player at 55 and the Floating Agent bar at 60) on desktop. The `fixed inset-0 z-[65]` overlay and its own inspector rail remain only on phones, where the inspector is a bottom sheet.

- `useLightboxDrawerDock(enabled)` runs once per Quick Look session. If the right drawer is not pinned and open it calls `revealAiDrawer('thread')`; if it is open on Details it switches to the Agent tab. Stepping between assets never re-runs it. On close it restores the previous mode, tab and dock tab only while the store still equals what the hook applied, so a drawer that the creator toggled, retabbed or chatted in is left alone. Narrow windows (the drawer overlays the page) and Zen mode are skipped.
- The asset's region-aware `AssetInspector` is registered through `InspectorContent` with the new `activate={false}` option, so it fills the Details tab without forcing it open. `RightDrawerHost` renders `<InspectorOutlet/>` while a lightbox selection exists.
- Bare `i` is claimed in the capture phase while Quick Look is open, so the shell's own listener cannot undo it: Pixel Loupe on images, the sidebar elsewhere. The chrome button toggles the global drawer.
- `lightboxLayout.ts` computes `--lightbox-action-bottom`, `--lightbox-filmstrip-bottom` and `--lightbox-bottom-clear`. They reserve the action bar and filmstrip, and lift them 124px above the stage bottom while the Floating Agent bar is visible (idle box 72px, its asset-context chip about 28px, a 10px gap).
- In a narrow window the overlay drawer sits at stage + 1.
- "Mention region" in the inspector no longer closes Quick Look on desktop. Closing was only needed while the overlay covered the composer; docked, the mention lands in the floating composer (visible whenever the Agent tab is not showing) and the file stays open for the next region. Phones still close the full-screen overlay.

## 5. Container-based layout

A viewport breakpoint measures the window, but a page is given the window minus the left rail and the right drawer (up to 680px). Page content now uses Tailwind v4 container variants (`@lg:`, `@2xl:` …) on leaf layout wrappers, and a measured width (`useElementWidth`, a `ResizeObserver` hook, as `useDockStack` already does) where JavaScript decides.

**Deviation from the first plan.** The plan made the stage a container (`@container` on `PageFrame` or `<main>`). It was dropped for three reasons. 44 files use `position: fixed`, not all of them portaled, and earlier container-query drafts gave a container a containing block for fixed descendants (Chromium 159 does not, measured on a scratch page, but the desktop shell's system WebKit was not measured). A container also collapses an auto-width flex item to about 2px and stops child margins collapsing through it, which would change every page inside the stage. So `container-type` stays off the stage, `<main>`, `PageFrame` and page roots, and only leaf wrappers get it, in the style of `VaultOverviewPanel` and `desktopChrome.css`. Floating UI is portaled, so leaf containers do not affect it.

Shell chrome (`TopQueryBar`, rails, `max-md:` phone switches) stays viewport-based. `src/design/layoutContainerContract.test.ts` is the regression guard (it reads source: `lg:`/`xl:`/`2xl:` in `features/**` fail, container variants need a container in the same feature, and the stage, `PageFrame` and the index.css stage rules may not declare `container-type`).

Three places needed more than a utility swap:

- **Prototype workbench.** `workbenchLayout.ts` is a pure resolver fed by `useElementWidth`: three inline panes from 1100px, the screens rail collapsing into a header picker from 760px, the inspector becoming an overlay sheet below that, and a preview that keeps 360px while panes are inline.
- **Paper reader.** `paperReader.css` used `@media (max-width: 920px/620px)` and `vw` clamps, so the book clipped as soon as the drawer narrowed the stage. The stage is now the container (`weft-reader`), `vw` became `cqw` calibrated to the old look at the default drawer, and the index stacks above the book at 1080px, because a two-page spread needs about 600px.
- **Build header.** It sits in the top bar slot, so its width is the window minus rails, drawer and top-bar icons. P1 and P2 were already container-gated; the mode pill, history and new-project buttons (P0 on a roomy header) now also drop into `⋯` below 560px of header width, and the project switcher may shrink there. Without this `⋯` scrolled out of reach beside a wide drawer.

## 6. Prose-only prototype text

Studio's "Save to Prototype" used the reply's first line as the title, `markdown.slice(0, 180)` as the summary and the whole reply as the prompt. When a reply opens with a ```` ```weft-ui ```` card the first line is the fence marker, which the starter template printed as the `<h1>`, and the card JSON followed as body text. Fixes, both ways so that other clients are covered:

- Studio: `replyHeadline` takes the title of a leading `weft-ui` card, else the first prose line (headings, list and quote marks and wrapping emphasis removed, 60 characters). `stripFencedBlocks` gives the summary. `extractNoteTitle`, used for canvas notes, also skips fenced blocks now. The prompt stays whole.
- Daemon: `proseTitle`, `stripFencedBlocks` and `firstProseLine` in `internal/prototype` apply the same rule in `CreatePrototype` and again in `BuildStarterScreens` (which `AddScreen` also calls). A typed one-line title is never shortened.
- `parsePRDSections` now tracks fences with `fenceScanner` and skips fenced bodies.

## Risks and follow-ups

- The ACP probe starts a process. Mitigations are listed in section 2; the route has the same read-only handling as `:health`.
- Presets go stale. They only fill gaps and never block the "Use “…”" row.
- Auto-revealing the drawer in Quick Look changes persisted drawer state. The restore rule limits the surprise. A reload while Quick Look is open leaves the drawer pinned.
- `paperReader.css` paints `.weft-reader-stage::before` as `position: fixed`. It sits at the token's own opacity times 0.055, so it is invisible, and it was left alone.
- `internal/prototype/offline_editor.go` (`buildCustomFeatureBlock`) echoes the whole edit prompt into a screen. It is outside this change.
- ACP peers that expose models only through `models.availableModels` stay on presets until `session/set_model` negotiation exists.
