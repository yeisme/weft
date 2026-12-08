# Vercel and Cloudflare cloud deploy

## Purpose

Authenticate with Vercel or Cloudflare Pages through local CLI sessions or an owner-only local credential vault, compile single-pack storefronts or full multi-pack bilingual Creator Hubs, deploy with live progress updates, or export zero-account offline static ZIP bundles.

## Requirements

### Requirement: Dual-channel Vercel and Cloudflare auth with zero plaintext leakage

The daemon SHALL expose `GET /api/v1/deploy/providers`, `POST /api/v1/deploy/providers/{provider}:connect`, `POST /api/v1/deploy/providers/{provider}:cli-login` and `DELETE /api/v1/deploy/providers/{provider}` for `provider IN ('vercel', 'cloudflare')`:

- Provider status detection SHALL check local `vercel` / `wrangler` CLI availability via `exec.LookPath`, inspect CLI auth files using `os.UserHomeDir()` / `os.UserConfigDir()` (never hardcoded host paths), check environment tokens (`VERCEL_TOKEN`, `CLOUDFLARE_API_TOKEN`), and check owner-only `0600` `agent.Credentials` entries (`deploy-vercel`, `deploy-cloudflare` in `${WEFT_DATA}/provider_credentials.json`).
- `:connect` SHALL verify supplied tokens against Vercel (`GET /v2/user`, `GET /v2/teams`) or Cloudflare (`GET /client/v4/user/tokens/verify`, `GET /client/v4/accounts`), auto-discover available Teams or Accounts, persist the token strictly in `0600` `provider_credentials.json`, and return a redacted `DeployProviderStatusDTO`.
- `:cli-login` SHALL launch non-blocking `vercel login` / `wrangler login` when the CLI is installed (parsing OAuth URLs and device codes and streaming `deploy.progress` SSE events) or return a guided install/login command hint without crashing when absent.
- Plaintext cloud tokens MUST NEVER be stored in SQLite, written to logs, exported in `.weftpack` archives or returned in any HTTP response.

#### Scenario: Inspect provider status without exposing credentials

- **WHEN** a client requests `GET /api/v1/deploy/providers`
- **THEN** the response lists both `vercel` and `cloudflare` entries containing `connected`, `auth_source`, `cli_installed`, `accounts` and `token_create_url`
- **AND** zero plaintext token values or secret fields appear anywhere in the payload

### Requirement: Offline static deploy ZIP for single packs and bilingual Creator Hubs

`GET /api/v1/deploy/bundle.zip` (accepting `target=project|hub`, optional `project_id` and `locale=zh-CN|en|bilingual`) and `weft deploy bundle --target hub|project [--project <id>] --out <file.zip>` SHALL generate a valid static deployment ZIP without requiring any cloud account:

- The ZIP MUST contain `index.html`, valid JSON `vercel.json`, `wrangler.toml` and deployment instructions (`README.deploy.md`).
- `target=project` SHALL compile the selected project's privacy-filtered storefront (excluding `user-private` and non-normal sensitivity items).
- `target=hub` SHALL compile a standalone bilingual Creator Portfolio Hub indexing all `realized` and `monetized` projects with zero-script CSS `中 / EN` switching, pricing and HTTPS checkout links.
- Every generated `index.html` MUST contain zero `allow-same-origin` directives.

#### Scenario: Download an offline bilingual Creator Hub ZIP with zero accounts connected

- **WHEN** a client requests `GET /api/v1/deploy/bundle.zip?target=hub&locale=bilingual` on a seeded vault with no Vercel or Cloudflare tokens configured
- **THEN** the response is a valid ZIP archive containing `index.html`, `vercel.json` and `wrangler.toml`
- **AND** `index.html` renders bilingual hub markup with zero `allow-same-origin`

### Requirement: One-click cloud deployment, SSE progress, history and `showcase_url` writeback

Migration `007_m12_tasks_topics_deploy` SHALL add `deployments(id, provider, target_kind, project_id, site_name, locale, status, url, inspect_url, account_name, summary, error_message, duration_ms, created_at, updated_at)`. `POST /api/v1/deploy/run` SHALL accept `{provider, target_kind, project_id?, site_name?, locale?, account_id?}` where `provider IN ('vercel', 'cloudflare', 'bundle')`:

- Broadcast step-by-step progress over `GET /api/v1/events` as `deploy.progress`.
- Support direct Vercel Deployments API v13 file uploads (no local CLI required), Cloudflare Pages API / Wrangler deployment, and offline `bundle` runs.
- Persist every run in `deployments` readable via `GET /api/v1/deploy/history?limit=30`.
- When `target_kind == "project"` completes with an HTTPS live `url`, automatically write that URL back to `creator_projects.showcase_url`.

#### Scenario: Record a bundle deployment in history

- **WHEN** a client sends `POST /api/v1/deploy/run` with `{"provider":"bundle","target_kind":"hub","locale":"bilingual"}`
- **THEN** the deployment completes with `status: "ready"`, broadcasts `deploy.progress` over SSE, and appears in `GET /api/v1/deploy/history`

### Requirement: Monetize Cloud Deploy UI integration

`MonetizePage` SHALL switch cleanly between **Product Shelf** and **Cloud Deploy** via `SegmentedPill` without adding extra left-rail top-level clutter. `CloudDeployPanel` SHALL present dual Vercel/Cloudflare `DeployProviderCard` widgets (browser quick login + paste-token verify + `CustomSelect` team/account picker), a one-click deploy composer with live SSE step progress, offline `.zip` export and deployment history. Each `PackProductCard` SHALL expose a **One-Click Deploy** button opening `DeployQuickModal` pre-selected to that project.

#### Scenario: Launch quick deploy from a Monetize pack card

- **WHEN** a creator clicks **One-Click Deploy** on a `PackProductCard`
- **THEN** `DeployQuickModal` opens pre-targeted to that project with `Vercel`, `Cloudflare Pages` and offline `ZIP` options

See also: [Vercel and Cloudflare cloud deploy guide](../../../docs/deploy-vercel-cloudflare.md) · [M12 design](../../changes/m12-live-md-tasks-topics-deploy/design.md)
