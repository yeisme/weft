# M13 spatial canvas, autonomous research watches, remote ACP and macOS workbench craft design

## Context

Weft runs as a local-first, single-leader pure-Go daemon (`CGO_ENABLED=0`, SQLite WAL + SHA-256 CAS + RAM bitset index) serving Preact Studio and the MyGo desktop shell. M13 (`v1.3.0`) builds directly on M12 (`v1.2.0`, Migration `007`) to elevate daily ergonomics (symmetrical edge-hover drawers, mutual-exclusion direct-input Agent bar, Apple Photos continuous zoom, zero-shift popovers, macOS context menus, `Alt+N` quick-create, global `⌘Z`/`⇧⌘Z` undo/redo, dedicated `/search`), turn `/tasks` into an infinite Spatial Canvas with 1-click Compact Checklist, add an SSRF-safe autonomous research watch daemon, and implement self-contained pure-Go `acp.remote.v1` remote node orchestration compatible with `yeisme-agent` / `lares-node`.

## Goals

1. Deliver a calm, symmetrical macOS workbench shell where collapsed sidebars disappear 100% into edge hover handles, `FloatingAgentBar` never collides with the open right AI drawer and supports immediate typing with `@`/`/`, filters never shift layout, Library zoom scales continuously (`120–420px`), and `Alt+N`, right-click menus and `⌘Z`/`⇧⌘Z` work uniformly across views.
2. Provide unified cross-entity search (`GET /api/v1/search`) via both Spotlight instant preview and a dedicated `/search` center across assets, tasks, topics, projects, research digests and tags.
3. Upgrade `/tasks` to a durable Infinite Spatial Canvas (`canvas_nodes`, `canvas_edges`) supporting 6 rich node kinds, SVG cubic-bezier edges, minimap, batch persistence and a 1-click Compact Checklist view.
4. Run SSRF-safe scheduled Agent Research Watches (`research_watches`, `research_digests`) inside `weft up` with diff highlights, automatic deduplicated Vault asset attachment and honest offline digest fallback.
5. Implement pure-Go `acp.remote.v1` remote ACP with zero external repo imports, locked 6-engine SHA-256 attestation, strict `agy-acp` local-only compliance (`agy_reverse_proxy_prohibited`), deterministic R0–R4 risk classification, 14-rule RE2 pre-transmission secret scrubbing, `0600` token vault isolation and `WSCloseRevoked = 4003` revocation.
6. Preserve every standing repository invariant (`CGO_ENABLED=0`, zero `-race`, `desktop/main.go <= 150`, non-test `.tsx <= 400`, `0` `<select>`, `0` `allow-same-origin`, `0` `net/http` in `internal/mcpserver`, exact 10 MCP tools, `0` absolute host home-path leaks).

## Decisions

### 1. Migration `008` and Domain Storage (`008_m13_canvas_research_remote_acp.{up,down}.sql`)

- **Five new tables + row-preserving `acp_agents` rebuild:**
  - `canvas_nodes(id, board_id DEFAULT 'default', kind CHECK('task','asset','note','topic','digest','frame'), ref_id, title, body_md, x, y, w DEFAULT 260, h DEFAULT 150, color, collapsed DEFAULT 0, z_index DEFAULT 1, meta_json DEFAULT '{}', created_at, updated_at)` indexed on `(board_id, z_index)`.
  - `canvas_edges(id, board_id DEFAULT 'default', source_node_id REFERENCES canvas_nodes(id) ON DELETE CASCADE, target_node_id REFERENCES canvas_nodes(id) ON DELETE CASCADE, label, style CHECK('solid','dashed'), color, created_at)` indexed on `(board_id)`.
  - `research_watches(id, target_kind CHECK('topic','asset'), target_id, name, urls_json, keywords_json, prompt, schedule CHECK('manual','6h','daily','weekly'), agent_id, enabled DEFAULT 1, last_run_at, next_run_at, last_status CHECK('idle','running','succeeded','failed'), last_error, unread_count DEFAULT 0, created_at, updated_at)`.
  - `research_digests(id, watch_id REFERENCES research_watches(id) ON DELETE CASCADE, target_kind, target_id, title, summary_md, diff_highlights_json, sources_json, attached_asset_ids_json, provider_mode DEFAULT 'offline_digest', duration_ms DEFAULT 0, read_at, created_at)`.
  - `remote_acp_nodes(id, node_id UNIQUE, name, endpoint_url, transport CHECK('wss','https_sse'), state CHECK('enrolling','online','degraded','draining','offline','revoked'), engines_json, sandbox_tier CHECK('tier1_os_sandbox','tier2_hardened_container','tier3_kata_microvm','none'), allowed_risk_tier CHECK('R0','R1','R2','R3'), tls_ca_path, redaction_count DEFAULT 0, last_heartbeat_at, last_error, created_at, updated_at)`.
  - Safe table rebuild of `acp_agents` preserving all existing rows while widening `kind CHECK('byok','acp_stdio','headless_cli','acp_remote')` and adding `remote_node_id TEXT NOT NULL DEFAULT ''` and `engine_id TEXT NOT NULL DEFAULT ''`.
