# Agent surface polish

## Why

Five problems in the Agent surfaces make Weft feel unlike any other agent app:

1. **Switching provider or model is a dialog, and the model ID is typed.** `ModelPicker` wraps agent, provider and model in a `Modal`. The model field is free text, so a wrong ID only fails when the turn is sent ("ACP peer does not offer selected model"). Adding a provider asks for a `default_model` by hand. There are also two switch points: the session-bar agent dropdown and the composer modal.
2. **There is no Agent input while reading a file.** `AssetLightbox` is `fixed inset-0 z-[65]`, so it covers the global right sidebar and the floating composer. A *global* Agent sidebar is not global if the file viewer hides it.
3. **The floating composer changes shape.** It is a `rounded-full` glass pill when idle and a `rounded-2xl` solid box once it is focused or holds more than one line, and the grid inside it is swapped at the same time.
4. **Viewport breakpoints are wrong inside the shell.** `sm:/md:/lg:/xl:` are measured against the window, but a page only gets the window minus the left rail and the right drawer (up to 680px). The AI & MCP page puts three cards in a ~540px column, the prototype workbench leaves the preview ~310px wide, and header labels wrap one character per line.
5. **A prototype made from an agent reply shows "```weft-ui" as its heading.** Studio titles the prototype with the reply's first line, which is the fence marker when the reply opens with a card, and the starter template prints the card JSON as body text.

## What Changes

- One model menu in the composer: Agent → provider → model in a popover (a bottom sheet on phones) with search, live catalogues and a single "Use “…”" row as the only place to type an ID. The session bar shows the agent as a read-only label.
- The history-sharing confirmation that the daemon requires when the destination changes becomes an inline strip above the composer, with the same three actions.
- `POST /api/v1/agent/providers:models` lists the models of a provider that is not saved yet. `POST /api/v1/acp/agents/{id}:models` asks an ACP stdio agent which models it advertises. Provider forms offer a catalogue instead of a text field.
- The floating composer has one fixed shape: a solid two-row box. The drawer composer stops morphing too.
- Quick Look renders inside the page stage beside the right sidebar. The first open reveals the Agent tab, `Details` shows the region-aware inspector, and closing restores the drawer if the creator did not change it.
- Page content uses container-based layout rules (Tailwind `@container` variants on leaf wrappers, a measured width for the prototype workbench) instead of viewport breakpoints.
- Prototype titles, summaries and starter-screen text are prose: fenced blocks are removed, and a title that is only a fence marker falls back to the card title or the first prose line.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `acp-and-dynamic-engine`: adds the model catalogue for pickers (live provider catalogues, preview of unsaved providers, the ACP model probe).
- `studio-craft-and-themes`: Floating Agent bar shape, Agent pickers and the session bar, Quick Look beside the sidebar, structural invariants.
- `visual-craft-system`: the lightbox no longer paints above the dock stack.
- `prototype-studio`: prose-only prototype text and the adaptive workbench.

## Impact

- **New code:** `studio/src/features/ai/{ModelMenu,ModelSelect,HistoryShareStrip,useModelCatalog,agentModelPresets,agentTarget,modelMenuSections}`, `studio/src/i18n/modelMenuCopy.ts`, `studio/src/features/vault/{lightboxLayout,useLightboxDrawerDock}`, `internal/acp/model_probe.go`, `internal/prototype/prose.go`.
- **API:** two new routes and DTOs in `pkg/apitypes/m10.go`. No existing route or field changes. `provider_id` cannot be combined with `kind`, `base_url` or `api_key` on the preview route.
- **Behaviour:** the composer no longer morphs; `AgentSessionBar` no longer switches agents; Quick Look no longer covers the right sidebar on desktop (phones keep the full-screen overlay).
- **Data:** none. No schema change and no new stored fields; the model catalogue is cached in memory for ten minutes and never persisted.
- **Docs:** `docs/acp-and-engine.md`, `docs/agent-streaming-and-dispatch.md`, `docs/visual-design-system.md`, `docs/creator-workflow.md`, `CHANGELOG.md`.
- **Prerequisites:** none. `export-only-sharing` is in flight and also touches `studio/src/api/types.gen.ts` and `studio/src/i18n/**`; this change only adds to them.
