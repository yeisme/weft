## MODIFIED Requirements

### Requirement: Content-addressed persistence

The vault SHALL address original bytes by SHA-256 and keep authoritative asset metadata, relationships, agent configuration, automation state, localized translations, tasks, topics/modules, deployment history, spatial canvas layout, autonomous research watches/digests and remote ACP node state in SQLite WAL. Migration `009` SHALL add `users`, `oauth_providers`, `workspaces`, `sync_devices`, `sync_oplog` and `sync_conflicts` to existing vaults. It SHALL rebuild its RAM index from durable records at startup. Every schema migration MUST provide matching `.up.sql` and `.down.sql` scripts, and Migration `008`'s `acp_agents` rebuild MUST preserve every existing agent row.

#### Scenario: Capture the same original twice

- **WHEN** a creator ingests bytes that already belong to an active asset
- **THEN** ingest returns the existing asset and identifies the duplicate
- **AND** both reads resolve the same SHA-256 object after restart

#### Scenario: Apply and roll back Migrations 006 through 008

- **WHEN** a vault migrates up through `006_m10_acp_engine_i18n`, `007_m12_tasks_topics_deploy` and `008_m13_canvas_research_remote_acp` and rolls back with their matching down scripts
- **THEN** `acp_agents`, `agent_sessions`, `agent_messages`, `automation_rules`, `automation_runs`, `content_translations`, `glossary_terms`, `topics`, `topic_modules`, `creator_tasks`, `deployments`, `canvas_nodes`, `canvas_edges`, `research_watches`, `research_digests` and `remote_acp_nodes` are created cleanly on upgrade (preserving existing `acp_agents` rows across `008`) and removed cleanly on rollback without corrupting existing vault assets

#### Scenario: Upgrade a populated vault to schema 9

- **WHEN** migration 009 runs on a schema 8 vault
- **THEN** the six identity and sync tables exist and existing assets and tasks retain their IDs and contents
- **AND** the matching down migration removes the six tables while preserving pre-M15 data

### Requirement: Snapshot reads, `studio_pulse` telemetry, upgraded `weft doctor` and latency objectives

Facets and Insights SHALL reuse serialized snapshots at an unchanged generation in O(1). Changes to indexed data SHALL invalidate affected snapshots, and Insights SHALL observe telemetry changes. `GET /api/v1/insights` SHALL include additive `studio_pulse` operational telemetry (`tasks_total`, `tasks_done`, `tasks_in_progress`, `canvas_boards`, `canvas_nodes`, `canvas_edges`, `research_watches_active`, `research_digests_total`, `research_unread`, `remote_acp_nodes`, `remote_acp_online`, `remote_acp_redactions`, `automation_runs_7d`) computed via fast nil-safe queries over Migration `008` tables (zero new schema migration required). `weft doctor --json` SHALL report `schema_version` (9), `runtime_mode`, `sync_peers`, `open_conflicts`, `canvas_boards`, `canvas_nodes`, `research_watches`, `remote_acp_engines` (`6`), `agy_local_only_locked: true` and `remote_acp_nodes` without host home-path leaks. The warm median objective for facets, insights and the wide/color query SHALL be under 1 ms on the reference 10k workload. Cold hydration and process startup are measured separately.

#### Scenario: Repeat a warm read

- **WHEN** a client repeats `GET /api/v1/vault/facets` or `GET /api/v1/insights` without an intervening change
- **THEN** the response reuses the computed snapshot
- **AND** the 10k benchmark measures handler time and checks the returned counts

### Requirement: Sequenced EventHub SSE stream

`GET /api/v1/events` SHALL broadcast sequenced domain events with `Last-Event-ID` resume support, including `vault.asset`, `vault.collection`, `creator.project`, `creator.tags`, `creator.change`, `creator.task`, `creator.topic`, `deploy.progress`, `canvas.updated`, `research.digest`, `acp.remote.node`, `daemon.state`, `resync`, `agent.chunk`, `agent.status`, `sync.status`, `sync.conflict`, `engine.run` and `translation.updated`.

#### Scenario: Stream live agent, planning, canvas, research, remote ACP, deploy and translation updates

- **WHEN** an active agent session emits chunks, a task/topic/canvas mutates, a research watch persists a digest, a remote ACP node changes state, a deployment advances or a translation is persisted via `POST /api/v1/translate:run`
- **THEN** subscribed SSE clients receive sequenced `agent.chunk`, `agent.status`, `creator.task`, `creator.topic`, `canvas.updated`, `research.digest`, `acp.remote.node`, `deploy.progress` or `translation.updated` events without polling
