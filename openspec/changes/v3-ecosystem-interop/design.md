# Design: Weft V3 Ecosystem Interop & Extension Kernel

## Architecture
1. **Connector Hub (`internal/mcpclient/`)**:
   - Port `ValidateHTTPEndpoint` (loopback & Tailnet http/https, zero embedded credentials) and expand curated presets to 14 (6 existing + `astralis`, `muweave`, `layerlab`, `drivebridge`, `lares`, `notion`, `lark-feishu`, `linear`).
   - Add redacted `HostCheck` returning logical online/offline status without host paths or secrets.
2. **L1 Packs & L3 Sandboxed Plugins (`internal/plugins/`)**:
   - Scan `${WEFT_DATA}/packs/<slug>/` for declarative `style-guides/*.md`, `templates/*.json`, `tokens/*.tokens.json`.
   - Scan `${WEFT_DATA}/plugins/<slug>/weft-plugin.json` validating `yeisme.plugin-interop.v1`, toggle enable/disable in `${WEFT_DATA}/plugins_state.json`, and execute `stdio-jsonrpc` plugins under minimal `env_allowlist` + process-group timeout.
3. **Dynamic Engine (`internal/engine/`)**:
   - Subscribe to `prototype.updated`, `playbook.distilled`, `share.exported`, `design.updated`, `tokens.updated`, `plugin.installed`, `handoff.exported`, `connector.inbound` with monotonic event cursor.
   - Add `call_mcp_tool` (R0–R4 gated, confirm-by-default on write) and `webhook_post` (SSRF-safe + explicit host allowlist + optional HMAC header).
4. **DTCG, BrandKit & Deterministic Lint 2.0 (`internal/prototype/{dtcg,brandkit,design_lint}.go`)**:
   - W3C DTCG import/export with SHA-256 snapshot digest & theme axes (`mode`, `density`).
   - Deterministic SSRF-guarded URL/HTML + Vault asset BrandKit extractor.
   - 18+ zero-LLM deterministic lint rules (`yeisme.design-lint.v1`) separated from `advisory` suggestions, emitting Approve-Before-Apply AutoFix proposals.
5. **MCP Apps & Multi-Host Connect (`internal/mcpserver/{mcp_apps,connect}.go`)**:
   - Advertise `io.modelcontextprotocol/ui` and serve 4 zero-CDN `text/html;profile=mcp-app` views (`ui://weft/prototype-stage/{id}`, `ui://weft/library-picker`, `ui://weft/asset-compare/{id}`, `ui://weft/playbook-spec/{id}`) with strict `sandbox="allow-scripts"`, zero `allow-same-origin`, opaque-origin capability-nonce JSON-RPC bridge, `yeisme.approval.v1` action requests, and `ImageContent`/text fallback.
   - `weft connect <host>` supporting 14 hosts (`claude`, `claude-code`, `cursor`, `codex`, `vscode`, `windsurf`, `zed`, `agy`, `opencode`, `dsh`, `workbuddy`, `qwenwork`, `doubao`, `qoder`) with `--dry-run` default, `--install` backup merge (DSH strictly `web` profile only), `--print-form`, `host-check`, and `weft skill pack` ZIP 2.0 export.
6. **HTTP, CLI & Studio Surfaces**:
   - Additive REST endpoints under `internal/httpapi/v3_interop.go`, CLI subcommands under `cmd/weft/v3_interop_cli.go`, and Tactile Atelier UI crafted by Claude Opus 5.5 (`xhigh`) under `studio/src/features/ai/` and `studio/src/features/prototypes/`.
