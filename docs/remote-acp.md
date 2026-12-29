# Remote ACP (`acp.remote.v1`) operator and security guide

Weft `v1.3.0` (M13) adds self-contained pure-Go (`CGO_ENABLED=0`) remote ACP node orchestration under `internal/acp/remote/`, wire-aligned with `yeisme-agent` and `lares-node` (`acp.remote.v1` / `lares.node.v2`) without importing any external repository. Remote nodes plug directly into Weft's unified agent runtime (`acp_agents` with `kind = "acp_remote"`) behind four mandatory security layers: binary SHA-256 attestation, hard `agy-acp` local-only compliance, deterministic R0–R4 risk gating and 14-rule RE2 pre-transmission secret scrubbing.

In **Settings → Agents**, the engine list shows availability and any restriction to this computer. Expand **Technical diagnostics** to see the connection protocol and copy the SHA-256 available engine fingerprints. With the disclosure focused, press Enter or Space to toggle it.

## 1. Wire protocol (`acp.remote.v1` / `lares.node.v2`)

Every remote frame exchanged over `wss` or `https_sse` follows `EnvelopeV2` with tracing and connection-fencing metadata (`FrameMeta`):

| Constant | Value | Meaning |
| --- | --- | --- |
| `ProtocolV2` | `"acp.remote.v1"` | Canonical remote ACP wire envelope version |
| `NodeProtocolV2` | `"lares.node.v2"` | Compatible `lares-node` daemon protocol |
| `MaxFrameV2` | `1048576` (`1 << 20`, `1 MiB`) | Hard frame payload ceiling; oversized frames fail with `payload_too_large` |
| `WSCloseRevoked` | `4003` | Immediate WebSocket application close code when a node is revoked |
| `WSCloseSuperseded` | `4009` | Close code when a newer connection epoch supersedes an older tunnel |

### 17 canonical `EventType` values

`session.event` notifications carry one of 17 locked event names:

- **Lifecycle & turns:** `run.state_changed`, `turn.started`, `turn.completed`, `run.terminal`
- **Streaming output:** `text.delta`, `turn.summary_delta`, `diff.snapshot`, `artifact.published`
- **Tool execution & approvals:** `tool.call.proposed`, `tool.call.updated`, `tool.call.completed`, `tool.approval.requested`, `tool.approval.resolved`
- **Telemetry & control:** `usage.reported`, `budget.tick`, `attention.changed`, `control.mode_changed`

### Canonical error codes

| Code | When emitted |
| --- | --- |
| `agy_reverse_proxy_prohibited` | Any attempt to bind `agy-acp` to `acp_remote`, reverse-proxy or pool AGY remotely |
| `policy_r4_forbidden` | Destructive root commands or access to hard-denied credential/system paths |
| `self_approval_forbidden` | An agent attempts to approve its own tool execution request |
| `node_revoked` | A turn or health check targets a revoked (`4003`) remote node |
| `payload_too_large` | Frame exceeds `MaxFrameV2` (`1 MiB`) |
| `engine_not_attested` | Engine ID is outside the locked 6-engine registry |
| `enrollment_token_invalid` | Invalid, expired or consumed `enr_...` enrollment secret |
| `control_epoch_conflict` / `superseded` / `revoked` | Fencing and tunnel lifecycle errors |

---

## 2. Locked 6-engine registry & `agy-acp` local-only compliance

`GET /api/v1/acp/remote/engines` probes the local machine using shell-free `exec.LookPath` + symlink resolution + SHA-256 binary digesting across exactly six canonical engines. Any resolved path under the user's home directory is sanitized to `~/` before serialization so raw host home paths never appear in API payloads or logs.

| `engine_id` | Family | Candidate binaries | Default args | Remote routable? |
| --- | --- | --- | --- | --- |
| `claude-acp` | `claude` | `claude-agent-acp`, `claude-code-acp` | `[]` | Yes |
| `codex-acp` | `codex` | `codex-acp` | `[]` | Yes |
| `agy-acp` | `agy` | `agy` | `["acp"]` | **NO (`local_only_non_route: true`)** |
| `pi-acp` | `pi` | `omp`, `pi` | `["acp"]` | Yes |
| `opencode-acp` | `opencode` | `opencode` | `["acp"]` | Yes |
| `mcp-native` | `mcp` | *(in-process, no subprocess)* | `[]` | Yes |

### Strict `agy-acp` compliance rule

Antigravity (`agy-acp`) profiles are strictly **local-only and non-routable**:

