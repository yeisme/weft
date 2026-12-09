# Licensing and AuthModal

## Requirements

### Requirement: Local-first core and on-demand authentication

A fresh installation SHALL initialize a local owner and default workspace and SHALL allow the core capture, organization, research, writing and pack workflows without login. Studio SHALL open an on-demand `AuthModal` with exactly three paths: `OAuth PKCE`, `Headless Server` and `Offline Pro License`. Closing the modal SHALL preserve local work.

#### Scenario: Work offline before signing in

- **WHEN** a creator opens a fresh vault with no network connection
- **THEN** local capture, editing and export remain available as the local owner
- **AND** no provider login prompt blocks the first-run workflow

#### Scenario: Choose an authentication route

- **WHEN** a creator opens AuthModal from Account or a gated action
- **THEN** the modal shows OAuth PKCE, Headless Server and Offline Pro License tabs
- **AND** closing the modal leaves the local owner, drafts and vault data unchanged

### Requirement: OAuth PKCE and headless connection

The OAuth tab SHALL use RFC 7636 S256 with expiring state and exact redirect binding. OAuth secrets and session credentials SHALL remain in the owner-only credential store. The Headless Server tab SHALL connect through the pairing or session contract and SHALL not require a hosted Weft account.

#### Scenario: Start OAuth or connect to a headless server

- **WHEN** a creator chooses a configured OAuth provider or enters a headless endpoint
- **THEN** OAuth includes a state, S256 challenge and exact registered redirect URI, while headless uses the existing pairing/session flow
- **AND** provider secrets, pairing secrets and session credentials are absent from API responses

### Requirement: Signed license and trial state

License keys SHALL use `WEFT-PRO.<payload>.<sig>` with base64url payload and signature segments. The signature SHALL verify canonical payload bytes with Ed25519. The payload SHALL identify `key_id`, `plan`, `edition`, `product`, `holder`, `seats`, `issued_at` and optional `expires_at` and feature claims. The local trial SHALL last 14 days once, persist its clock-rollback guard and report an integer `trial_days_left`. Unknown products, invalid signatures, malformed dates and expired keys SHALL be rejected without replacing valid state.

#### Scenario: Activate a key or trial

- **WHEN** a creator activates a valid offline Pro key or starts the trial
- **THEN** status reports the matching tier and Pro activity without a network request
- **AND** a tampered key or backward clock cannot extend or replace valid state

#### Scenario: Start a first trial

- **WHEN** a Free creator calls `POST /api/v1/license/trial:start`
- **THEN** the response reports `tier=trial`, `pro_active=true`, `trial_active=true`, `trial_used=true` and `trial_days_left=14`
- **AND** repeated starts and daemon restarts retain the original end timestamp

### Requirement: Five entitlement gates and stable errors

Free SHALL expose limits of 2 sync peers, 3 research watches and 1 workspace, with remote ACP and white-label branding disabled. Optional requests SHALL return `402 PRO_REQUIRED` with one of `max_sync_peers`, `max_research_watches`, `max_workspaces`, `remote_acp` or `white_label_branding` in `error.details.feature`. `WEFT_ENTITLEMENT_MODE` SHALL accept `enforced` or `soft` and appear in status.

#### Scenario: Upgrade from a gated action

- **WHEN** a Free creator requests a gated optional feature
- **THEN** the response is structured and identifies the exact feature
- **AND** Studio can open the License tab of AuthModal with that context

### Requirement: Atomic local claim and Migration 010

`POST /api/v1/auth/claim-local` SHALL atomically and idempotently claim a local owner for an authenticated external identity using an idempotency key. Migration `010` SHALL add `identity_claims`, `creator_projects.hide_branding` and `creator_projects.custom_footer`, with matching up and down scripts. `weft doctor --json` SHALL report schema 10, a license tier in `free`, `trial`, `pro`, `studio` or `team`, and an integer `trial_days_left`.

#### Scenario: Validate and retry a claim

- **WHEN** a request still targets `usr_local_owner` without a claimable identity
- **THEN** it returns `400 INVALID_ARGUMENT`
- **AND** a valid retry with the same idempotency key creates one durable claim

### Requirement: License CLI

The CLI SHALL expose `weft license keygen`, `issue`, `activate`, `trial` and `status`. JSON output SHALL be machine-readable. `keygen` SHALL return public and private key material only to the invoking operator. `issue` SHALL accept a private-key file, plan, edition, product and holder. `activate` and `status` SHALL support `--no-daemon --json`. A tampered key SHALL exit non-zero and SHALL not alter the stored license.

#### Scenario: Issue and inspect a key offline

- **WHEN** an operator generates a pair, issues a Pro perpetual Weft key, activates it and requests status
- **THEN** the commands succeed without a daemon and status reports `tier=pro`
- **AND** `${WEFT_DATA}/license.json` is mode `0600` with no private key material

### Requirement: Free attribution and Pro white label

Free storefronts SHALL include `Built with Weft`. Pro, Studio and Team projects SHALL support `hide_branding` and escaped `custom_footer`, with a reset restoring the default attribution.

#### Scenario: Render a white-label storefront

- **WHEN** a Pro project sets `hide_branding=true` and a custom footer
- **THEN** showcase HTML includes the custom footer and omits the default Weft attribution
