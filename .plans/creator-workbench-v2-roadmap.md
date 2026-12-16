# Weft Creator Workbench V2 — Multi-Wave Roadmap & Dispatch Plan

## Goal

Turn Weft (`f2225ee`, 100% MIT open-source local-first core) from a deeply capable engineering workbench into a sharp, market-ready **Design-to-Agent Creator Workbench** across five sequenced waves:

1. **Wave 1 — Shell/IA Convergence & Zero-Friction Distribution**: Unify creator mental model (`Sparks -> Playbook -> Prototypes/Build/Canvas -> Share`), fix live desktop UI defects, sync docs to reality, and ship prebuilt `brew` / DMG / `install.sh` releases.
2. **Wave 2 — Built-in Agent 2.0**: True SSE streaming tool-loops (OpenAI/Anthropic/Gemini), native multimodal Vision input, R0–R4 write-risk approval gate (closing the `newMCPServer(true)` bypass), automatic `TASTE.md` + `DESIGN.md` context strip, in-bar model/engine router, route-aware starters, and multi-destination reply actions.
3. **Wave 3 — Capture Moat, Migration Importers & CLI 2.0**: Official MV3 `Weft Clipper` browser extension, desktop screenshot/clipboard capsule upgrades, lossless `Eagle` / `Obsidian` / `Bookmarks` importers, and full CLI parity (`init`, `clip`, `open`, `project`, `task`, `skill`, `ask`, `completion`, `doctor --fix`).
4. **Wave 4 — AAIF `SKILL.md` Standard + MCP 2.5 Bidirectional Host**: Standard `SKILL.md` directory loader + progressive disclosure + 10 tool-backed creator skills + official external `skills/weft-workbench/SKILL.md`; MCP 2.5 (Tool Annotations, `ImageContent` vision, Elicitation, Resource Templates, Toolset Profiles, `--install`, Research/Share tools); and Weft as an MCP Client/Host (Figma/Stitch/Eikona/Sonora/Firecrawl/GitHub presets).
5. **Wave 5 — Visual Semantic Search & MIT Open-Source Market Launch**: Optional local/BYOK vision captioning + OCR + embeddings, 5 flagship free `.weftpack` kits, Weft Hub catalog, Weft Cloud (`Sync` + `weft.run` Publish) Waitlist, and 90-day bilingual launch.

Source strategy and market research live in [`docs/creator-workbench-summary-and-v2-strategy.md`](../docs/creator-workbench-summary-and-v2-strategy.md) and [`docs/open-ecosystem-and-commercial-strategy.md`](../docs/open-ecosystem-and-commercial-strategy.md).

---

## Development Chain Discipline

Follow the three-layer delivery chain for every wave:

1. **Product & Orchestration (AGY)**: Locks user flows, scope boundaries, acceptance gates, and file leases (this plan).
2. **Technical Design (Single `claude --model opus --permission-mode plan` instance)**: Produces architecture contracts, API/DTO schemas, protocol specs, and migration plans in `openspec/changes/<wave>/` sequentially — never writes bulk business code and never spawns parallel Claude instances.
3. **Implementation Workers (Dispatched by AGY)**:
   - Security-, protocol-, streaming-, or crypto-sensitive backend lanes -> `codex --model gpt-6.3-astra -c model_reasoning_effort=medium`
   - UI polish, CLI parity, importers, extension UI, tests, docs -> `pi --model pi/auto:low` or `agy --model gemini-4-hydrogen-medium`
4. **Independent Verification (AGY + Automated Gates)**: Go tests, Studio lint/typecheck/tests/build, browser/visual WCAG smoke, and E2E scripts under `temp/integration-test-runs/`.

---

## Wave Breakdown, File Leases & Gates

### Wave 1 — Shell/IA Convergence, Docs Parity & Prebuilt Distribution (P0)

**Product Boundaries**
- **Do**: Re-anchor desktop Left Rail around the 4-step creator loop (`灵感库 /library`, `原型工坊 /prototypes`, `画布与任务 /tasks`, `交付与分享 /share`), move `/music` behind an optional "Focus Audio" workspace toggle (preserving `/music` route and all features), fix `UserSyncFooter` narrow-rail truncation, hide duplicate `TopQueryBar` search input while on `/search`, remove raw internal jargon (`SOOTY`, `AI 与 MCP`) from primary creator chrome (adding a "Developer Tools" toggle), add automated docs/tool-count/schema parity check in `scripts/release-verify.sh`, and add automated release packaging (`brew` formula template, `scripts/install.sh`, GitHub Actions release workflow for macOS/Linux/Windows).
- **Do NOT**: Remove any existing route, alter SQLite schema, or break existing Vitest accessibility/token contracts.