1. `GET /api/v1/acp/remote/engines` marks `agy-acp` with `local_only_non_route: true` and compliance notes (`default_1x_without_agent_flag`, `agy_reverse_proxy_prohibited`).
2. `POST /api/v1/acp/remote:classify-risk` with `{"engine_id":"agy-acp","remote":true,"tool_name":"shell"}` fails closed at tier **`R4`** (`hard_blocked: true`, `reason_code: "agy_reverse_proxy_prohibited"`).
3. `acp.Manager` rejects creating or executing any `kind = "acp_remote"` agent referencing `engine_id = "agy-acp"`.
4. Under **Settings → Agents → Engines** in Studio, `agy-acp` is marked **This computer only / 只能在本机用** and is excluded from the remote agent engine picker. Run `agy` strictly as a local `acp_stdio` or `headless_cli` agent on the same host (default `1x` mode without `--agent`; note custom `--agent` triggers a `4x` quota multiplier warning).

---

## 3. Deterministic R0–R4 tool risk classifier & approval ladder

Every remote tool invocation passes through `internal/acp/remote/risk.go` before execution. Unclassified mutating or shell commands fail safe to `R2`.

| Tier | Scope & examples | Approval policy | `allow_always` permitted? |
| --- | --- | --- | --- |
| **R0** | Pure read-only tools (`fs/read_text_file`, `fs.read`, `git.status`, `git.diff`, `git.log`, `session.transcript.replay`, `mcp.read.*`) | Auto-allow (`live_sync`) | N/A (auto-allowed) |
| **R1** | Bounded local workspace writes (`fs/write_text_file`, `fs.write`, `edit_file`, `write_file`, `git.branch`, `test.unit`) | Auto-allow if node/profile permits R1; otherwise single approval | Yes (for R1 only) |
| **R2** | External/shared mutations (`git.push`, `git.create_pr`, `git.revert_file`, `mcp.write.*`, `npm install`, `curl`/`wget`, unclassified shell tools) | Explicit approval required | **No** (stripped) |
| **R3** | High-risk governance & production changes (`node.revoke`, `allowlist.expand`, `deploy.production`, `credential.mutate`, force push to `main`/`master`/`develop`, `kubectl apply`, `terraform apply`, `docker push`) | Step-up approval required | **No** (`allow_always_permitted: false`) |
| **R4** | Non-overridable hard blocks: `self_approval` (`self_approval_forbidden`), disabling audit/redaction, remote `agy-acp` proxy (`agy_reverse_proxy_prohibited`), `go test -race`, destructive root commands (`rm -rf /`, `mkfs`, `dd if=`), hard-denied credential paths (`~/.ssh`, `.env`, `master.key`, `provider_credentials.json`, `/var/run/docker.sock`) | **Hard-blocked** (never prompted) | **No** (all options cleared) |

Each remote node additionally declares an `allowed_risk_tier` cap (`R0`, `R1`, `R2` or `R3`, defaulting to `R1`) and a `sandbox_tier` (`tier1_os_sandbox`, `tier2_hardened_container`, `tier3_kata_microvm`, or `none`). Fallback rejection never guesses the last menu item—it selects explicit `reject_once` / `reject_always` or cancels the turn.

Test any classification rule without executing tools:

```sh
curl -sS -X POST \
  -H "X-Weft-Token: $(cat "$WEFT_DATA/run/token")" \
  -H "Content-Type: application/json" \
  -d '{"engine_id":"agy-acp","remote":true,"tool_name":"shell"}' \
  http://127.0.0.1:17788/api/v1/acp/remote:classify-risk
```

---

## 4. 14-rule RE2 pre-transmission secret scrubber

Before any prompt, diff or event payload leaves Weft toward a remote node, `internal/acp/remote/scrubber.go` applies **14 pre-compiled linear-time RE2 rules** plus hard-denied file-path blocking:

