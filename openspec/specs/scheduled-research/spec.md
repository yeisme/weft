# Autonomous scheduled agent research watches

## Purpose

Continuously monitor creator-selected URLs, topics and spark assets on a schedule inside the local Weft daemon with strict SSRF protection, synthesizing diff-highlighted research digests and automatically attaching deduplicated Vault assets.

## Requirements

### Requirement: Persistent research watches and digests (Migration 008)

Migration `008_m13_canvas_research_remote_acp.{up,down}.sql` SHALL define `research_watches` and `research_digests` with cascade deletion on `watch_id`:

- `research_watches(id, target_kind CHECK('topic','asset'), target_id, name, urls_json, keywords_json, prompt, schedule CHECK('manual','6h','daily','weekly'), agent_id, enabled DEFAULT 1, last_run_at, next_run_at, last_status CHECK('idle','running','succeeded','failed'), last_error, unread_count DEFAULT 0, created_at, updated_at)`
- `research_digests(id, watch_id REFERENCES research_watches(id) ON DELETE CASCADE, target_kind, target_id, title, summary_md, diff_highlights_json, sources_json, attached_asset_ids_json, provider_mode DEFAULT 'offline_digest', duration_ms DEFAULT 0, read_at, created_at)`

Starter workspace seeding (`POST /api/v1/vault/starter:seed?locale=zh-CN|en`) SHALL seed at least 1 enabled sample research watch and 1 readable sample digest with `diff_highlights` and `attached_asset_ids`.

#### Scenario: Inspect seeded research watch and digest

- **WHEN** a client seeds a workspace and requests `GET /api/v1/research/watches` and `GET /api/v1/research/digests`
- **THEN** both endpoints return HTTP `200` with the seeded watch (`watches`) and digest (`digests`) containing diff highlights and attached asset IDs

### Requirement: SSRF-safe URL fetcher and extraction bounds

`internal/research/fetcher.go` SHALL accept only `http` and `https` schemes, resolve target IPs prior to connecting and reject loopback (`127.0.0.0/8`, `::1`), RFC1918 private, link-local / cloud metadata (`169.254.0.0/16`, `fe80::/10`), multicast and unspecified addresses (overridable strictly in unit tests via injected transport), enforce a `1 MiB` maximum body size and `12s` timeout, and extract `<title>`, meta description, readable excerpt and key links.

#### Scenario: Reject loopback and cloud metadata targets

- **WHEN** a research watch lists `http://127.0.0.1:17788/api/v1/vault/assets` or `http://169.254.169.254/latest/meta-data`
- **THEN** the fetcher blocks the request before dialing and records a safe error without contacting internal addresses

### Requirement: Background scheduler, Agent/offline synthesis and Vault asset attachment

`weft up` SHALL run a `60s` background ticker (`internal/research/scheduler.go`) that dispatches due enabled watches (`6h`, `daily`, `weekly`) and stops cleanly on context cancellation. The daemon SHALL expose:

- `GET/POST /api/v1/research/watches` and `PATCH/DELETE /api/v1/research/watches/{id}`
- `POST /api/v1/research/watches/{id}:run` (supporting `{"force": true}`, returning `{watch, digest, attached_assets}`)
- `GET /api/v1/research/digests` and `POST /api/v1/research/digests/{id}:mark-read`

Each run SHALL fetch configured URLs with concurrency `<= 2`, invoke the bound BYOK/local ACP/remote ACP agent or fall back honestly to `offline_digest`, compute `diff_highlights` vs the prior digest, save captured sources as deduplicated Vault assets linked to the target Topic or Asset, update watch status/timestamps/`unread_count`, and broadcast `research.digest` over SSE.

#### Scenario: Trigger an immediate run and mark digest read

- **WHEN** a client calls `POST /api/v1/research/watches/{id}:run` with `{"force": true}` and subsequently calls `POST /api/v1/research/digests/{digestId}:mark-read`
- **THEN** the run persists a structured digest, broadcasts `research.digest`, increments unread count, and `:mark-read` clears the digest's unread state

### Requirement: Topic and Asset research watch Studio UI

`ResearchWatchPanel` and `ResearchWatchModal` SHALL be embedded in `TopicModuleWorkspace` and accessible from `TopicsPage` cards and `AssetInspector` for URL/spark assets. Creators SHALL be able to configure multiple URLs, keywords, research prompt, schedule (`manual`/`6h`/`daily`/`weekly`) and Agent (custom popover, zero native `<select>`), trigger **Run Now**, inspect diff highlights and clickable auto-attached Vault asset chips, click **Mark Read** and click **Send to Spatial Canvas**.

#### Scenario: Create a watch from a URL asset in AssetInspector

- **WHEN** a creator opens a URL spark in `AssetInspector` and creates a `daily` watch via `ResearchWatchModal`
- **THEN** `POST /api/v1/research/watches` persists the watch with `target_kind = "asset"` and enables 1-click immediate runs

### Requirement: Research CLI parity (`weft research`), automation trigger and Studio Pulse telemetry

The CLI SHALL provide `weft research <list|add|run|digests>` supporting `--topic <id>`, `--asset <id>`, `--name <name>`, repeatable `--url <url>`, `--schedule <manual|6h|daily|weekly>`, `--force`, `--no-daemon` and `--json` via the leader daemon or direct local vault fallback. Completed digests SHALL feed `research.digest` triggers in `internal/engine/` (including disabled-by-default `research-digest-to-canvas`), `research_watches_active`/`research_digests_total`/`research_unread` in `GET /api/v1/insights` `studio_pulse`, and `research_watches` in `weft doctor --json`.

#### Scenario: Inspect watches from CLI without a running daemon

- **WHEN** an operator runs `weft research list --no-daemon --json` against a seeded vault
- **THEN** the command exits `0` and outputs JSON containing the seeded research watch

See also: [Spatial canvas and research watches guide](../../../docs/spatial-canvas-and-research.md) · [M14 design](../../changes/m14-studio-flow-cli-automation-closure/design.md) · [M13 design](../../changes/m13-spatial-canvas-remote-acp-research/design.md)