- **Credential isolation:** Remote node bearer tokens and one-time `enr_...` enrollment secrets are stored exclusively inside `${WEFT_DATA}/provider_credentials.json` (`0600` owner-only via `internal/agent/credentials.go`), never persisted in SQLite and never echoed in `GET` list/detail payloads (which report `has_token: true` only; one-time `enr_...` appears solely in the `POST /api/v1/acp/remote/nodes:enroll` creation response).
- **Starter workspace seed (`starter:seed?locale=zh-CN|en`):** Seeds the `default` Spatial Canvas board with 2 topic frames, linked task cards, asset preview cards, 1 research digest card and 4 edges, plus 1 enabled sample research watch ("瑞士排版趋势监测" / "Swiss Editorial Trends Watch") and 1 readable sample digest with `diff_highlights` and `attached_asset_ids`.

### 2. Pure-Go Remote ACP (`internal/acp/remote/`)

Self-contained pure Go (`CGO_ENABLED=0`) aligned wire-for-wire with `yeisme-agent` / `lares-node` without importing external repositories:

- **Wire envelope (`proto_v2.go`):** `ProtocolV2 = "acp.remote.v1"`, `NodeProtocolV2 = "lares.node.v2"`, `MaxFrameV2 = 1 << 20` (1 MiB hard frame ceiling), `WSCloseRevoked = 4003`, `WSCloseSuperseded = 4009`, `EnvelopeV2`, `FrameMeta`, all 17 canonical `EventType` values (`run.state_changed`, `turn.started`, `turn.completed`, `text.delta`, `turn.summary_delta`, `tool.call.proposed`, `tool.call.updated`, `tool.call.completed`, `tool.approval.requested`, `tool.approval.resolved`, `diff.snapshot`, `usage.reported`, `budget.tick`, `attention.changed`, `control.mode_changed`, `artifact.published`, `run.terminal`) and canonical error codes (`agy_reverse_proxy_prohibited`, `policy_r4_forbidden`, `self_approval_forbidden`, `node_revoked`, `payload_too_large`, `control_epoch_conflict`, `superseded`, `revoked`, `engine_not_attested`, `enrollment_token_invalid`).
- **Locked 6-engine registry (`engines.go`):** `claude-acp`, `codex-acp`, `agy-acp` (`LocalOnlyNonRoute: true`), `pi-acp`, `opencode-acp` and `mcp-native`. Discovery uses shell-free `exec.LookPath` + symlink resolution + SHA-256 binary digesting and sanitizes any `$HOME` prefix to `~/` so raw host home paths never appear in API responses or logs.
- **AGY local-only compliance:** Any attempt to register `agy-acp` on an `acp_remote` agent, reverse-proxy `agy-acp`, or classify a remote `agy-acp` call fails closed at tier `R4` with `agy_reverse_proxy_prohibited`.
- **Deterministic R0–R4 risk classifier (`risk.go`):**
  - `R0`: Read-only tools (`fs/read_text_file`, `fs.read`, `git.status`, `git.diff`, `git.log`, `session.transcript.replay`, `mcp.read.*`) -> auto-allow.
  - `R1`: Bounded local workspace writes (`fs/write_text_file`, `fs.write`, `edit_file`, `write_file`, `git.branch`, `test.unit`) -> profile-allowed or single approval.
  - `R2`: External/shared mutations (`git.push`, `git.create_pr`, `git.revert_file`, `mcp.write.*`, package/network installs, unclassified shell tools) -> approval required, `allow_always` stripped.
  - `R3`: High-risk governance/prod deploys (`node.revoke`, `deploy.production`, `credential.mutate`, protected-branch force push, `kubectl apply`, `terraform apply`) -> step-up approval required, `allow_always` forbidden (`allow_always_permitted: false` / `strip_allow_always: true`).
  - `R4`: Non-overridable hard blocks — self-approval (`self_approval_forbidden`), disabling audit/redaction, remote `agy-acp` proxy (`agy_reverse_proxy_prohibited`), `go test -race`, destructive root commands, and hard-denied credential paths (`~/.ssh`, `.env`, `master.key`, `provider_credentials.json`, `/var/run/docker.sock`).
