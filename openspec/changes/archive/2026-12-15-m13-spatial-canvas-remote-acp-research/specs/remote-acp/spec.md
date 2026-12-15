## ADDED Requirements

### Requirement: Self-contained pure-Go `acp.remote.v1` protocol and node registry

Weft SHALL implement `internal/acp/remote/` in pure Go (`CGO_ENABLED=0`) with zero external repository imports, wire-compatible with `yeisme-agent` / `lares-node`:

- constants: `ProtocolV2 = "acp.remote.v1"`, `NodeProtocolV2 = "lares.node.v2"`, `MaxFrameV2 = 1 << 20` (1 MiB), `WSCloseRevoked = 4003`, `WSCloseSuperseded = 4009`
- envelope & tracing types: `EnvelopeV2`, `FrameMeta`, all 17 canonical `EventType` values (`run.state_changed`, `turn.started`, `turn.completed`, `text.delta`, `turn.summary_delta`, `tool.call.proposed`, `tool.call.updated`, `tool.call.completed`, `tool.approval.requested`, `tool.approval.resolved`, `diff.snapshot`, `usage.reported`, `budget.tick`, `attention.changed`, `control.mode_changed`, `artifact.published`, `run.terminal`) and canonical error codes (`agy_reverse_proxy_prohibited`, `policy_r4_forbidden`, `self_approval_forbidden`, `node_revoked`, `payload_too_large`)
- SQLite table `remote_acp_nodes` (Migration `008`) storing node identity, `transport IN ('wss','https_sse')`, `state IN ('enrolling','online','degraded','draining','offline','revoked')`, `sandbox_tier IN ('tier1_os_sandbox','tier2_hardened_container','tier3_kata_microvm','none')`, `allowed_risk_tier IN ('R0','R1','R2','R3')`, `redaction_count` and heartbeat/error telemetry

#### Scenario: Enroll a remote `lares-node` worker and verify token non-echo

- **WHEN** an operator calls `POST /api/v1/acp/remote/nodes:enroll`
- **THEN** the daemon returns HTTP `201` with a one-time `enr_...` enrollment token stored in owner-only `0600` `provider_credentials.json` and a copyable `lares-node connect --hub ... --token enr_... --protocol acp.remote.v1` command
- **AND** subsequent `GET /api/v1/acp/remote/nodes` responses report `has_token: true` and never expose the raw `enr_...` or bearer token

### Requirement: Locked 6-engine registry with SHA-256 attestation and AGY local-only guard

`GET /api/v1/acp/remote/engines` SHALL expose the locked 6-engine registry (`claude-acp`, `codex-acp`, `agy-acp`, `pi-acp`, `opencode-acp`, `mcp-native`) discovered via shell-free binary lookup with SHA-256 binary checksums and `$HOME` paths masked to `~/` (zero raw host home paths). `agy-acp` MUST be marked `local_only_non_route: true` and MUST fail closed with `agy_reverse_proxy_prohibited` on any remote agent creation, routing or risk classification attempt.

#### Scenario: Reject remote `agy-acp` routing at tier R4

- **WHEN** a client calls `POST /api/v1/acp/remote:classify-risk` with `{"engine_id":"agy-acp","remote":true,"tool_name":"shell"}` or attempts to bind `agy-acp` to an `acp_remote` agent
- **THEN** the classifier returns `R4` with `agy_reverse_proxy_prohibited` and hard-blocks execution

### Requirement: Deterministic R0–R4 tool risk classifier

`POST /api/v1/acp/remote:classify-risk` and the remote execution gate SHALL classify every tool call deterministically into `R0`–`R4`:

- `R0`: read-only tools -> auto-allow
- `R1`: bounded workspace writes -> profile-allowed or single approval
- `R2`: external/shared mutations, MCP writes or unclassified shell commands -> require approval and strip `allow_always`
- `R3`: production deploy, force push protected branches, credential/node governance -> require step-up approval with `allow_always_permitted: false`
- `R4`: hard-deny non-overridable violations (self-approval `self_approval_forbidden`, audit/redaction disable, remote `agy-acp` proxy `agy_reverse_proxy_prohibited`, `go test -race`, destructive root commands and hard-denied credential paths)

#### Scenario: Strip `allow_always` on R3 high-risk governance actions

- **WHEN** an operator classifies a `deploy.production` or `credential.mutate` tool call
- **THEN** the decision returns `R3`, requires step-up approval and forbids `allow_always`

### Requirement: 14-rule RE2 pre-transmission secret scrubber and `4003` revocation

`internal/acp/remote/scrubber.go` SHALL apply 14 pre-compiled linear-time RE2 rules (`pem_private_key`, `auth_header`, `cookie_header`, `api_key_header`, `aigora_key`, `enrollment_token`, `anthropic_key`, `openai_key`, `github_token`, `aws_access_key`, `gcp_api_key`, `jwt_token`, `signed_url_param`, `generic_secret_kv`) plus hard-denied path masking before any prompt, event or diff crosses a remote transport, returning only zero-plaintext redaction counts and updating `remote_acp_nodes.redaction_count`. `POST /api/v1/acp/remote:scrub-preview` SHALL expose dry-run inspection.

`POST /api/v1/acp/remote/nodes/{id}:revoke` SHALL mark the node `revoked`, close active tunnels with `WSCloseRevoked = 4003`, remove its `0600` credential and broadcast `acp.remote.node` over SSE.

#### Scenario: Scrub credentials prior to remote transmission and revoke compromised node

- **WHEN** a prompt containing an API key or `enr_...` token is evaluated via `:scrub-preview` or dispatched to an `acp_remote` agent
- **THEN** the secret is replaced with a `[redacted:...]` marker before leaving the host and only rule counts are recorded
- **AND** calling `:revoke` transitions the node to `revoked` (`4003`) so subsequent turns fail gracefully with `node_revoked`
