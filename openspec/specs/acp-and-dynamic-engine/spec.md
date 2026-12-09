# ACP agents and dynamic automation engine

## Purpose

Orchestrate built-in BYOK models alongside local ACP JSON-RPC stdio and Headless CLI agents under explicit sandboxing, and automate vault hygiene via event-driven SOOTY rules that hot-reload from disk.

## Requirements

### Requirement: Unified agent registry and opt-in CLI discovery

Weft SHALL persist registered agents in `acp_agents` supporting four kinds: `byok`, `acp_stdio`, `headless_cli` and `acp_remote` (carrying `remote_node_id` and `engine_id` added by row-preserving Migration `008`). Migration `006` SHALL idempotently seed the built-in `weft-byok` agent. `GET /api/v1/acp/agents` SHALL return registered agents alongside opt-in discovery results for local `claude`, `codex` and `agy` executables detected via `PATH` lookup; discovered external binaries MUST NOT execute automatically until explicitly registered and enabled by the creator. Remote agents (`acp_remote`) MUST pass through the `acp.remote.v1` 14-rule RE2 pre-transmission secret scrubber, R0–R4 tool risk classifier and hard `agy-acp` local-only rejection (`agy_reverse_proxy_prohibited`; see `remote-acp`), and surface graceful errors when a paired remote node is offline or revoked (`4003`).

#### Scenario: List agents and inspect local discovery

- **WHEN** a client calls `GET /api/v1/acp/agents` or runs `weft agent list`
- **THEN** the response includes the built-in `weft-byok` agent and reports discovered local CLI candidates without invoking them

#### Scenario: Reject `agy-acp` on an `acp_remote` agent

- **WHEN** a client attempts to bind `engine_id = "agy-acp"` to an agent with `kind = "acp_remote"`
- **THEN** the runtime rejects the operation closed with `agy_reverse_proxy_prohibited`

### Requirement: ACP stdio and Headless CLI execution with sandboxing

The agent runtime SHALL support ACP JSON-RPC 2.0 over stdio (`initialize`, `session/new`, `session/prompt`, `session/cancel` and streaming `session/update` notifications) and Headless CLI runners (`claude`, `codex`, `agy` and generic line-stream stdout) normalized into `StreamChunk` payloads (`text`, `tool`, `proposal`, `status`). Every registered agent SHALL enforce:

- `sandbox_mode` in `read_only` (default), `workspace_write` or `confirm_all`
- per-agent concurrency limiting via `max_concurrency` (`1..8`)
- hard execution timeout (`timeout_sec`) with process-group termination (`Setpgid` on Unix) so child processes do not leak
- working directory validation against `allowed_dirs_json` or the Vault data directory
- minimal environment construction inheriting only `PATH`, `HOME`, `LANG` plus explicitly allowlisted `env_allowlist_json` keys

Vault metadata mutations proposed by any agent MUST be returned as reviewable Approve-Before-Apply proposals and MUST NOT silently mutate SQLite without approval.

#### Scenario: Health-check and cancel an external agent

- **WHEN** a client triggers `POST /api/v1/acp/agents/{id}:health` or cancels an active session via `POST /api/v1/agent/sessions/{id}:cancel`
- **THEN** health updates `status`, `last_health_at` and `last_error`, and cancellation terminates the subprocess group cleanly and broadcasts `agent.status` over SSE

### Requirement: Conversational sessions, headless jobs, Session Switcher and CLI control

`POST /api/v1/agent/sessions` and `POST /api/v1/agent/sessions/{id}:prompt` SHALL persist conversation history in `agent_sessions` and `agent_messages`, support `headless: true` background execution, and broadcast `agent.chunk` and `agent.status` over `GET /api/v1/events`. Studio `AgentThreadView` SHALL provide `AgentSessionBar` (opaque popover session switcher, New Session, Delete Session) and a 1-click **Save to Canvas** button on assistant replies (undoable sticky `note` on board `default`), while `FloatingAgentBar` SHALL support direct `/canvas` and `/research` slash actions. The CLI SHALL provide `weft agent list`, `weft agent health <slug>` and `weft agent run <slug> --prompt "..." [--query "..."] [--headless]`.