| Lane | Phase | Owns (Non-overlapping Leases) | Worker Tier |
| :--- | :--- | :--- | :--- |
| 1A Shell & IA | FRONTEND | `studio/src/app/{LeftRail,LeftRailGroups,PinnedSpacesGrid,UserSyncFooter,TopQueryBar}.tsx`, `studio/src/features/search/SearchPage.tsx`, `studio/src/state/ui.ts`, `studio/src/i18n/{en,zh-CN,m18ShellCopy,protoPlaybookCopy}.ts`, related shell/search tests | `agy hydrogen-medium` |
| 1B Release & Parity | INTEGRATION | `.github/workflows/release.yml`, `scripts/install.sh`, `scripts/release-verify.sh`, `packaging/homebrew/**`, `docs/desktop-release.md`, `README.md` | `pi/auto:low` |

**Acceptance Gates**
- Desktop `1280x800` & `1440x900` visual QA: zero text truncation in `UserSyncFooter`; single search input visible on `/search`; `/prototypes` and `/playbook` reachable without scrolling on 800px height.
- `cd studio && bun run lint && bun run typecheck && bun run test && bun run build` green.
- `scripts/release-verify.sh` verifies `mcpserver.WhitelistedToolNames()` count and `migrate` latest schema version match docs/doctor output.

---

### Wave 2 — Built-in Agent 2.0: Streaming, Vision, Risk-Gated Approval & Taste Context (P0)

**Product Boundaries**
- **Do**:
  1. **True SSE Streaming Tool-Loops**: Replace blocking `client.Do` calls in OpenAI, Anthropic, and Gemini tool loops with incremental SSE streaming emitting `step`, `tool`, `text` deltas, and token usage telemetry.
  2. **Multimodal Vision Mounting**: When assets are selected/attached or prototypes are observed, encode bounded thumbnails/snapshots (`<= 1280px`, size-capped, MIME-validated) as native image content blocks for vision-capable providers, with clear UI context pills (`+2 images`).
  3. **Risk-Gated Write Approval**: Remove unconditional `newMCPServer(true)` in `mcpToolBridge`; classify every tool call through R0–R4 policy + session trust mode (`review` default / `collab` / `read_only`). Under `review`, R2+ mutating calls pause or convert into structured `AgentProposal` diff cards (`Approve-Before-Apply`, undoable via `change_log`) rather than mutating silently.
  4. **Auto-Injected `TASTE.md` & `DESIGN.md`**: Automatically attach compiled local `TASTE.md` (opt-out pill) and active project/prototype `DESIGN.md` summary into agent system context.
  5. **Studio Agent UX**: In-composer model/engine selector (grouped by Offline Native / Ollama / BYOK Models with Vision/Fast badges / Local CLI / Remote ACP), toggleable Context Strip, route-aware `AgentStarterPrompts`, real `/skill` invocation dispatch, and unified reply landing buttons (`Insert to Doc`, `Save to Prototype`, `Pin to Canvas`, `Distill to Playbook`).
- **Do NOT**: Transmit `provider_credentials.json`, private keys, or non-consented host paths to external models; never relax `agy-acp` local-only lock.

| Lane | Phase | Owns (Non-overlapping Leases) | Worker Tier |
| :--- | :--- | :--- | :--- |
| 2.0 Contract | CONTRACT | `openspec/changes/agent-v2-streaming-vision/*`, `pkg/apitypes/{m10,events}.go` | `claude opus --permission-mode plan` |
| 2A Streaming & Vision | BACKEND | `internal/acp/{tool_loop,provider_tools,stream_byok,manager}.go`, `internal/acp/*_test.go` | `codex gpt-6.3-astra medium` |
| 2B Approval Gate & Context | BACKEND | `internal/httpapi/{agent_synergy,acp,acp_agents}.go`, `internal/httpapi/agent_synergy_test.go`, `internal/domain/m10.go` | `codex gpt-6.3-astra medium` |
| 2C Agent Studio UX | FRONTEND | `studio/src/features/ai/{AgentThreadView,AgentThreadBubble,AgentStarterPrompts,AgentStreamTimeline,AgentComposerTopRail,FloatingAgentBar,FloatingContextChip,ProposalDiffCard,agentStream}.tsx`, `studio/src/api/endpoints/acp.ts`, related AI tests | `agy hydrogen-medium` |