| # | Rule key | Redacted pattern |
| --- | --- | --- |
| 1 | `pem_private_key` | `-----BEGIN ... PRIVATE KEY----- ... -----END ... PRIVATE KEY-----` |
| 2 | `auth_header` | `Authorization:` / `Proxy-Authorization:` `Bearer`/`Basic`/`Token` headers |
| 3 | `cookie_header` | `Cookie:` and `Set-Cookie:` header values |
| 4 | `api_key_header` | `X-API-Key:` and `X-Goog-API-Key:` headers |
| 5 | `aigora_key` | `aig_live_*`, `aig_test_*`, `lgw_*` tokens |
| 6 | `enrollment_token` | One-time `enr_<id>.<secret>` node enrollment tokens |
| 7 | `anthropic_key` | `sk-ant-...` API keys |
| 8 | `openai_key` | `sk-...` and `sk-proj-...` API keys |
| 9 | `github_token` | `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_` tokens |
| 10 | `aws_access_key` | `AKIA[0-9A-Z]{16}` access key IDs |
| 11 | `gcp_api_key` | `AIza...` Google Cloud API keys |
| 12 | `jwt_token` | Three-segment `eyJ...` JSON Web Tokens |
| 13 | `signed_url_param` | Query params `X-Amz-Signature`, `X-Amz-Credential`, `X-Goog-Signature`, `access_token`, `api_key`, `sig`, `signature` |
| 14 | `generic_secret_kv` | Key-value assignments for `api_key`, `client_secret`, `access_token`, `refresh_token`, `secret_key`, `password`, `passwd` |

### Zero-plaintext audit guarantees

- Matched values are replaced inline with `[redacted:<rule_kind>]` (or `[redacted:sensitive_path]` / `[redacted:sensitive_file_content]` for hard-denied paths).
- Only a zero-plaintext `RedactionSummary` (total redaction count + per-rule hit counts) is logged or returned; matched secret strings are never stored in SQLite, SSE events or logs.
- Cumulative hits increment `remote_acp_nodes.redaction_count`, visible on every node card in Studio.
- Verify scrubbing rules locally at any time via `POST /api/v1/acp/remote:scrub-preview`.

---

## 5. Credential isolation (`0600` store)

- Every remote node bearer token and one-time `enr_...` enrollment secret is written exclusively to `${WEFT_DATA}/provider_credentials.json` (`0600` owner-only via `internal/agent/credentials.go`), outside SQLite.
- `remote_acp_nodes` in SQLite holds metadata only (`node_id`, `name`, `endpoint_url`, `transport`, `state`, `engines_json`, `sandbox_tier`, `allowed_risk_tier`, `tls_ca_path`, `redaction_count`, `last_heartbeat_at`, `last_error`).
- `GET /api/v1/acp/remote/nodes` never echoes secret tokens—it returns `has_token: true|false`.
- A one-time `enr_...` secret is displayed **exactly once** in the `201 Created` response of `POST /api/v1/acp/remote/nodes:enroll`.
- `.weftpack` exports never include `provider_credentials.json` or `remote_acp_nodes`.

---

## 6. Operator workflow: pairing, running and revoking nodes

### Option A: One-time `enr_...` enrollment (`lares-node connect`)

1. Open **Settings → Agents** (`/settings/agents`) in Studio and press `+` beside **Remote nodes** (or call `POST /api/v1/acp/remote/nodes:enroll`).
2. Copy the returned one-time command:

```sh
lares-node connect \
  --hub https://hub.example.internal \
  --token enr_<one-time-token> \
  --protocol acp.remote.v1
```

3. Run the command on the target worker host. The worker registers its allowed engines, sandbox tier and initial heartbeat, transitioning the node from `enrolling` to `online`.

### Option B: Direct endpoint + bearer token

In `RemoteNodeEnrollModal` (or `POST /api/v1/acp/remote/nodes`), supply a node name, `endpoint_url`, `transport` (`https_sse` or `wss`), `allowed_risk_tier` (`R0`–`R3`), optional `tls_ca_path` and bearer token. Weft saves the token in `0600` `provider_credentials.json` and emits `acp.remote.node`.

### Bind a remote agent & verify health

1. Press **Check** on the line of the node (`POST /api/v1/acp/remote/nodes/{id}:health`) to verify reachability and latency.
2. Press **Add Agent** on that line, or create an agent with `kind: "acp_remote"` yourself, choose the paired `remote_node_id`, and pick any non-AGY `engine_id` (for example `claude-acp`, `codex-acp`, `pi-acp`, `opencode-acp` or `mcp-native`).
3. Select the remote agent in the Agent box, when you dispatch a task, or in a research watch. Prompts are scrubbed through the 14 RE2 rules and checked against the R0–R4 classifier before transmission; if the remote node is offline or revoked, Weft returns a clear non-crashing error.

### Immediate revocation (`WSCloseRevoked = 4003`)

Choose **Revoke** in the `⋯` menu of a node (or call `POST /api/v1/acp/remote/nodes/{id}:revoke`):

