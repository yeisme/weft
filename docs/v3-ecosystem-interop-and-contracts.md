# Weft V3 & Yeisme Creative Ecosystem Interop Specification (v1)

> **Status**: Active implementation baseline for Weft Wave 6 + Astralis Self-Built Visual Packaging Studio + DSH/Feishu Interop.
> **Non-Negotiable Architecture Rules**:
> 1. **Self-Built & Shared Design**: Absorb OP Studio architectural patterns (MCP Apps, deterministic Design Lint, BrandKit/DTCG, layered orchestration, multi-host thin connectors, CLI-MCP isomorphism) via clean in-house implementation — **zero runtime dependency on OP Studio**.
> 2. **Single-Owner Per Domain**: Weft owns Inspiration Vault, `TASTE.md`, `DESIGN.md`/DTCG/BrandKit, DOM Prototypes, `/build` manuscript SSOT & Extension Kernel; Astralis owns Self-Media Visual Packaging Studio (inside `publish` domain) & 7-platform matrix distribution; LayerLab owns heavy pixel/vector layers; DriveBridge owns external cloud storage/sync; MuWeave owns episodic drama & media workers; Lares owns routines/Board; DSH sibling plugin & Feishu bridge own entry surfaces.
> 3. **Independent Buildable Repos**: Every repo builds cleanly standalone (`CGO_ENABLED=0` for Go repos) with zero cross-repo compile-time coupling.
> 4. **Security & Reversibility**: Zero `allow-same-origin` on sandboxed iframes, zero host filesystem paths or plaintext credentials in MCP/HTTP/handoff payloads, deterministic Lint never overridden by advisory LLM/VLM scores, and Approve-Before-Apply for mutating external/AutoFix actions.

---

## Six Frozen Shared Contracts (`Yeisme Creative Interop v1`)

### 1. `yeisme.design-token.v1`
- Producer: **Weft** (`GET /api/v1/design-systems/{id}/design-md`, `GET /api/v1/design-systems/{id}/tokens`, `POST /api/v1/design-systems:import-dtcg`, `POST /api/v1/design-systems:extract-brand`, and `weft_design_system` MCP tool).
- Payload:
  - `schema`: `"yeisme.design-token.v1"`
  - `source_app`: `"weft-inspiration-vault"`
  - `design_system_id`, `slug`, `name`, `version`, `sha256`
  - `theme_axes`: `{ "mode": "light|dark", "density": "compact|comfortable" }`
  - `design_md`: Markdown spec
  - `tokens`: W3C Design Tokens (DTCG) JSON object using `$value`, `$type`, `$description`, optional aliases `{group.token}`
- `TASTE.md` remains `private_only` by default and is never bundled into public exports or unauthenticated endpoints.

### 2. `yeisme.mcp-app.v1`
- Protocol: MCP Apps extension (`io.modelcontextprotocol/ui`) advertised via `initialize` capabilities (`resources` + `experimental`/`extensions` `"io.modelcontextprotocol/ui"`).
- Resource URI scheme: `ui://<app>/<view>/{id}` with strict `mimeType: "text/html;profile=mcp-app"`.
- Weft apps:
  - `ui://weft/prototype-stage/{id}`: the prototype as it runs, in a sandboxed frame of its own, with its screens, states and settings.
  - `ui://weft/library-picker`: pictures of the library to choose from.
  - `ui://weft/asset-compare/{id}`: 2–6 assets side by side with what differs.
  - `ui://weft/playbook-spec/{id}`: a design system by its colours and letters, and the patterns that are kept.
  - `default` as the id stands for what was worked on last. Where there is nothing, the app says so; nothing is made up. Private and sensitive assets are left out, also inside a prototype.
  - The apps are in `internal/mcpserver/apps/`: one shell, one style, a small kit and one script each. They follow the language and the light or dark of the program they run in. Names come from the web and are only ever set as text.
- Astralis apps:
  - `ui://astralis/canvas-preview/{id}`
  - `ui://astralis/mission-plan/{id}`