**Acceptance Gates**
- Unit + integration tests prove incremental `agent.chunk` (`text` delta count > 1) during multi-step tool calls across mocked OpenAI/Anthropic/Gemini SSE streams.
- Security regression test proves that in default `review` mode, an LLM calling `weft_project_manage(patch_doc)` or `weft_tag_mutate(dry_run=false)` does NOT mutate SQLite directly and instead emits an unapplied `AgentProposal`.
- Vision test proves image asset attachment produces valid provider-specific image content blocks and redacts/caps oversized payloads.

---

### Wave 3 — Capture Moat, Lossless Importers & CLI 2.0 (P0/P1)

**Product Boundaries**
- **Do**:
  1. **`Weft Clipper` Browser Extension (MV3)** under `extensions/clipper/`: Right-click save image (source URL + auto-palette + auto-tag), region screenshot capture, full-page clean Markdown clip, **page CSS token/palette extractor -> draft `DESIGN.md`**, silent `Alt+S` quick-save to local loopback daemon with explicit host/origin pairing token.
  2. **Desktop Capture Upgrades**: Global region screenshot -> Vault ingest and clipboard image/URL/code auto-detect inside `desktop/` Capsule.
  3. **Lossless Migration Importers** (`internal/importer/` + `weft import`):
     - `weft import eagle <path.library>` (images, folders, tags, ratings, URLs, notes, dry-run report)
     - `weft import obsidian <vault-dir>` (Markdown notes, attachments, frontmatter tags, wikilinks -> Build projects & assets)
     - `weft import bookmarks <file.html>` (Netscape/Raindrop/Chrome bookmarks -> URL assets + folders)
     - `weft import dir <path> --recursive` (deduplicated CAS batch ingest)
  4. **CLI 2.0 Parity**: Add `weft init` (interactive setup wizard), `weft clip`, `weft open <id>`, `weft project <ls|show|create|edit|promote|export>`, `weft task <ls|add|done|dispatch>`, `weft skill <new|install|validate|export-bridge>`, `weft ask` / `weft chat`, `weft completion <zsh|bash|fish>`, `weft doctor --fix`.
- **Do NOT**: Bypass SSRF checks or loopback token/origin validation for the browser extension (use explicit pairing handshake).

| Lane | Phase | Owns (Non-overlapping Leases) | Worker Tier |
| :--- | :--- | :--- | :--- |
| 3.0 Contract | CONTRACT | `openspec/changes/capture-importers-cli-v2/*`, `pkg/apitypes/import.go` | `claude opus --permission-mode plan` |
| 3A Importers | BACKEND | `internal/importer/**`, `internal/httpapi/import.go`, `cmd/weft/import_cli*.go` | `codex gpt-6.3-astra medium` |
| 3B CLI 2.0 | BACKEND | `cmd/weft/{init,clip,open,project,task,ask,completion}_cli*.go`, `cmd/weft/main.go`, `internal/client/**` | `pi/auto:low` |
| 3C Browser Extension | FRONTEND | `extensions/clipper/**` (MV3 manifest, popup, content script, background worker, tests) | `agy hydrogen-medium` |
| 3D Desktop Capsule | BACKEND | `desktop/{capsule,hotkey,clipboard,screenshot}*.go`, `studio/src/features/capsule/**` | `codex gpt-6.3-astra medium` |

**Acceptance Gates**
- Fixture-based importer tests pass for synthetic `.library` (Eagle), Obsidian vault, and Netscape HTML bookmarks with 100% metadata preservation and idempotent re-import deduplication.
- Extension builds cleanly (`bun run build:clipper`) and passes loopback daemon pairing + image/URL capture smoke test.
- `weft init --non-interactive`, `weft project`, `weft task add/done`, `weft completion zsh`, and `weft doctor --fix` pass CLI integration suite.

---

### Wave 4 — AAIF `SKILL.md` Standard + MCP 2.5 Bidirectional Host (P1)