- **Pre-transmission RE2 secret scrubber (`scrubber.go`):** 14 pre-compiled linear-time RE2 rules (`pem_private_key`, `auth_header`, `cookie_header`, `api_key_header`, `aigora_key`, `enrollment_token`, `anthropic_key`, `openai_key`, `github_token`, `aws_access_key`, `gcp_api_key`, `jwt_token`, `signed_url_param`, `generic_secret_kv`) plus hard-denied path blocking. Every remote prompt, event and diff is scrubbed before leaving the process and emits only zero-plaintext `RedactionSummary{TotalRedactions/TotalHits, RulesHit}` incrementing `remote_acp_nodes.redaction_count`.
- **Enrollment, execution and revocation (`client.go`, `hub.go`, `internal/acp/manager.go`):** `:enroll` mints a one-time `enr_...` secret in the `0600` store and returns the ready-to-run `lares-node connect --hub <endpoint> --token enr_... --protocol acp.remote.v1` command; `:health` probes node liveness; `:revoke` marks the node `revoked`, closes active tunnels with `WSCloseRevoked = 4003` and removes its credential; `acp.Manager` integrates `kind = "acp_remote"` cleanly with pre-send scrubbing and graceful offline/revoked errors.

### 3. Autonomous Scheduled Research Daemon (`internal/research/`)

- **SSRF-safe fetcher (`fetcher.go`):** Accepts only `http`/`https`, resolves target IPs via custom dialer checks rejecting loopback (`127.0.0.0/8`, `::1`), RFC1918 private networks, link-local / cloud metadata (`169.254.0.0/16`, `fe80::/10`), multicast and unspecified addresses (overridable strictly through unit-test transport injection), enforces a `1 MiB` response body cap and `12s` timeout, and extracts HTML `<title>`, meta description, readable text excerpt and key links.
- **Watch runner (`runner.go`):** Executes a `ResearchWatch` (max URL concurrency `<= 2`), passes extracted pages and watch prompt/keywords to the bound agent (BYOK, local ACP or remote ACP) or synthesizes an honest structured `offline_digest` when offline/unconfigured, computes `diff_highlights` against the previous digest for that watch, saves newly captured sources as deduplicated Vault assets linked to the target Topic or Asset, persists `research_digests`, advances `last_run_at`/`next_run_at`/`last_status`/`unread_count`, and broadcasts SSE `research.digest`.
- **Background scheduler (`scheduler.go` & `cmd/weft`):** Runs a `60s` ticker inside `weft up`, dispatches due enabled watches (`6h`, `daily`, `weekly`) without blocking HTTP handlers, and shuts down cleanly on context cancellation.

### 4. Symmetrical Shell, Mutual-Exclusion Agent Bar, Continuous Zoom, Spatial Canvas & `/search`

