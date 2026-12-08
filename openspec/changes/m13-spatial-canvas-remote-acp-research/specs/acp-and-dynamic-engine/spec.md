## MODIFIED Requirements

### Requirement: Unified agent registry and opt-in CLI discovery

Weft SHALL persist registered agents in `acp_agents` supporting four kinds: `byok`, `acp_stdio`, `headless_cli` and `acp_remote` (carrying `remote_node_id` and `engine_id` added via row-preserving Migration `008`). Migration `006` SHALL idempotently seed the built-in `weft-byok` agent. `GET /api/v1/acp/agents` SHALL return registered agents alongside opt-in discovery results for local executables detected via `PATH` lookup; discovered external binaries MUST NOT execute automatically until explicitly registered and enabled by the creator.

#### Scenario: Register a remote ACP agent bound to a non-AGY engine

- **WHEN** a creator creates an `acp_agents` entry with `kind = "acp_remote"`, a paired `remote_node_id` and `engine_id = "claude-acp"`
- **THEN** `acp.Manager` scrubs prompts via the 14-rule RE2 scrubber, validates the R0–R4 risk gate and dispatches turns over `acp.remote.v1`
- **AND** attempting to bind `engine_id = "agy-acp"` on an `acp_remote` agent fails closed with `agy_reverse_proxy_prohibited`

## ADDED Requirements

### Requirement: Remote ACP panel inside AI Hub Agent Manager

`AgentManagerPanel` SHALL embed `RemoteAcpPanel` and `RemoteNodeEnrollModal`, surfacing the 6-engine local SHA-256 attestation table (with an explicit local-only non-routable compliance badge on `agy-acp`), paired remote nodes (`state`, `transport`, `allowed_risk_tier`, `redaction_count`, Health Test, Revoke `4003`, Delete) and one-time `enr_...` enrollment or direct `0600` bearer token registration.

#### Scenario: Enroll and revoke a remote node from AI Hub

- **WHEN** a creator clicks **Pair Remote Node** in `RemoteAcpPanel` and later clicks **Revoke**
- **THEN** enrollment displays the one-time `enr_...` `lares-node connect` command once, and revocation updates node state to `revoked` (`4003`) via SSE `acp.remote.node`
