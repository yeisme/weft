# Agent surface polish — dispatch plan

## Goal

Make the Agent surfaces behave like a normal agent app: one model menu instead of a dialog, a global right Agent sidebar that stays beside a file being read, one fixed composer shape, page layouts that follow the width they are given, and no fence markers in prototypes made from agent replies. Design: [`openspec/changes/agent-surface-polish/design.md`](../openspec/changes/agent-surface-polish/design.md). Acceptance: [`tasks.md`](../openspec/changes/agent-surface-polish/tasks.md).

**Start conditions.** The working tree held about 530 uncommitted files of in-flight work (including files this plan builds on, such as `internal/agent/models.go`, `internal/acp/target.go` and `consent.go`). Lanes ran in the shared working tree with disjoint leases instead of worktrees, and nothing was committed. Commit or branch-save the tree before merging lanes into `main`.

`export-only-sharing` is in flight and touches `studio/src/api/types.gen.ts`, `studio/src/i18n/**`, `studio/src/features/monetize/**` and `internal/httpapi/server.go`. Edits to those stayed additive; `features/monetize/**` is being deleted and is allow-listed in the layout contract.

## File Plan & Leases

| Lane | Owns |
| --- | --- |
| A+F Go | `internal/agent/{provider,models}.go`, `internal/acp/{model_probe,stdio}.go`, `internal/httpapi/{agent,acp_agents}.go`, `pkg/apitypes/m10.go`, `internal/prototype/{synthesize_project,prose,service,templates}.go` and their tests |
| B/C Studio | `studio/src/features/ai/{ModelPicker,ModelMenu,ModelSelect,modelMenuSections,HistoryShareStrip,useModelCatalog,agentModelPresets,agentTarget,ProvidersPanel,AgentEditModal,AgentSessionBar,AgentManagerPanel,AgentThreadView,AgentThreadBubble,FloatingAgentBar,canvasNoteHelper,replyBlockExtractor}`, `composer.css`, `api/endpoints/acp.ts`, `i18n/modelMenuCopy.ts` |
| D Lightbox | `studio/src/features/vault/{AssetLightbox,Lightbox*,lightboxLayout,useLightboxDrawerDock,useLightboxShortcuts}`, `media/*Stage`, `app/{RightDrawerHost,InspectorSelection}.tsx`, `state/ui.ts` (additive), `index.css` z token |
| E Layout | page files under `studio/src/features/{ai,prototypes,insights,music,topics,tags,search,build,tasks}` (viewport utilities only), `PageFrame.tsx`, `studio/src/design/layoutContainerContract.test.ts` |
| G Docs | `docs/{acp-and-engine,agent-streaming-and-dispatch,visual-design-system,creator-workflow}.md`, `README.md`, `CHANGELOG.md`, `openspec/changes/agent-surface-polish/**` |

**Order.** Wave 1: A+F, D and E in parallel (disjoint files). Wave 2: B (needs A's routes; built against mocks first). Wave 3: C (shares the composer row and the strip mount with B), then G.

## Worker Dispatch Tier

| Lane | Worker | Review before merge |
| --- | --- | --- |
| A+F Go | `codex gpt-6.3-astra medium` (process spawn, SSRF-adjacent) | design owner reads the `internal/acp` diff and the handler |
| B/C Studio | design owner session (`sonnet`) | `code-verify` + browser smoke |
| D Lightbox | `sonnet` | `code-verify` + browser smoke |
| E Layout | `sonnet` | `code-verify` + browser audit at both drawer widths |
| G Docs | design owner session | `openspec validate --strict` |

Never assign `opus`, `neon-xhigh` or the `gpt-6.2` series to a worker lane.

## Verification

```sh
# Go
go build ./... && go vet ./... && go test ./internal/agent/... ./internal/acp/... ./internal/httpapi/... ./internal/prototype/... ./pkg/... && go test .

# Studio
cd studio && npm run typecheck && npm run lint && npm test && npm run build

# Spec
openspec validate agent-surface-polish --strict
```

Browser smoke without a daemon (mock API plus `vite preview` of a `/tmp` build, see the project memory note `weft-studio-browser-smoke-without-daemon`) at 1440×900 with the drawer at 340 and 680:

1. Model menu: switch agent, provider and model with no dialog and no typing; offline BYOK; catalogue failure falls back to presets; ACP probe loading, cached and unavailable; the "Use “…”" row.
2. A provider switch mid-thread shows the inline strip with three actions; `Esc` keeps the draft.
3. Quick Look on Markdown, image and audio: the sidebar stays mounted with the composer reachable, `Details` shows the region-aware inspector, closing restores the drawer.
4. The floating composer's bounding box is identical idle, focused, multiline and drag-over.
5. AI & MCP, the prototype workbench, Library, Tasks, Insights and Music: no wrapped or clipped labels (`scrollWidth <= clientWidth` on key containers) plus screenshots.

Save redacted evidence under `temp/integration-test-runs/`.
