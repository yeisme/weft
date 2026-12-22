# Yeisme Ecosystem V3 `/goal` Execution Plan & Non-Overlapping File Leases

## Dispatch Roster (Per Explicit User Instruction)
- **Functional & Backend Implementation**: `agy` via `herdr` (`gemini-4-neon-medium` / `gemini-4-hydrogen-medium`, `--mode accept-edits`)
- **Frontend Polish, Aesthetics & Animations**: `claude` via `herdr` (`--model opus --effort xhigh --permission-mode acceptEdits`, strictly `<= 1` active claude per machine)

## Lane File Leases (Zero Overlap)

| Lane | Machine / Workspace | Agent | Strict Exclusive File Lease |
| :--- | :--- | :--- | :--- |
| **W1** (`weft-v3-kernel`) | `local` / `w61` (`/Users/yeisme/workspace/weft`) | `agy` (`gemini-4-neon-medium`) | `internal/mcpclient/**`, `internal/plugins/**`, `internal/engine/**`, `internal/prototype/{dtcg,brandkit,design_lint}*.go`, `internal/domain/v3_interop.go` |
| **W2** (`weft-v3-mcp-api`) | `local` / `w61` (`/Users/yeisme/workspace/weft`) | `agy` (`gemini-4-neon-medium`) | `internal/mcpserver/{mcp_apps,connect}*.go`, `internal/mcpserver/server.go`, `internal/mcpserver/install.go`, `internal/httpapi/v3_interop*.go`, `internal/httpapi/server.go`, `cmd/weft/v3_interop_cli*.go`, `cmd/weft/main.go`, `internal/app/app.go` (wired cleanly after W1 symbols or via shared `internal/domain/v3_interop.go` contract!) |
| **A1** (`astralis-visual-be`) | `air` / `wA4` (`/Users/yeshugen/workspace/astralis`) | `agy` (`gemini-4-neon-medium`) | `desktop/internal/engine/visualstudio/**`, `desktop/internal/service/visual_studio*.go`, `desktop/internal/engine/media/cover_clinic.go`, `desktop/internal/service/cover_clinic.go`, `desktop/internal/engine/mission/plan.go`, `desktop/internal/mcp/v63_visual_studio*.go`, `desktop/internal/mcp/server.go`, `desktop/internal/api/http_v63_visual*.go`, `docs/product/weft-astralis-boundary.md` |
| **D1** (`dsh-interop-be`) | `local` / `wJ` | `agy` (`gemini-4-hydrogen-medium`) | `/Users/yeisme/workspace/dsh-feishu-bridge/feishu_bridge/{engine,cards}.py`, `tests/test_bridge_v3.py`, AND new sibling repo `/Users/yeisme/workspace/dsh-yeisme-apps/**` (NEVER touches `dsh-fleet`!) |
| **F1** (`weft-fe-opus`) | `local` / `w61` (`/Users/yeisme/workspace/weft`) | `claude` (`opus`, `--effort xhigh`) | `studio/src/api/endpoints/v3Interop.ts`, `studio/src/features/ai/{EcosystemConnectorsPanel,HostConnectPanel,PluginsPacksPanel,McpAppsSandboxStage,AiHubPage,ExternalMcpPanel,McpPanel,aiAdminCraft.css}.*`, `studio/src/features/prototypes/{DesignLintDrawer,DtcgBrandModal,DesignSystemStudio,PrototypeInspectorTabs,PrototypeWorkbenchPage,prototypesCraft.css}.*`, `studio/src/i18n/{en,zh-CN,v3InteropCopy}.ts` |
| **F2** (`astralis-fe-opus`) | `air` / `wA4` (`/Users/yeshugen/workspace/astralis`) | `claude` (`opus`, `--effort xhigh`, only when air active claude == 0) | `src/domains/publish/{VisualPackagingStudio,MultiRatioArtboardStage,LintSafeZoneOverlay,WeftTokenSyncStrip,CarouselDeckEditor,PublishStudio,CoverLab,publish.css}.*`, `src/transport/visualStudio.ts` |

## Synchronization Order
1. **Batch 1 (Parallel `agy` Backend)**: Start **W1**, **A1** (`air`), and **D1** (`local`) in parallel! Wait — since W2 calls W1's `internal/plugins` and `internal/prototype/{dtcg,brandkit,design_lint}`, start **W1** first (or give W2 `internal/mcpserver/{mcp_apps,connect}.go` right away in parallel, then wire `v3_interop.go` HTTP/CLI once W1 lands!). Even cleaner: **W2 Phase A** builds `internal/mcpserver/{mcp_apps,connect}*.go` (zero dependency on W1!) IN PARALLEL with **W1**, **A1**, and **D1**!
2. **Batch 2 (`agy` Integration Wiring)**: Once W1 & W2 Phase A finish, wire `internal/httpapi/v3_interop.go` + `cmd/weft/v3_interop_cli.go` + `internal/app/app.go` and run full Go test gates on Weft, Astralis (`air`), `dsh-feishu-bridge`, and `dsh-yeisme-apps`.
3. **Batch 3 (`claude opus5.5 xhigh` Frontend Craft & Animation)**:
   - Launch **F1** on `local:w61` (`claude --model opus --effort xhigh`) against live compiled Weft V3 HTTP endpoints!
   - Check `air` active `claude` count; once clear, launch **F2** on `air:wA4` (`claude --model opus --effort xhigh`) against live compiled Astralis Visual Packaging Studio backend!
4. **Batch 4 (Independent Verification & Evidence)**: Full backend + frontend + desktop bundle + Playwright browser visual QA + redacted `temp/integration-test-runs/` evidence across all modified repos!