- **Symmetrical edge-hover drawers (`LeftDrawerHost.tsx`):** Removes `LeftRailCollapsed.tsx` completely. Collapsing the left sidebar (`⌘B`) gives `<main>` 100% width and leaves only a `6px` left-edge hot zone + centered `20×64px` pill handle matching `RightDrawerHost.tsx`, sliding out a frosted glass `232px` drawer after `120ms` with focus lock and a Pin button.
- **Mutual-exclusion direct `FloatingAgentBar.tsx` + dual `@`/`/`:** `ui.ts` tracks `rightDrawerPeeking`; whenever the right AI drawer is visible (`(!inspectorCollapsed || rightDrawerPeeking) && inspectorTab === 'ai'`), `FloatingAgentBar` does not render. Otherwise it mounts as a translucent single-line direct-input pill (`opacity-65 hover:opacity-90` -> solid opaque surface on focus/typing) with upward `MarkdownMentionPopover` (`placement="top"`) for `@` (assets, tasks, topics, modules, projects, tags) and `/` (built-in commands + ACP skills). Submitting (`Enter`) dispatches and reveals the right AI drawer. `AgentThreadView.tsx` wires the exact same upward `@`/`/` popover.
- **Global Undo/Redo & `Alt+N` Quick-Create:** `undoStore.ts` retains up to 30 reversible entries and subscribes to `window` `CustomEvent('weft:register-undo', { detail: { label, undo, redo } })` so Library, Spatial Canvas, Tags and Topics register undoable mutations without tight coupling. `AppShell.tsx` binds `⌘Z`/`Ctrl+Z` (undo), `⇧⌘Z`/`Ctrl+Shift+Z` (redo, yielding inside text inputs), `e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyN'` (`QuickCreateModal`, macOS-safe against Option+N dead key `˜`), and `Alt+Shift+T/P/U/B` direct creation shortcuts. `TopQueryBar.tsx` hosts Undo/Redo buttons + `UndoHistoryPopover.tsx`.
- **Apple Photos continuous zoom & zero-shift popovers:** `libraryZoom.ts` persists `tileSizePx` (`120–420px`, default `236px`) controlled by a continuous slider in `TopLibraryControls.tsx`, `⌘+`/`⌘-` and `Ctrl/⌘+Wheel`. `VirtualAssetGrid.tsx` and `AssetTile.tsx` adapt column count, gap and card density across three tiers (`< 168px` contact sheet, `168–290px` living cards, `> 290px` hero gallery). Both `LibraryFilterPopover.tsx` and `SearchFilterPopover.tsx` open downward on solid opaque surfaces (`z-[75]`–`z-[85]`) with `0px` vertical layout shift.
- **Native macOS `ContextMenu.tsx`:** Portaled to `document.body` (`z-[85]`) with viewport clamping, keyboard navigation, dividers, shortcut hints and danger styling; wired onto Library `AssetTile`, `SpatialCanvas` blank canvas & nodes, `TopicsPage` cards and `TagsPage` / `TagGalleryCard`.
- **Infinite Spatial Canvas (`/tasks`):** `TasksPage.tsx` switches via `SegmentedPill` between **Spatial Canvas** (default) and **Compact Checklist**. `SpatialCanvas.tsx`, `CanvasNodeCard.tsx`, `CanvasMinimap.tsx` and `CanvasToolbar.tsx` implement pan/zoom (`35%–200%`), Fit, 16px snap-to-grid, 6 node kinds (`frame`, `task`, `asset`, `note`, `digest`, `topic`), SVG cubic-bezier edge connectors, multi-select batch drag, debounced `:batch-layout` persistence and local + global undo/redo.

## Wire Contract

### Migration `008` (`008_m13_canvas_research_remote_acp.{up,down}.sql`)

- `canvas_nodes(id, board_id, kind, ref_id, title, body_md, x, y, w, h, color, collapsed, z_index, meta_json, created_at, updated_at)`
- `canvas_edges(id, board_id, source_node_id, target_node_id, label, style, color, created_at)`
- `research_watches(id, target_kind, target_id, name, urls_json, keywords_json, prompt, schedule, agent_id, enabled, last_run_at, next_run_at, last_status, last_error, unread_count, created_at, updated_at)`
- `research_digests(id, watch_id, target_kind, target_id, title, summary_md, diff_highlights_json, sources_json, attached_asset_ids_json, provider_mode, duration_ms, read_at, created_at)`
- `remote_acp_nodes(id, node_id, name, endpoint_url, transport, state, engines_json, sandbox_tier, allowed_risk_tier, tls_ca_path, redaction_count, last_heartbeat_at, last_error, created_at, updated_at)`
- `acp_agents` rebuilt in-place with `kind IN ('byok','acp_stdio','headless_cli','acp_remote')`, `remote_node_id`, `engine_id`

### EventHub SSE Events (`GET /api/v1/events`)

- `canvas.updated` — spatial canvas node/edge created, updated, batch-moved or deleted
- `research.digest` — scheduled or manual research watch finished and persisted a new digest
- `acp.remote.node` — remote ACP node enrolled, health-checked, updated, revoked or removed