- Sandbox contract:
  - `sandbox="allow-scripts"` (**zero `allow-same-origin`**), zero external CDN, explicit loopback-only `_meta.ui.csp`.
  - Because `event.origin` is opaque (`"null"`), parent host validates by registered `event.source === iframe.contentWindow`, one-time capability nonce, direction, JSON-RPC schema, and byte cap.
  - Allowed methods: `ui/report-ready`, `ui/update-model-context`, `ui/message`, `ui/request-action`.
  - Progressive fallback: non-UI hosts receive structured JSON text + bounded `ImageContent` thumbnails.

### 3. `yeisme.design-lint.v1`
- Strict two-channel separation:
  - `deterministic`: zero-LLM, reproducible byte-for-byte on identical input; **sole pass/fail gate**.
  - `advisory`: optional VLM/LLM suggestions; **never mutates deterministic pass/fail or composite gate**.
- Canonical report JSON:
  ```json
  {
    "schema": "yeisme.design-lint.v1",
    "domain": "weft.prototype | astralis.cover | astralis.carousel | layerlab.canvas",
    "target_id": "string",
    "revision": "string",
    "deterministic": true,
    "composite_score": 8.6,
    "passed": true,
    "issues": [
      {
        "issue_id": "string",
        "rule_id": "antislop.purple_glow | contrast.wcag_aa | cjk.orphan_punctuation | platform.safe_zone | layout.horizontal_overflow",
        "severity": "error | warn | info",
        "category": "a11y | typography | layout | safezone | brand | antislop | states",
        "channel": "deterministic | advisory",
        "locator": "css-selector | node-id | frame-index",
        "platform": "optional platform enum (7-platform set for Astralis)",
        "message": "human readable diagnostic",
        "evidence": {},
        "autofix": {
          "supported": true,
          "risk_level": "R1 | R2",
          "summary": "human readable fix description",
          "patch_preview": {}
        }
      }
    ]
  }
  ```

### 4. `yeisme.handoff.v1`
- Online local discovery: `yeisme-loopback-discovery/v1` (`weftd.json` + `GET /api/v1/discovery`, strictly redacted — zero `token_path`, zero raw tokens, zero absolute host paths, such as a macOS or Linux home directory).
- Cross-machine transport: Streamable HTTP MCP over loopback or Tailnet (`http://` or `https://`, zero embedded URL credentials, Bearer Token in headers stored in `0600` credential store).
- Controlled manuscript writeback: idempotent fenced blocks `<!-- <owner>:<kind>:start --> ... <!-- <owner>:<kind>:end -->` with SHA-256 baseline guard.
- Offline archive compatibility: `.weftpack` (`weft.pack.v3`) stays Weft's portable archive; inter-app ZIP handoffs align `ecosystem-handoff/v1` and `ecosystem-handoff/v2` with per-target revisions and provenance (`source_app`, `source_uri`, `source_sha256`, `relation: inspired_by | refined_from | derived_from`).

### 5. `yeisme.approval.v1`
- Unified fail-closed approval envelope for MCP Apps, Lares Board, DSH sibling plugin, and Feishu `[[ACTIONS]]` cards:
  ```json
  {
    "schema": "yeisme.approval.v1",
    "approval_id": "apr_...",
    "target_app": "weft | astralis | layerlab | muweave | drivebridge",
    "action": "string",
    "risk_level": "R1 | R2 | R3 | R4",
    "confirm_mode": "in_app_deeplink | board_digest | host_confirmed",
    "payload_digest": "sha256:...",
    "base_revision": "string",
    "idempotency_key": "string",
    "expires_at": "RFC3339",
    "summary": "redacted human-readable action summary"
  }
  ```
- External callbacks (such as `dsh-feishu-bridge` `/card.action`) MUST verify HMAC-SHA256 signature + one-time capability nonce before forwarding any decision.