- Transitions `remote_acp_nodes.state` to `revoked`.
- Terminates active reverse tunnels with close code **`4003`** (`WSCloseRevoked`).
- Deletes the node's stored token from `0600` `provider_credentials.json`.
- Broadcasts `acp.remote.node` over SSE so Studio immediately reflects the revoked state; any subsequent turn fails with `node_revoked`.

### Interactive Studio Security Lab (`RemoteAcpSecurityLab`, `v1.4.0`)

**Settings → Agents → Safety check** (`RemoteAcpSecurityLab`) tries the rules without side effects:

- **Live R0–R4 Risk Classifier:** Pick any of the 6 engines (`claude-acp`, `codex-acp`, `agy-acp`, `pi-acp`, `opencode-acp`, `mcp-native`) via custom segmented controls, toggle **Remote** vs **Local**, enter a tool name or click the 1-click **Test AGY Remote Block** preset, and inspect the live `R0`–`R4` tier pill, decision and `agy_reverse_proxy_prohibited` hard-block badge (`POST /api/v1/acp/remote:classify-risk`).
- **Live 14-Rule RE2 Outbound Scrubber:** Paste arbitrary text or load a 1-click synthetic sample (`sk-ant-...`, `ghp_...`, `enr_...`) to call `POST /api/v1/acp/remote:scrub-preview` and inspect the redacted output alongside zero-plaintext rule-hit pills.

Insights also counts the nodes and the secrets that were blanked (`studio_pulse.remote_acp_nodes`, `remote_acp_online`, `remote_acp_redactions`).

---

## 7. CLI parity (`weft remote`) and `weft doctor --json` (`v1.4.0`)

Every Remote ACP inspection, enrollment, revocation and dry-run operation is available directly from the CLI (talking to the running leader daemon or local vault with `--no-daemon`):

```sh
# Inspect locked 6-engine SHA-256 attestations (agy-acp local_only_non_route: true, ~/ masked)
weft remote engines --no-daemon --json

# List paired nodes (has_token only, zero plaintext secrets)
weft remote nodes --json

# Mint a one-time enr_... enrollment token and lares-node connect command
weft remote enroll --name studio-worker --json

# Dry-run R0–R4 risk gating and 14-rule RE2 secret scrubbing
weft remote risk --engine agy-acp --remote --tool shell --json
weft remote scrub --text "token=ghp_exampleSecretToken1234567890" --json

# Immediately revoke a node (WSCloseRevoked = 4003) and purge its 0600 credential
weft remote revoke <node-id> --json

# Verify remote engine lock in system health check (asserts agy_local_only_locked: true)
weft doctor --json
```

---

## 8. HTTP & SSE API reference

| Surface | Behavior |
| --- | --- |
| `GET /api/v1/acp/remote/engines` | Return `acp.remote.v1` metadata and 6-engine local SHA-256 attestations (`agy-acp` marked `local_only_non_route: true`; `$HOME` masked to `~/`). |
| `GET /api/v1/acp/remote/nodes` | List paired remote nodes with redacted credential indicator (`has_token`, zero plaintext secrets). |
| `POST /api/v1/acp/remote/nodes` | Register a direct remote node (`https_sse` / `wss`) and store bearer token in `0600` credential store. |
| `POST /api/v1/acp/remote/nodes:enroll` | Mint a one-time `enr_...` enrollment token (`201 Created`) and copyable `lares-node connect ... --protocol acp.remote.v1` CLI command. |
| `POST /api/v1/acp/remote/nodes/{id}:health` | Probe node health, updating `state`, `last_heartbeat_at` and `last_error`. |
| `POST /api/v1/acp/remote/nodes/{id}:revoke` | Revoke node immediately (`WSCloseRevoked = 4003`), purge `0600` token and emit `acp.remote.node`. |
| `DELETE /api/v1/acp/remote/nodes/{id}` | Remove a remote node record and its stored credential. |
| `POST /api/v1/acp/remote:classify-risk` | Dry-run deterministic R0–R4 classification (rejecting remote `agy-acp` as `R4` `agy_reverse_proxy_prohibited`). |
| `POST /api/v1/acp/remote:scrub-preview` | Dry-run the 14-rule RE2 secret scrubber and return scrubbed text + zero-plaintext hit summary. |
| SSE `acp.remote.node` | Sequenced EventHub notification on `GET /api/v1/events` whenever a remote node enrolls, checks health, revokes or deletes. |

See also: [ACP agents and dynamic engine](acp-and-engine.md) · [Architecture](architecture.md) · [Remote ACP spec](../openspec/specs/remote-acp/spec.md)