#### Scenario: Run a headless agent query from CLI

- **WHEN** a creator runs `weft agent run weft-byok --prompt "Summarize sparks" --query "stage:spark" --headless`
- **THEN** the daemon dispatches the session asynchronously, returns the session/job identifier and streams progress events over SSE

### Requirement: Event-driven dynamic automation rules with M13/M14 event closure and loop guards

The automation engine SHALL subscribe to `events.Hub` (`vault.asset`, `creator.tags`, `creator.project`, `research.digest`, `creator.task`, `canvas.updated`), evaluate enabled `automation_rules` against the in-memory `index.Engine` / event payload using SOOTY `filter_query`, and execute `run_skill`, `run_agent`, `auto_translate`, `add_tags`, `add_canvas_node` (`ref_id`-deduped card creation on `board_id`, default `'default'`) or `create_task` (title/source-deduped follow-up task creation) actions—all previewable via non-mutating `:test` dry-runs. Execution MUST deduplicate per `(rule_id, entity_id)` within a 30-second window, cap chained recursion at `depth <= 2`, persist outcomes in `automation_runs` and broadcast `engine.run` over SSE. Built-in rule seeding SHALL idempotently seed 5 **disabled-by-default** templates: the 3 M10 templates (web-clip auto-tagging, high-rated English translation, realized-project release checklist) plus `research-digest-to-canvas` (`trigger_event: "research.digest"`, `action_kind: "add_canvas_node"`) and `high-priority-task-agent` (`trigger_event: "creator.task"`, `action_kind: "run_agent"`). Studio `AutomationRulesPanel` and `RuleCreateModal` SHALL expose localized labels and creation options for all 6 triggers and 6 actions with zero native `<select>`.

#### Scenario: Dry-run an automation rule without mutating assets

- **WHEN** a client calls `POST /api/v1/engine/rules/{id}:test`
- **THEN** the engine evaluates the rule's `filter_query` against the RAM index and returns `{rule_id, matched_count, sample_asset_ids, planned_action}` without mutating any asset, canvas node, task or `change_log`

### Requirement: Hot-reload local rules and skills from `${WEFT_DATA}/engine/`

The loader SHALL scan `${WEFT_DATA}/engine/rules/*.{json,yaml}` and `${WEFT_DATA}/engine/skills/*.{json,yaml}` using pure-Go parsing and reconcile definitions on `POST /api/v1/engine:reload` without restarting the daemon.

#### Scenario: Reload a user-edited YAML rule file

- **WHEN** a creator adds a valid rule file under `${WEFT_DATA}/engine/rules/` and calls `POST /api/v1/engine:reload`
- **THEN** the rule becomes available in `GET /api/v1/engine/rules` with its `source_file` recorded and can be dry-run immediately

### Requirement: Incremental, interruptible Agent turns

Async prompts SHALL acknowledge the turn before completion. Session-scoped SSE `agent.chunk` events SHALL carry labeled step transitions, tool calls, text deltas and proposals. Studio SHALL show a collapsible timeline and append text as it arrives. Compatible BYOK providers SHALL stream tokens. Offline turns SHALL emit incremental text. Stop SHALL cancel the turn and preserve partial output.

#### Scenario: Follow a turn from acknowledgement to cancellation

- **WHEN** an asynchronous turn starts and a step, tool event and text deltas arrive
- **THEN** the matching session displays progress and partial Markdown before the turn completes
- **AND** Stop cancels that turn, retains received text and exposes its terminal status

### Requirement: Follow-up queue and sanitized replies

While a turn is active, the composer SHALL accept follow-up text. Submitting `async: true, queue: true` SHALL enqueue the prompt for the same session, publish its queued count and execute queued turns sequentially. Generated summaries SHALL prefer human-readable notes or descriptions, strip HTML documents, scripts and styles from source excerpts and avoid raw code dumps. The renderer SHALL safely display historical replies that contain source HTML.

#### Scenario: Queue a follow-up on an HTML reference

- **WHEN** the creator queues another instruction while an Agent describes an HTML asset
- **THEN** the active reply contains readable Markdown and an entity reference without raw document markup
- **AND** the queued count updates and the next turn starts after the active turn ends