### HTTP Endpoints

| Surface | Contract |
| --- | --- |
| `GET /api/v1/search?q=&scope=all\|assets\|tasks\|topics\|projects\|digests\|tags&stage=&media_kind=&source=&min_rating=&color=&tag=&limit=40` | Cross-entity search returning `{query, scope, total, counts: {assets, tasks, topics, projects, digests, tags}, hits: [{entity_kind, id, title, snippet, matched_terms, meta, route}]}`. |
| `GET /api/v1/canvas/boards`, `GET /api/v1/canvas/boards/{boardId}` | List `{boards: [{board_id, node_count, edge_count, updated_at}]}` or load `{board_id, nodes, edges}`. |
| `POST/PATCH/DELETE /api/v1/canvas/nodes[/{id}]`, `POST /api/v1/canvas/nodes:batch-layout` | Create/update/delete spatial nodes or persist batched `{board_id?, items: [{id, x?, y?, w?, h?, z_index?, collapsed?}]}` returning `{updated, nodes}`; emits `canvas.updated`. |
| `POST/DELETE /api/v1/canvas/edges[/{id}]` | Connect or remove cubic-bezier edges between nodes; emits `canvas.updated`. |
| `GET/POST /api/v1/research/watches`, `PATCH/DELETE /api/v1/research/watches/{id}` | Manage scheduled autonomous research watches (`manual`, `6h`, `daily`, `weekly`); list returns `{watches, items}`. |
| `POST /api/v1/research/watches/{id}:run` | Run watch immediately (accepts `{"force": true}`), returning `{watch, digest, attached_assets}` and emitting `research.digest`. |
| `GET /api/v1/research/digests`, `POST /api/v1/research/digests/{id}:mark-read` | List `{digests, items, unread_total}` (filterable by `watch_id`, `target_kind`, `target_id`, `unread_only`, `limit`; each digest carries structured `sources: [{url, title, excerpt, status?, error?}]`) and clear unread indicators returning `{digest, watch}`. |
| `GET /api/v1/acp/remote/engines` | Return `acp.remote.v1` protocol metadata and locked 6-engine local SHA-256 attestations (with `agy-acp` marked `local_only_non_route: true` and `$HOME` masked to `~/`). |
| `GET/POST /api/v1/acp/remote/nodes`, `DELETE /api/v1/acp/remote/nodes/{id}` | List (redacted, `has_token` only), register direct remote node (token stored in `0600` vault) or delete node. |
| `POST /api/v1/acp/remote/nodes:enroll` | Return `201 Created` with one-time `enr_...` token and copyable `lares-node connect --hub ... --token enr_... --protocol acp.remote.v1` command. |
| `POST /api/v1/acp/remote/nodes/{id}:health`, `:revoke` | Probe node health or revoke node immediately (`WSCloseRevoked = 4003`, purge credential); emits `acp.remote.node`. |
| `POST /api/v1/acp/remote:classify-risk`, `:scrub-preview` | Dry-run deterministic R0–R4 classification (rejecting remote `agy-acp` as `R4` `agy_reverse_proxy_prohibited`) and 14-rule RE2 scrubbing preview. |

## Risks and Verification

- **SSRF & oversized remote pages in Research Watches.** Mitigated by strict `http`/`https` scheme enforcement, resolved-IP private/loopback/metadata denylist, `1 MiB` read cap and `12s` timeout verified in `internal/research/research_test.go`.
- **AGY compliance violation or secret leakage over Remote ACP.** Mitigated by failing closed (`R4` `agy_reverse_proxy_prohibited`) in both `risk.go` and `acp.Manager`, running the 14-rule RE2 scrubber prior to outbound transmission, isolating tokens in `0600` `provider_credentials.json`, sanitizing `$HOME` paths to `~/`, and verifying `/acp/remote/engines`, `:classify-risk` and `:enroll` live in `scripts/release-verify.sh`.
- **Canvas performance & Studio structural bloat.** Mitigated by debounced `:batch-layout` writes, pure-SVG edge layer, strict `<= 400` line limit per non-test `.tsx` file, `0` native `<select>`, `0` `allow-same-origin` and opaque high-z-index popovers verified in automated tests and `1440×900` multi-theme Chromium QA.
