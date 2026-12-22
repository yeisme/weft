# Tasks: Weft V3 Ecosystem Interop & Extension Kernel

- [x] **W1-1**: Harden `internal/mcpclient/` with `ValidateHTTPEndpoint`, 14 presets (including Astralis/MuWeave/LayerLab/DriveBridge/Lares/Notion/Lark/Linear), and redacted `HostCheck` + tests.
- [x] **W1-2**: Build `internal/plugins/` (L1 declarative packs loader + L3 `weft-plugin.json` `yeisme.plugin-interop.v1` loader, toggle state, stdio JSON-RPC sandbox) + tests.
- [x] **W1-3**: Upgrade `internal/engine/` with full-entity cursor events + `call_mcp_tool` & SSRF-guarded `webhook_post` actions + tests.
- [x] **W1-4**: Build `internal/prototype/{dtcg,brandkit,design_lint}.go` (`yeisme.design-token.v1` W3C DTCG, BrandKit extractor, 18+ deterministic `yeisme.design-lint.v1` rules & AutoFix proposals) + tests.
- [x] **W2-1**: Build `internal/mcpserver/mcp_apps.go` (`yeisme.mcp-app.v1`, 4 `ui://weft/*` apps, capability negotiation, opaque-origin JSON-RPC bridge, `yeisme.approval.v1`, fallback) + tests.
- [x] **W2-2**: Build `internal/mcpserver/connect.go` (14-host `weft connect`, `--print-form`, redacted `host-check`, DSH `web`-only profile guard, pure-Go Skill ZIP packager) + tests.
- [x] **W2-3**: Wire `internal/httpapi/v3_interop.go`, `cmd/weft/v3_interop_cli.go`, and `yeisme-loopback-discovery/v1` fields in `internal/app/app.go` + tests.
- [x] **F1-1**: Craft Studio Ecosystem Connectors, Host Connect & MCP Apps Sandbox UI (`studio/src/features/ai/`) with Tactile Atelier aesthetics and animations (Claude Opus 5.5 xhigh).
- [x] **F1-2**: Craft Studio Deterministic Design Lint 2.0 Drawer & W3C DTCG / BrandKit Studio controls (`studio/src/features/prototypes/`) with Tactile Atelier aesthetics and animations (Claude Opus 5.5 xhigh).
- [x] **V1**: Pass `CGO_ENABLED=0 go vet ./...`, `CGO_ENABLED=0 go test ./...`, `cd studio && bun run lint && bun run typecheck && bun run test && bun run build && bun run build:viewer`, `bash scripts/stage-ui.sh`, Playwright/agent-browser visual QA, and redacted integration evidence under `temp/integration-test-runs/`.
