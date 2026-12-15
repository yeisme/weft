## MODIFIED Requirements

### Requirement: Content-addressed persistence

The vault SHALL address original bytes by SHA-256 and keep authoritative asset metadata, relationships, agent configuration, automation state, localized translations, tasks, topics/modules, deployment history, spatial canvas layout, autonomous research watches/digests and remote ACP node metadata in SQLite WAL (Migrations `001` through `008_m13_canvas_research_remote_acp`). It SHALL rebuild its RAM index from durable records at startup. Every schema migration MUST provide matching `.up.sql` and `.down.sql` scripts, and Migration `008`'s `acp_agents` rebuild MUST preserve all existing agent rows.

#### Scenario: Apply and roll back Migration 008 without losing existing agents

- **WHEN** a vault migrates up through `008_m13_canvas_research_remote_acp` and rolls back with its matching down script
- **THEN** `canvas_nodes`, `canvas_edges`, `research_watches`, `research_digests` and `remote_acp_nodes` are created cleanly, existing `acp_agents` rows survive intact, and down-migration restores the prior schema cleanly

### Requirement: Sequenced EventHub SSE stream

`GET /api/v1/events` SHALL broadcast sequenced domain events with `Last-Event-ID` resume support, including `vault.asset`, `vault.collection`, `creator.project`, `creator.tags`, `creator.change`, `creator.task`, `creator.topic`, `deploy.progress`, `canvas.updated`, `research.digest`, `acp.remote.node`, `daemon.state`, `resync`, `agent.chunk`, `agent.status`, `engine.run` and `translation.updated`.

#### Scenario: Stream live canvas, research digest and remote node updates

- **WHEN** a spatial canvas layout persists, a research watch finishes a run or a remote ACP node changes state
- **THEN** subscribed SSE clients receive sequenced `canvas.updated`, `research.digest` or `acp.remote.node` events without polling
