# Remote ACP (`acp.remote.v1`)

## Purpose

Pair and operate remote `lares-node` / `yeisme-agent` workers over the `acp.remote.v1` protocol in self-contained pure Go (`CGO_ENABLED=0`), enforcing locked 6-engine SHA-256 attestation, hard `agy-acp` local-only compliance, deterministic R0–R4 tool risk gating, 14-rule RE2 pre-transmission secret scrubbing, owner-only `0600` credential isolation and instant `4003` revocation.

## Requirements

### Requirement: Self-contained pure-Go `acp.remote.v1` wire protocol and node store

`internal/acp/remote/` SHALL implement `acp.remote.v1` / `lares.node.v2` with zero external repository imports:

- protocol constants: `ProtocolV2 = "acp.remote.v1"`, `NodeProtocolV2 = "lares.node.v2"`, `MaxFrameV2 = 1 << 20` (1 MiB), `WSCloseRevoked = 4003`, `WSCloseSuperseded = 4009`
- envelope and frame metadata: `EnvelopeV2`, `FrameMeta`, all 17 canonical `EventType` values (`run.state_changed`, `turn.started`, `turn.completed`, `text.delta`, `turn.summary_delta`, `tool.call.proposed`, `tool.call.updated`, `tool.call.completed`, `tool.approval.requested`, `tool.approval.resolved`, `diff.snapshot`, `usage.reported`, `budget.tick`, `attention.changed`, `control.mode_changed`, `artifact.published`, `run.terminal`) and canonical error codes (`agy_reverse_proxy_prohibited`, `policy_r4_forbidden`, `self_approval_forbidden`, `node_revoked`, `payload_too_large`)
- SQLite table `remote_acp_nodes` (Migration `008`) with `transport IN ('wss','https_sse')`, `state IN ('enrolling','online','degraded','draining','offline','revoked')`, `sandbox_tier IN ('tier1_os_sandbox','tier2_hardened_container','tier3_kata_microvm','none')`, `allowed_risk_tier IN ('R0','R1','R2','R3')`, `redaction_count` and heartbeat/error telemetry

Remote bearer tokens and one-time `enr_...` enrollment tokens MUST be stored exclusively in `${WEFT_DATA}/provider_credentials.json` (`0600` owner-only) and MUST NEVER be persisted in SQLite or echoed in `GET` list/detail responses (which expose `has_token: true` only).

#### Scenario: Enroll a remote node with a one-time `enr_...` token

- **WHEN** an operator calls `POST /api/v1/acp/remote/nodes:enroll`
- **THEN** the daemon returns HTTP `201` containing a one-time `enr_...` token and a copyable `lares-node connect --hub ... --token enr_... --protocol acp.remote.v1` command
- **AND** subsequent `GET /api/v1/acp/remote/nodes` responses report `has_token: true` and never echo the raw token

### Requirement: Locked 6-engine registry, SHA-256 attestation and `agy-acp` local-only compliance

`GET /api/v1/acp/remote/engines` SHALL report `acp.remote.v1` protocol metadata and the locked 6-engine catalog (`claude-acp`, `codex-acp`, `agy-acp`, `pi-acp`, `opencode-acp`, `mcp-native`) via shell-free binary discovery with SHA-256 checksums and `$HOME` path masking to `~/` (zero raw host home paths). `agy-acp` MUST declare `local_only_non_route: true` and MUST fail closed with `agy_reverse_proxy_prohibited` on any remote routing, pooling, risk check or `acp_remote` agent binding.

#### Scenario: Enforce `agy-acp` local-only non-routable rule

- **WHEN** a client requests `GET /api/v1/acp/remote/engines` and then posts `{"engine_id":"agy-acp","remote":true,"tool_name":"shell"}` to `POST /api/v1/acp/remote:classify-risk`
- **THEN** `agy-acp` is marked `local_only_non_route: true` in the catalog
- **AND** `:classify-risk` returns `R4` with `agy_reverse_proxy_prohibited` and hard-blocks execution

### Requirement: Deterministic R0–R4 tool risk classifier

`POST /api/v1/acp/remote:classify-risk` and the remote execution gate SHALL classify every tool call into `R0`–`R4`:

