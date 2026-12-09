# Licensing and AuthModal

## ADDED Requirements

### Requirement: Local-first core and on-demand authentication

A fresh installation SHALL initialize a local owner and default workspace and SHALL allow the core capture, organization, research, writing and pack workflows without login. Studio SHALL open an on-demand `AuthModal` with exactly three paths: `OAuth PKCE`, `Headless Server` and `Offline Pro License`. Closing the modal SHALL preserve local work.

#### Scenario: Work offline before signing in

- **WHEN** a creator opens a fresh vault with no network connection
- **THEN** local capture, editing and export remain available as the local owner
- **AND** no provider login prompt blocks the first-run workflow

#### Scenario: Choose a headless or license path

- **WHEN** a creator opens AuthModal from Account or a gated action
- **THEN** the modal shows OAuth PKCE, Headless Server and Offline Pro License tabs
- **AND** the selected tab and the gated feature are retained when the modal is reopened

### Requirement: OAuth PKCE and headless connection

The OAuth tab SHALL use RFC 7636 S256 with expiring state and exact redirect binding. OAuth secrets and session credentials SHALL remain in the owner-only credential store. The Headless Server tab SHALL connect through the existing pairing or session contract and SHALL not require a hosted Weft account.

#### Scenario: Start an OAuth flow

- **WHEN** a creator chooses a configured OAuth provider
- **THEN** the authorization request contains a state, S256 challenge and exact registered redirect URI
- **AND** provider secrets are absent from API responses and browser-visible diagnostics

### Requirement: Offline Ed25519 Pro license

License keys SHALL use `WEFT-PRO.<payload>.<sig>`, where payload and signature are base64url segments and the signature verifies the canonical payload bytes with Ed25519. The payload SHALL identify `key_id`, `plan`, `edition`, `product`, `holder`, `seats`, `issued_at` and optional `expires_at` and feature claims. The verifier SHALL reject unknown products, invalid signatures, malformed dates, expired keys and tampered payloads without replacing the last valid state.

#### Scenario: Activate a perpetual key offline

- **WHEN** a creator supplies a valid `product=weft`, `plan=pro`, perpetual key and configured public key
- **THEN** activation returns `tier=pro`, `pro_active=true` and the public holder summary
- **AND** `${WEFT_DATA}/license.json` is written with mode `0600`

### Requirement: Trial and rollback protection

`POST /api/v1/license/trial:start` SHALL provide one local 14-day trial. Trial state SHALL persist its start, end, use marker and greatest observed wall-clock timestamp. `trial_days_left` SHALL be an integer from 0 through 14. A backward wall-clock movement or malformed state SHALL never extend the trial. Repeated starts after use SHALL be idempotent and SHALL not reset the end timestamp.

#### Scenario: Start and restart the trial

- **WHEN** a Free creator starts the trial for the first time
- **THEN** the response reports `tier=trial`, `pro_active=true`, `trial_active=true`, `trial_used=true` and `trial_days_left=14`
- **AND** restarting the daemon or repeating the request keeps the original end timestamp

#### Scenario: Detect a clock rollback

- **WHEN** the current wall clock is earlier than the greatest timestamp recorded by the trial state
- **THEN** the verifier does not add trial time
- **AND** the status remains bounded by the original end timestamp and exposes a deterministic local error or expired state

### Requirement: Five soft entitlement gates

The entitlement service SHALL report Free limits of `max_sync_peers=2`, `max_research_watches=3`, `max_workspaces=1`, `remote_acp=false` and `white_label_branding=false`. Optional requests beyond those limits SHALL return HTTP `402` with `error.code=PRO_REQUIRED` and `error.details.feature` set to one of the five exact keys. `WEFT_ENTITLEMENT_MODE` SHALL accept `enforced` and `soft` and SHALL be reported by status.

#### Scenario: Explain a Free upgrade path

- **WHEN** a Free creator adds a third sync peer, fourth research watch, second workspace, remote ACP node or white-label project setting
- **THEN** the API returns `402 PRO_REQUIRED` with the matching feature key
- **AND** the client can open AuthModal on the Pro License tab with that feature context

### Requirement: Atomic idempotent local claim

`POST /api/v1/auth/claim-local` SHALL atomically bind an authenticated external identity to the local owner and record a unique identity claim. The request SHALL accept an idempotency key. Replaying the same key SHALL return the original result without duplicate claims. A request that still targets `usr_local_owner` without a claimable external identity SHALL return `400 INVALID_ARGUMENT`.

#### Scenario: Retry a local claim

- **WHEN** a client submits a valid claim and retries it after a network timeout with the same idempotency key
- **THEN** both responses identify one claim and the database contains one identity claim row
- **AND** a concurrent different claim cannot partially update the owner or workspace

### Requirement: Free attribution and Pro white label

Free showcase HTML SHALL include a restrained `Built with Weft` footer. Pro, Studio and Team projects SHALL accept `hide_branding` and `custom_footer`. A hidden default footer SHALL be replaced by escaped custom text. Resetting `hide_branding=false` and `custom_footer=""` SHALL restore the Free attribution.

#### Scenario: Use a custom storefront footer

- **WHEN** a trial or Pro project sets `hide_branding=true` and `custom_footer="Studio Custom Brand 2026"`
- **THEN** showcase HTML includes the custom text and excludes `Built with Weft` and `由 Weft`
- **AND** the same update on Free returns `402 PRO_REQUIRED` with `white_label_branding`

### Requirement: Migration 010 and diagnostics

Migration `010` SHALL add `identity_claims` and the `hide_branding` and `custom_footer` columns on `creator_projects` without changing existing IDs or content. It SHALL have matching up and down scripts. `weft doctor --json` SHALL report schema version `10`, a valid license tier in `free`, `trial`, `pro`, `studio` or `team`, and an integer `trial_days_left`.

#### Scenario: Upgrade an existing vault

- **WHEN** a schema 9 vault starts after the M16 migration is installed
- **THEN** the identity claim table and both project columns exist in SQLite
- **AND** existing projects, local identity and sync records remain readable

### Requirement: License CLI

The CLI SHALL expose `weft license keygen`, `issue`, `activate`, `trial` and `status`. JSON output SHALL be stable enough for scripts. `keygen` SHALL return public and private key material only to the invoking operator. `issue` SHALL support private-key file, plan, edition, product and holder inputs. `activate` and `status` SHALL support `--no-daemon --json`. A tampered key SHALL exit non-zero.

#### Scenario: Issue, activate and inspect a key

- **WHEN** an operator generates a key pair, issues a Pro perpetual Weft key, activates it offline and requests status
- **THEN** each command succeeds with machine-readable output and status reports `tier=pro`
- **AND** replacing the signature bytes causes activation to fail without changing `license.json`