**Product Boundaries**
- **Do**:
  1. **AAIF `SKILL.md` Runtime (`internal/skills/`)**: Parse `${WEFT_DATA}/skills/<slug>/SKILL.md` (+ optional `~/.agents/skills/` read-only discovery) with progressive disclosure metadata, typed `inputs`, `allowed_tools`, and `approval_mode`. Route live LLM skill execution through the Wave 2 tool-loop so proposals are genuinely LLM-authored + structured + undoable. Ship 10 built-in creator skills (`auto-tagger`, `distill-sparks`, `ai-session-digest`, `distill-playbook`, `reverse-prompt`, `extract-design-system`, `visual-to-prototype`, `realize-blueprint`, `research-briefing`, `publish-readiness`) and package official external bridge `skills/weft-workbench/SKILL.md`.
  2. **MCP 2.5 Server Upgrade (`internal/mcpserver/`)**:
     - Protocol version negotiation through `2025-06-18` / `2026-07-28`;
     - Standard MCP Tool Annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) + deterministic alphabetical ordering;
     - `--toolset core|creator|full` + `weft_tool_discover` progressive disclosure (`core` <= 2,500 schema tokens);
     - Multimodal `ImageContent` on `weft_asset_get(include_image=true)` & `weft_prototype_manage(observe)`;
     - MCP Elicitation support under `--allow-write=confirm`;
     - Resource Templates (`weft://asset/{id}/thumbnail`, `weft://prototype/{id}/handoff`, `weft://design-system/{id}/design-md`);
     - New tools: `weft_research_manage`, `weft_share_manage`, `weft_find_similar`;
     - `weft mcp setup --client <name> --install` safe backup + config merge + live ping verify; Studio `McpPanel` live call audit & undo log.
  3. **Weft as MCP Client/Host (`internal/mcpclient/`)**: Allow built-in Agent to connect to external stdio / Streamable HTTP MCP servers with preset templates (`Figma`, `Google Stitch`, `Eikona`, `Sonora`, `Firecrawl`, `GitHub`), governed by Weft's `sandbox_mode`, `env_allowlist`, and R0–R4 approval gates.
- **Do NOT**: Execute arbitrary shell scripts from imported `.weftpack` skills automatically (community pack skills remain declarative `SKILL.md` + whitelisted tool invocations only).

| Lane | Phase | Owns (Non-overlapping Leases) | Worker Tier |
| :--- | :--- | :--- | :--- |
| 4.0 Contract | CONTRACT | `openspec/changes/skills-md-and-mcp-v25/*`, `skills/weft-workbench/SKILL.md` | `claude opus --permission-mode plan` |
| 4A Skills `SKILL.md` | BACKEND | `internal/skills/**`, `internal/engine/loader.go`, `internal/httpapi/skills*.go`, `studio/src/features/ai/SkillsPanel.tsx` | `codex gpt-6.3-astra medium` |
| 4B MCP 2.5 Server | BACKEND | `internal/mcpserver/**`, `internal/httpapi/{mcp,mcp_native}.go`, `cmd/weft/mcp_setup*.go`, `studio/src/features/ai/McpPanel.tsx` | `codex gpt-6.3-astra medium` |
| 4C MCP Host/Client | BACKEND | `internal/mcpclient/**`, `internal/acp/external_mcp.go`, `internal/httpapi/mcp_clients.go`, `studio/src/features/ai/ExternalMcpPanel.tsx` | `codex gpt-6.3-astra medium` |

**Acceptance Gates**
- Schema token-budget test verifies `weft mcp --toolset core --list-tools --json` stays under 2,500 estimated tokens and maintains deterministic key order.
- Golden MCP protocol tests cover Tool Annotations, `ImageContent` base64 validity, Resource Templates, and Elicitation approval flow.
- `weft mcp setup --client cursor --install` tested against temp config fixtures (creates backup, merges idempotently, preserves unrelated servers).
- `SKILL.md` loader passes AAIF frontmatter validation and rejects executable escape attempts from imported `.weftpack` archives.

---

### Wave 5 — Semantic Visual Intelligence & 90-Day MIT Market Launch (P2)

**Product Boundaries**
- **Do**:
  1. Optional background visual captioning + OCR + vector similarity pipeline (local Ollama/CLIP or BYOK, zero mandatory cloud).
  2. Build 5 flagship open-source `.weftpack` starter kits (SaaS Pricing Pattern Pack, Swiss Editorial `DESIGN.md` Kit, Indie Hacker Launch Kit, Design-Engineer MCP Workflow Pack, Bilingual Research Brief Kit).
  3. Launch `Weft Hub` static catalog (`.weftpack` + verified `SKILL.md` index) and `Weft Cloud` (`E2EE Sync` + `weft.run` Hosted Publish) Waitlist.
  4. Execute 90-day bilingual launch across GitHub, Show HN, Product Hunt, X, V2EX, 即刻, and 小红书.

---

## Verification Command Suite (Shared Across Waves)

```sh
# 1. Backend correctness & race safety
go vet ./...
CGO_ENABLED=0 go build ./...
go test -race ./internal/acp/... ./internal/mcpserver/... ./internal/skills/... ./internal/share/...
go test ./...

# 2. Studio & static viewer quality gates
cd studio && bun run lint && bun run typecheck && bun run test && bun run build && bun run build:viewer

# 3. Embedded single-binary & end-to-end verification
bash scripts/stage-ui.sh
bash scripts/release-verify.sh
bash scripts/share-e2e.sh
```
