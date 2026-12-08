## ADDED Requirements

### Requirement: Persistent research watches and digests (Migration 008)

Migration `008_m13_canvas_research_remote_acp.{up,down}.sql` SHALL define `research_watches` and `research_digests` with cascade deletion on `watch_id`:

- `research_watches(id, target_kind CHECK('topic','asset'), target_id, name, urls_json, keywords_json, prompt, schedule CHECK('manual','6h','daily','weekly'), agent_id, enabled DEFAULT 1, last_run_at, next_run_at, last_status CHECK('idle','running','succeeded','failed'), last_error, unread_count DEFAULT 0, created_at, updated_at)`
- `research_digests(id, watch_id REFERENCES research_watches(id) ON DELETE CASCADE, target_kind, target_id, title, summary_md, diff_highlights_json, sources_json, attached_asset_ids_json, provider_mode DEFAULT 'offline_digest', duration_ms DEFAULT 0, read_at, created_at)`

Starter workspace seeding (`POST /api/v1/vault/starter:seed?locale=zh-CN|en`) SHALL seed at least 1 enabled research watch and 1 readable digest with `diff_highlights` and `attached_asset_ids`.

#### Scenario: Inspect seeded research watch and digest

- **WHEN** a client seeds a workspace and requests `GET /api/v1/research/watches` and `GET /api/v1/research/digests`
- **THEN** both responses return HTTP `200` with the seeded watch (`watches`) and structured digest (`digests`) including diff highlights and attached asset IDs

### Requirement: SSRF-safe URL fetcher and bounded extraction

`internal/research/fetcher.go` SHALL fetch only `http` and `https` URLs, resolve target hostnames before dialing, reject loopback, RFC1918 private, link-local, cloud-metadata (`169.254.169.254`), multicast and unspecified IP addresses (unless explicitly overridden by unit-test transport injection), enforce a `1 MiB` response body cap and `12s` timeout, and extract HTML `<title>`, meta description, cleaned text excerpt and key links.

#### Scenario: Block private or metadata URLs during research fetch

- **WHEN** a watch contains `http://127.0.0.1:8080/secret` or `http://169.254.169.254/latest/meta-data`
- **THEN** the fetcher rejects the URL before opening a network connection and records the safe error without leaking internal endpoints

### Requirement: Scheduled autonomous runner, diff synthesis and Vault attachment

The daemon SHALL run a `60s` background scheduler during `weft up` (stopping cleanly on context cancellation) to execute due enabled watches (`6h`, `daily`, `weekly`) and expose `GET/POST /api/v1/research/watches`, `PATCH/DELETE /api/v1/research/watches/{id}`, `POST /api/v1/research/watches/{id}:run` (supporting `{"force": true}`), `GET /api/v1/research/digests` and `POST /api/v1/research/digests/{id}:mark-read`.

Each run SHALL fetch configured URLs with concurrency `<= 2`, invoke the bound BYOK/local ACP/remote ACP agent or fall back honestly to `offline_digest`, compute `diff_highlights` relative to the prior digest, save captured sources as deduplicated Vault assets linked to the target Topic or Asset, update watch timestamps and `unread_count`, and broadcast `research.digest` over SSE.

#### Scenario: Trigger an immediate manual research run

- **WHEN** a creator clicks **Run Now** or calls `POST /api/v1/research/watches/{id}:run` with `{"force": true}`
- **THEN** the daemon returns `{watch, digest, attached_assets}`, persists the digest in `research_digests`, broadcasts `research.digest` over SSE and updates unread counts

### Requirement: Topic and Asset research watch Studio UI

`ResearchWatchPanel` and `ResearchWatchModal` SHALL be embedded in `TopicModuleWorkspace` and reachable from `TopicsPage` cards and `AssetInspector` for URL/spark assets, supporting multiple URLs, keywords, research prompt, schedule selection (`manual`/`6h`/`daily`/`weekly`) and custom popover Agent selection (zero native `<select>`), displaying diff highlights, clickable auto-attached Vault asset chips, **Mark Read** and **Send to Spatial Canvas**.

#### Scenario: Send a research digest to the Spatial Canvas

- **WHEN** a creator clicks **Send to Spatial Canvas** on a digest card inside `ResearchWatchPanel`
- **THEN** Studio creates a `digest` node on the `default` canvas board via `POST /api/v1/canvas/nodes` referencing that digest
