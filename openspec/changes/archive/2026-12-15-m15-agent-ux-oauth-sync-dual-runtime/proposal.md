# M15 · Agent UX, identity and multi-device sync

## Why

Dispatching a task used to start an Agent before the creator could check its instructions or attachments. Two computers could each hold the newest edit to a different field of the same task. A creator needs to see what the Agent will run and what a sync will preserve.

## What Changes

- Consolidate sidebar controls and make identity, runtime and unresolved conflicts accessible from the left rail.
- Represent attachments as entity pills, stage dispatch for confirmation and stream an interruptible Agent turn with a follow-up queue.
- Add local profiles and workspaces with optional OAuth2/PKCE sign-in. Provide a headless service alongside the bundled backend.
- Pair devices, exchange incremental metadata and blobs, and preserve overlapping changes for explicit resolution.

## Capabilities

### New Capabilities

- `identity-and-workspaces` — default owner and workspace, identity switching, four OAuth provider configurations, PKCE and credential isolation.
- `runtime-and-sync` — embedded and headless operation, pairing, HLC exchange, blob transfer and conflict resolution.

### Modified Capabilities

- `studio-craft-and-themes` — one pin per sidebar, the account capsule and shared visual Agent composer.
- `tasks-and-topics` — inspect and edit a staged task dispatch before starting its session.
- `spatial-canvas` — canvas task cards use the same confirmation flow as checklist and detail views.
- `acp-and-dynamic-engine` — incremental steps and sanitized output, Stop and sequential follow-ups.
- `vault-and-bitset-index` — Migration 009, sync events and schema 9 diagnostics.

## Impact

Existing vaults gain six additive tables. Existing synchronous clients keep their task dispatch entry point. Headless packaging adds a persistent data volume, an HTTP health probe and optional LAN discovery. The integrated release runs the existing pure-Go and 10-tool MCP gates plus live checks 4s–4u. [Design](design.md) · [Acceptance tasks](tasks.md)