- `R0`: read-only operations -> auto-allow
- `R1`: bounded local workspace writes -> profile-allowed or single approval
- `R2`: external/shared mutations, MCP writes or unclassified shell commands -> require approval and strip `allow_always`
- `R3`: production deploy, protected-branch force push, credential/node governance -> require step-up approval with `allow_always_permitted: false`
- `R4`: hard-deny non-overridable violations (`self_approval_forbidden`, audit/redaction disable, `agy_reverse_proxy_prohibited`, `go test -race`, destructive root commands and hard-denied credential paths)

#### Scenario: Hard-deny `go test -race` and self-approval at tier R4

- **WHEN** a tool invocation attempts `go test -race ./...` or sets `self_approval: true`
- **THEN** the classifier returns `R4` (`hard_blocked: true`, `allow_always` stripped) without prompting an operator

### Requirement: 14-rule RE2 pre-transmission secret scrubber and `4003` revocation

`internal/acp/remote/scrubber.go` SHALL run 14 pre-compiled linear-time RE2 rules (`pem_private_key`, `auth_header`, `cookie_header`, `api_key_header`, `aigora_key`, `enrollment_token`, `anthropic_key`, `openai_key`, `github_token`, `aws_access_key`, `gcp_api_key`, `jwt_token`, `signed_url_param`, `generic_secret_kv`) plus hard-denied path masking before any prompt, event or diff leaves the host, emitting only zero-plaintext redaction counts and updating `remote_acp_nodes.redaction_count`. `POST /api/v1/acp/remote:scrub-preview` SHALL expose dry-run verification.

`POST /api/v1/acp/remote/nodes/{id}:health` SHALL probe node liveness, and `POST /api/v1/acp/remote/nodes/{id}:revoke` SHALL mark the node `revoked`, terminate active sessions with `WSCloseRevoked = 4003`, delete its `0600` credential and broadcast `acp.remote.node` over SSE.

#### Scenario: Scrub outbound secrets and revoke a node with close code `4003`

- **WHEN** an operator tests secret text against `POST /api/v1/acp/remote:scrub-preview` or calls `POST /api/v1/acp/remote/nodes/{id}:revoke`
- **THEN** `:scrub-preview` replaces secrets with `[redacted:...]` markers and returns only rule counts
- **AND** `:revoke` transitions node state to `revoked` (`4003`), removes stored credentials and broadcasts `acp.remote.node`

### Requirement: Interactive Studio Security Lab (`RemoteAcpSecurityLab`) and `weft remote` CLI parity

`RemoteAcpPanel` SHALL embed an interactive `RemoteAcpSecurityLab` (zero native `<select>`, keeping `RemoteAcpPanel.tsx <= 400` lines) allowing operators to:

- test R0–R4 classification live across all 6 engines (`claude-acp`, `codex-acp`, `agy-acp`, `pi-acp`, `opencode-acp`, `mcp-native`) in Local or Remote mode, including a 1-click **Test AGY Remote Block** preset displaying `R4` and `agy_reverse_proxy_prohibited`
- test the 14-rule RE2 outbound secret scrubber live with custom text or a 1-click synthetic sample (`sk-ant-...`, `ghp_...`, `enr_...`), displaying redacted output and zero-plaintext rule-hit badges

The CLI SHALL expose `weft remote <engines|nodes|enroll|revoke|risk|scrub> [--name N] [--engine E] [--tool T] [--remote] [--text S] [--no-daemon] [--json]`, and `weft doctor --json` SHALL report `remote_acp_engines` (`6`), `agy_local_only_locked: true` and `remote_acp_nodes`.

#### Scenario: Audit AGY local-only lock via CLI and interactive Security Lab

- **WHEN** an operator runs `weft remote engines --no-daemon --json` and `weft doctor --json`, or triggers the AGY preset in `RemoteAcpSecurityLab`
- **THEN** `weft remote engines` marks `agy-acp` `local_only_non_route: true` with zero host home-path leaks, `weft doctor --json` asserts `agy_local_only_locked: true`, and `RemoteAcpSecurityLab` renders `R4` + `agy_reverse_proxy_prohibited`

See also: [Remote ACP operator and security guide](../../../docs/remote-acp.md) · [M14 design](../../changes/m14-studio-flow-cli-automation-closure/design.md) · [M13 design](../../changes/m13-spatial-canvas-remote-acp-research/design.md)
