## ADDED Requirements

### Requirement: Interactive Remote ACP Security Lab in Studio (`RemoteAcpSecurityLab`)

`RemoteAcpPanel` SHALL embed an interactive `RemoteAcpSecurityLab` (collapsible section or toggle keeping `RemoteAcpPanel.tsx <= 400` lines and using zero native `<select>`) wired directly to `POST /api/v1/acp/remote:classify-risk` and `POST /api/v1/acp/remote:scrub-preview`:

- **Live R0–R4 Risk Classifier Playground:** Lets operators pick any of the 6 engines (`claude-acp`, `codex-acp`, `agy-acp`, `pi-acp`, `opencode-acp`, `mcp-native`), toggle Remote vs Local, enter a tool name or click the 1-click **Test AGY Remote Block** preset, and inspect the resulting R0–R4 tier badge, decision and `agy_reverse_proxy_prohibited` hard-block indicator.
- **Live 14-Rule RE2 Outbound Scrubber Playground:** Lets operators paste arbitrary text or load a 1-click synthetic sample (`sk-ant-...`, `ghp_...`, `enr_...`) and inspect the live redacted output alongside zero-plaintext rule-hit pills.

#### Scenario: Run the 1-click AGY remote block preset and RE2 scrub sample in Studio

- **WHEN** an operator opens `RemoteAcpSecurityLab`, clicks **Test AGY Remote Block** and clicks the sample RE2 secret preset
- **THEN** the classifier displays `R4` with `agy_reverse_proxy_prohibited`, and the scrubber displays `[redacted:...]` output with rule-hit pills and zero plaintext secret echoes

### Requirement: Full Remote ACP CLI parity (`weft remote`) and `weft doctor --json` AGY lock check

The CLI SHALL provide `weft remote <engines|nodes|enroll|revoke|risk|scrub>` supporting `--name`, `--engine`, `--tool`, `--remote`, `--text`, `--no-daemon` and `--json` (leader daemon with direct local fallback):

- `weft remote engines [--no-daemon] [--json]` returns the locked 6-engine catalog with `agy-acp` marked `local_only_non_route: true` and zero raw host home paths.
- `weft remote nodes`, `enroll`, `revoke`, `risk` and `scrub` mirror the corresponding `acp.remote.v1` HTTP endpoints while keeping tokens confined to `0600` `provider_credentials.json`.
- `weft doctor --json` SHALL report `remote_acp_engines` (`6`), `agy_local_only_locked: true` and `remote_acp_nodes`.

#### Scenario: Verify AGY local-only lock from CLI without a running daemon

- **WHEN** an operator runs `weft remote engines --no-daemon --json` and `weft doctor --json`
- **THEN** `weft remote engines` lists `agy-acp` with `local_only_non_route: true` and zero host home paths, and `weft doctor --json` reports `agy_local_only_locked: true`
