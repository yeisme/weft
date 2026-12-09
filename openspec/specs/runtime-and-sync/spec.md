# Runtime and multi-device sync

## Purpose

Run a vault locally or on a headless server and reconcile device changes without silently losing edits.

## Requirements

### Requirement: Embedded and headless runtimes

Desktop SHALL start a client-bundled embedded backend by default and support selecting a headless target. The standalone `weft serve --headless --bind 0.0.0.0:18990` server SHALL expose its API without launching a browser. The deployment SHALL include a non-root container with a persistent `/data` volume and `/api/v1/health` probe.

#### Scenario: Inspect the selected runtime

- **WHEN** a client calls `GET /api/v1/runtime/info`
- **THEN** it sees the selected mode (`embedded` or `headless`), device identity, endpoint, LAN settings, peer and conflict counts and last sync clock
- **AND** CLI users can inspect the local vault via `weft sync status --no-daemon --json`. The `sync` command also provides `pair`, `now` and `conflicts`

### Requirement: Authenticated device pairing

LAN discovery SHALL be opt-in via UDP port 18999. An explicit reachable endpoint SHALL also support pairing. A six-digit code SHALL expire after five minutes. Claiming a valid code SHALL establish device HMAC credentials. Revocation SHALL remove the peer's sync authority.

#### Scenario: Pair two peers on a trusted network

- **WHEN** one device calls `POST /api/v1/sync/pairing:create` and a second device claims the code at the advertised endpoint before expiry
- **THEN** the devices can authenticate exchanges with their paired key and appear in the peer list
- **AND** the peer list omits key material

### Requirement: Incremental OpLog and blob exchange

Each device SHALL maintain a monotonic hybrid logical clock (HLC). Push/pull SHALL exchange upsert and delete operations incrementally via `POST /api/v1/sync/exchange` using an authenticated session or a device signature. Operations SHALL carry unique IDs, entity, base revision, changed fields and referenced SHA-256 blob hashes. Receivers SHALL apply supported asset metadata, task, topic, project and canvas node changes and verify missing media transferred through `/api/v1/sync/blobs/{sha256}`.

#### Scenario: Reconnect and retry an exchange

- **WHEN** a device reconnects after editing offline and a batch is delivered twice
- **THEN** replaying the same operation IDs does not duplicate changes and an already-held blob does not need retransmission
- **AND** a completed peer sync reports pushed, pulled, auto-merged, conflict and blob counts with the new HLC

### Requirement: Field-level reconciliation and conflict resolution

The receiver SHALL compare the common base, local and remote fields. Disjoint changes SHALL merge automatically. Divergent same-field edits SHALL preserve local, remote and base snapshots, record the disputed fields, and emit `sync.conflict`. The Conflict Resolution Center SHALL show both versions, the peer and HLCs and accept an explicit resolution.

#### Scenario: Merge changes to separate fields

- **WHEN** a laptop changes the title and a paired hub changes the priority of the same task from one base revision
- **THEN** sync applies both changes and creates no open conflict

#### Scenario: Resolve two incompatible title edits

- **WHEN** the devices change the same title to different values
- **THEN** the conflict remains in `GET /api/v1/sync/conflicts?status=open` until a creator chooses `keep_local`, `keep_remote`, `keep_both` (preserve a copy), or `manual_merge` with `merged_fields`
- **AND** a successful `POST /api/v1/sync/conflicts/{id}:resolve` persists the decision, generates a new HLC and OpLog entry, and removes the conflict from the open queue
