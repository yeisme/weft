# M15 design

## Context and decisions

**One active composer.** The left and right headers own their respective pin actions. Keyboard shortcuts still toggle the corresponding drawer. The left footer links to the account and sync center in either rail state. The floating Agent composer yields to the visible Agent drawer. A staged task belongs to shared UI state so opening the drawer reveals the same draft.

**Confirm before creating a session.** A dispatch draft holds the task, Agent, editable instruction and attachments with stable IDs. Picking an entity updates this structured context and consumes the typed search fragment. Esc discards the draft locally. Confirm sends the edited values once to the task action and the returned session ID scopes subsequent events. Applying proposals remains a separate user action.

**Stream while preserving history.** A running turn emits step, tool, text and proposal chunks. Tool and step events update the timeline, while text deltas extend the current bubble. Provider streams supply tokens where available. The offline path sanitizes asset excerpts before emitting incremental text. The session store preserves the completed or stopped turn. An in-flight follow-up carries a queue flag and waits behind the current turn. The client can reload stored messages after reconnecting.

**Keep identity optional.** Migration `009` creates `users`, `oauth_providers`, `workspaces`, `sync_devices`, `sync_oplog` and `sync_conflicts`. Initialization seeds the local owner, default workspace and disabled provider records. Client IDs, issuer settings and public identity metadata belong in SQLite. OAuth client secrets and tokens, pairing secrets and device keys belong in the `0600` credential store. OAuth uses an expiring state and S256 verifier bound to the authorization attempt.

**Give each vault a single backend owner.** The client can start its embedded backend or select a headless endpoint. A desktop that needs offline edits can continue using its own vault and sync to the headless hub. The container embeds Studio, runs as a non-root user and persists its installation in `/data`. The Compose host publishes HTTP on loopback by default and can opt in to LAN discovery.

**Exchange operations and missing objects.** A paired device exchanges signed batches of changes after its last HLC. Operation IDs support retry. Blob hashes identify original bytes independently of metadata. A receiver compares base, local and remote fields. A single-sided change applies, identical changes converge, and divergent edits to the same field create a durable conflict with both snapshots and their base. Resolving a conflict writes a new operation, advances the HLC and refreshes peers and the open count.

## Migration and recovery

Back up a stopped vault including its private credentials and media before upgrading. Schema 9 adds tables without rebuilding existing asset or task rows. Rolling back migration 009 removes M15 identity and sync history. To recover that history, restore a consistent backup. Restore an installation's identity to a single active device to keep its HLC and pairing keys coherent.

## Acceptance

Check redaction after saving provider credentials, session history after async dispatch, and both snapshots before resolving an overlapping edit. Validate live behavior after the Agent, shell and backend changes are integrated. [Headless operations](../../../docs/headless-server-and-sync.md) · [Agent workflow](../../../docs/agent-streaming-and-dispatch.md)