### 6. `yeisme.plugin-interop.v1`
- Shared metadata subset between Weft's `weft-plugin.json` and MuWeave's `muweave.plugin.json`:
  - `interop_schema`: `"yeisme.plugin-interop.v1"`
  - `id`, `name`, `version`, `license`, `description`
  - `capabilities`: subset of `["importer", "enricher", "linter", "exporter", "view"]`
  - `permissions`: explicit scoped list (e.g. `["vault:read", "prototype:read"]`)
  - `runtime`: `"builtin" | "stdio-jsonrpc" | "wazero-wasm" | "out-of-process-worker"`
  - `mcp_tools`, `mcp_apps`, `handoff_kinds`, `schemas`
- Subprocesses run strictly with `env_allowlist`, process-group timeout cleanup, and zero automatic execution from imported community `.weftpack` archives.

---

## Studio Surfaces (Wave 6 Frontend)

All calls go through `studio/src/api/endpoints/v3Interop.ts`; copy lives in `studio/src/i18n/v3InteropCopy.ts`.

| Contract / endpoint | Studio surface | Notes |
| :--- | :--- | :--- |
| `GET /api/v1/connect/hosts`, `POST /api/v1/connect/{host}:preview`, `:check` | `/settings/connections?view=connect` (`HostConnectPanel`) | Preview only (dry run). The tools are a list grouped by `ui_support` (native, bridged, text fallback); one opens in its place. `preview` is the entry for Weft alone: what else the tool's file holds, which can include keys of other services, stays on the computer. `cannot_merge` is true for JSON with comments (Zed), which Weft does not write into; Studio then says to add the entry by hand. Doubao renders `print_form_fields` as numbered steps that tick off as each value is copied; DSH shows the `profiles/web/package.json` safeguard with its four profiles, one writable and three locked. |
| `yeisme.mcp-app.v1` (`GET /api/v1/mcp-apps`, `/mcp-apps/preview`) | `/settings/connections?view=apps` (`McpAppsSandboxStage`) | `sandbox="allow-scripts"` only. Frames are read only when `event.source` is the stage iframe, then checked for JSON-RPC 2.0 shape, a 64 KB cap, the four allowed methods, the app URI and a capability nonce pinned from the first verified frame. Four probes (unknown method, swapped nonce, foreign URI, oversize) build a forged frame in the Studio and run it through the same check; probes are tagged in the log and never sent to the app. |
| `GET /api/v1/mcp-clients:host-check`, `POST /api/v1/mcp-clients/{id}:host-check` | `/settings/connections` → other services (`EcosystemConnectorsStrip`) | One line for each service. Shows status, plus tool count and latency when online; results carry no token, token path or local path. |
| `yeisme.plugin-interop.v1` (`GET /api/v1/plugins`, `:reload`, `/{id}:toggle`, `GET /api/v1/packs`) | `/settings/extensions` (`PluginsPacksPanel`, `PluginCartridge`, `StyleGuideShelf`, `StyleGuidePlate`, `StyleGuidePreview`) | Style-guide search and category filters are server-side (`q`, `tag`). Each guide is drawn as a specimen in its own `palette_hint` and type. |
| `yeisme.design-lint.v1` (`POST /api/v1/prototypes/{id}/screens/{sid}:lint`) | The bench of a prototype → **Check** (`DesignLintPanel`) | One number out of 100 (`composite_score` × 10), one sentence and a list. Pass or fail is always read from `passed`; the floor is 60. What must change stands first, then what would be better, then what is worth a look; advisory findings stand apart and are not counted. A finding that can be mended without anybody's opinion shows what stands there now and what will stand there (`lintFixes.ts`, colours from the prototype's design system), and makes exactly that change after the user agrees, as a new version. Everything else goes to the Agent as a request. |
| Design tokens (`GET /api/v1/design-systems/{id}/tokens`, `:import-dtcg`, `:extract-brand`) | Design systems → `tokens.json` tab (`DtcgTokensPane`) and DTCG / BrandKit dialog (`DtcgBrandModal`) | The system is shown as a live specimen board (type, components, palette, four WCAG-graded text pairs, radii). The dialog parses the pasted DTCG JSON or HTML locally as a preview; the server stays the only importer. The export is read-only and keyed by revision; a created system is inserted into the list cache and selected immediately. |

