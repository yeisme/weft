# ACP agents and dynamic automation engine

Weft (`v1.1.0`–`v1.4.0`) runs built-in BYOK models, local ACP (Agent Client Protocol) stdio servers, headless CLI agents and paired `acp.remote.v1` remote nodes through one session, sandbox and SSE streaming layer, and pairs them with an in-process event-driven automation engine covering assets, tags, projects, research digests, tasks and spatial canvas updates.

## 1. Unified agent runtime (`acp_agents`)

Every configured agent lives in SQLite table `acp_agents` (Migration `006_m10_acp_engine_i18n`, widened cleanly in Migration `008`) with one of four execution kinds:

| `kind` | Execution transport | Typical use |
| --- | --- | --- |
| `byok` | Built-in Weft HTTP client using configured BYOK provider credentials | Built-in `weft-byok` (seeded enabled); lightweight summarization, tagging and drafting |
| `acp_stdio` | JSON-RPC 2.0 over stdin/stdout (`initialize`, `session/new`, `session/prompt`, `session/cancel`, `session/update` notifications) | Local ACP-compliant agent binaries and custom stdio tools |
| `headless_cli` | Local CLI subprocess with normalized stdout streaming (`claude`, `codex`, `agy` or generic line-stream template) | Running local coding/research CLIs in sync or background headless jobs |
| `acp_remote` | Paired `lares-node` / `yeisme-agent` worker over `acp.remote.v1` (`wss` / `https_sse`) with 14-rule RE2 scrubbing and R0–R4 gating | Offloading non-AGY engines (`claude-acp`, `codex-acp`, `pi-acp`, `opencode-acp`, `mcp-native`) to paired hosts (`agy-acp` is hard-blocked; see [Remote ACP](remote-acp.md)) |

All four kinds normalize incremental output into `StreamChunk{kind, content, metadata}` (`kind` such as `text`, `tool_start`, `tool`, `proposal` and `status`) and publish `agent.chunk` and `agent.status` events over `GET /api/v1/events`.

In Studio the Agent has a sheet of its own above the page. What it offers is described in [Work with the Agent](agent-streaming-and-dispatch.md).

**Turns are kept.** A row is written when a turn starts and updated while it runs, with its steps, result, usage and error. When the daemon stops in between, the turn is marked `interrupted` and what it had written stays. Usage is what the provider reported; without numbers it says nothing. The built-in Agent works until it is done, for at most 40 rounds or 20 minutes, runs the reading tools of one round side by side, and at the limit sums up what was done and what is left.

### Local CLI discovery (opt-in)

`GET /api/v1/acp/agents` runs `exec.LookPath` for `claude`, `codex` and `agy` and reports detected binaries under `discovered`. External binaries are **not** enabled or executed automatically; a creator explicitly registers or enables them in Studio (`AI & MCP -> Agent Manager`) or via `POST /api/v1/acp/agents`.

### Sandbox and process isolation

Each agent record enforces five runtime guardrails:

| Field | Allowed values / default | Enforcement |
| --- | --- | --- |
| `sandbox_mode` | `read_only` (default), `workspace_write`, `confirm_all` | What the agent may change. See [Permissions](#permissions). |
| `max_concurrency` | Integer `1..8` (default `2`) | Per-agent semaphore limiting simultaneous subprocesses or runs. |
| `timeout_sec` | Integer seconds (default `120`) | Hard deadline per run. Unix subprocesses launch in their own process group (`Setpgid`) so timeout or `:cancel` terminates child trees cleanly. |
| `allowed_dirs_json` | JSON array of permitted roots | A configured `workdir` must fall within `allowed_dirs` or the active Vault data directory. See [Where an external agent runs](#where-an-external-agent-runs). |
| `env_allowlist_json` | JSON array of variable names | Subprocesses receive only minimal `PATH`, `HOME` and `LANG` plus explicitly allowlisted keys. Unlisted host secrets and BYOK credential files are never inherited. |

### Permissions

`sandbox_mode` is applied to every prompt and every single completion (translation, research, automation). `GET /api/v1/acp/agents` reports how far Weft can hold each agent to it as `permission_support`.

| Agent | `read_only` | `confirm_all` | `workspace_write` | `permission_support` |
| --- | --- | --- | --- | --- |
| Built-in (`byok`) | Writes are refused with `blocked_read_only`; reads run | Writes become proposals | Writes run | `enforced` |
| `claude` | `--permission-mode dontAsk --tools=Read,Glob,Grep,WebFetch,WebSearch --disallowedTools=mcp__*` | Same as `read_only` | `--permission-mode acceptEdits` | `enforced` |
| `codex` | `--sandbox read-only` | Same as `read_only` | `--sandbox workspace-write` | `enforced` |
| `agy` | `--settings` with deny rules for `write_file(*)`, `command(*)`, `execute_url(*)` and `mcp(*)` | Same as `read_only` | `--mode accept-edits` | `enforced` |
| Any other headless CLI, `gemini` included | Arguments unchanged | Unchanged | Unchanged | `unsupported` |
| `acp_stdio` | Requests that change something are rejected | Same as `read_only` | Allowed once | `on_request` |
| `acp_remote` | The paired node applies its own R0–R4 policy | Same | Same | `remote_policy` |

- A headless CLI cannot stop to ask in print mode, so `confirm_all` runs it read-only.
- The setting wins over the agent's own arguments. These are removed first, as `--flag value` or `--flag=value`; everything after `--` is left alone.
  - `claude`: `--permission-mode`, `--dangerously-skip-permissions`, `--allow-dangerously-skip-permissions`, and under read-only `--tools` with all of its values.
  - `codex`: `-s`, `--sandbox`, `--full-auto`, `--dangerously-bypass-approvals-and-sandbox`, `--yolo`, and a `-c` / `--config` override of `sandbox_mode`. Weft's options follow `exec`, which is added if missing.
  - `agy`: `--mode`, `--dangerously-skip-permissions`, and under read-only `--settings`, in one-dash spellings too.
- Weft never adds a flag that bypasses permissions or sandboxing.
- For the built-in agent, a write is a native tool action that changes data, or an external MCP tool without `readOnlyHint`.
- A queued prompt runs under the setting in force when it starts.
- The built-in agent is `workspace_write` after migration `018_builtin_agent_permission`, which also moves an existing built-in agent off `read_only`. Other agents keep their value.

### Where an external agent runs

Without a `workdir`, an `acp_stdio` or `headless_cli` agent runs in `<data>/agents/<agent id>`, created on demand with mode `0700`. This covers prompts, single completions, health checks and model listing, so these processes do not start beside the vault database, the login token or the provider keys. A configured `workdir` is validated as described above. `codex` refuses to start outside a Git repository, so in Weft's own folder, and only there, it also gets `--skip-git-repo-check`; the sandbox is unaffected.

### ACP requests and tool steps

- A message with `method` and `id` is a request, with `method` alone a notification, and without `method` a response. Request IDs may be strings or numbers and are echoed unchanged. A request Weft does not implement is answered with JSON-RPC error `-32601`.
- In `session/request_permission`, the kinds `read`, `search`, `think` and `fetch` change nothing. Every other kind, and a request without a kind, does.
- Allowing picks the `allow_once` option; without one the request is rejected, and `allow_always` is never chosen. Rejecting picks `reject_once`, then `reject_always`, and otherwise answers `cancelled`.
- `tool_call`, `tool_call_update` and the permission request with the same `toolCallId` are one step: `tool_start` while it runs, then one `tool` event with `ok`, `error` or `denied`. A refused call stays `denied` whatever the agent reports later. A call still running when the turn ends takes the turn's outcome. The steps are saved with a successful reply.
- Reply text comes from `agent_message_chunk` (or an update that names no type). Thoughts and echoed user messages are left out.

### Headless CLI replies

- `claude` needs `--verbose` for `-p` with `stream-json`. Weft adds it when it is missing, so agents registered without it work.
- Each `claude` assistant message and each `codex` `agent_message` item is a paragraph of its own, separated by a blank line in the stream and in the saved reply. Partial `content_block_delta` text is joined as it comes.
- The `claude` `result` line repeats the last message, so it is used only when no assistant text came before it. Other `codex` items (reasoning, commands, errors) and `claude` `system` events are not reply text.

### Model selection and history sharing

Set provider credentials and endpoint in **AI & Connections**. Studio lists a provider's models for you to pick, so no model ID has to be typed. For a provider that is not saved yet, **Fetch models** asks the daemon with the values in the form. The key is used for that one request and is never stored or returned by it. When a provider has no model catalogue, Studio shows its saved default and suggested models; a custom ID can still be entered. Configure defaults for each Agent in **Manage agents**. JSON argument arrays preserve spaces, quotes and empty CLI arguments. Per-thread choices leave those defaults intact.

- BYOK supports provider and model selection. Codex and Claude CLI support model arguments. A local ACP server must negotiate the requested model. Other executors choose their own model.
- Where models come from: a BYOK provider lists its live catalogue (a provider without a saved key shows its default model and presets). An ACP stdio agent reports its own: the daemon starts the agent briefly (`initialize`, then `session/new` without a prompt or MCP servers), reads its `model` select options and caches the answer for ten minutes. Only models that the later negotiation can apply are listed. Claude Code lists its `opus`, `sonnet` and `haiku` aliases; Codex and remote agents offer *Agent default*.
- In Studio one menu beside the input switches Agent, provider and model; picking a row applies at once and typing an ID in the menu's search box offers any model that is not listed.
- Migration `016_agent_targets` stores the selected target on agents and sessions, executor metadata on messages and task links in `creator_task_sessions`. Missing historical metadata remains unknown.
- Preview a destination change locally with the same request body as the prompt. If `confirmation_required` is true, show the target, message count and scopes. Only send the returned `history_token` after explicit confirmation. A new thread omits prior conversation history.
- Confirmation expires after five minutes. A changed destination, history, input or request context requires another preview. Invalid or missing confirmation returns HTTP 428 with `HISTORY_CONFIRMATION_REQUIRED`. A model change within the same provider and Agent does not itself transfer history to another destination.

### Agent HTTP & SSE API

| Method and path | Purpose |
| --- | --- |
| `GET /api/v1/agent/providers/{id}/models` | List model IDs with the configured provider credentials on the daemon. |
| `POST /api/v1/agent/providers:models` | List model IDs for a provider that is not saved yet, or whose endpoint or key changed in a form. Body: `{"provider_id"}` or `{"kind","base_url?","api_key?"}`. The key is never stored or echoed. |
| `POST /api/v1/acp/sessions/{id}:preview` | Check history sharing locally without submitting a turn. |
| `POST /api/v1/acp/sessions/{id}:prompt` | Submit a prompt with optional `agent_id`, `provider_id`, `model`, `history_token` and `async`. Track the returned `run_id` and `turn_id`. |
| `GET /api/v1/acp/agents` | List registered agents (`items`, each with `permission_support`) plus local CLI discovery (`discovered`). |
| `POST /api/v1/acp/agents` | Register an `acp_stdio`, `headless_cli` or `byok` agent. |
| `PATCH /api/v1/acp/agents/{id}` | Update provider, model, command, args, sandbox mode, concurrency, timeout, `allowed_dirs`, `env_allowlist` or `enabled`. |
| `DELETE /api/v1/acp/agents/{id}` | Remove a custom agent (built-in `weft-byok` is protected). |
| `POST /api/v1/acp/agents/{id}:health` | Probe binary/provider reachability and latency; updates `status`, `last_health_at` and `last_error`. |
| `POST /api/v1/acp/agents/{id}:models` | Ask an `acp_stdio` agent which models it offers. Returns `source` (`probe`, `cache`, `preset` or `unavailable`), `current` and `models`. An agent that cannot answer is a normal `200` with `source: "unavailable"`, so clients fall back to presets quietly. |
| `GET /api/v1/agent/sessions` | List persisted conversational and headless sessions (`agent_sessions`). |
| `POST /api/v1/agent/sessions` | Create a session bound to `agent_id` / `agent_slug` and optional `asset_ids`, `project_id`, `query`, `locale`, `headless`. |
| `GET /api/v1/agent/sessions/{id}` | Fetch session details and ordered `agent_messages` (including `proposals_json`). |
| `POST /api/v1/agent/sessions/{id}:prompt` | Send a prompt; pass `"headless": true` to run asynchronously in the background while streaming `agent.chunk` / `agent.status` over SSE. |
| `POST /api/v1/agent/sessions/{id}:cancel` | Stop the running turn and end its process group. With `{"queue": true}` the waiting messages go too. |
| `POST /api/v1/agent/sessions/{id}:redirect` | Stop the running turn, keep what it had, and run this prompt next. |
| `POST /api/v1/agent/sessions/{id}:resume` | After a restart: run the first waiting message. |
| `POST /api/v1/agent/sessions/{id}:rewind` | Take a question and all after it out of the conversation, to edit it or ask again. |
| `GET /api/v1/agent/sessions/{id}/queue` | Waiting messages. `PATCH` and `DELETE` on `/queue/{turn_id}` change or remove one. |
| `PATCH`, `DELETE /api/v1/agent/sessions/{id}` | Rename, or delete for good with its messages and runs. |
| `GET /api/v1/agent/activity` | What all Agents do and did, newest first, with status, step, usage and whether you have seen it. `POST …/activity:mark-read` takes `ids` or `all`. |

### Agent CLI commands

```sh
weft agent list
weft agent health weft-byok
weft agent run weft-byok --prompt "Group untagged layout notes" --query "stage:spark -has:tag"
weft agent run claude --prompt "Audit blueprint links" --query "stage:building" --headless
```

Use `--json` on `weft agent` commands for machine-readable output. When a daemon is running, the CLI dispatches through the leader; otherwise it opens the local vault configuration.

---

## 2. Event-driven dynamic automation engine (`internal/engine/`)

The automation engine subscribes to `events.Hub` across six domain events (`vault.asset`, `creator.tags`, `creator.project`, plus M14 closure for `research.digest`, `creator.task` and `canvas.updated`). When a matching event arrives, it evaluates enabled `automation_rules` against the in-memory `index.Engine` (using standard [SOOTY query syntax](sooty-query-syntax.md)) and event payload.

### Loop and safety guards

- **30-second deduplication:** Repeated triggers for the same `(rule_id, entity_id)` within 30 seconds coalesce into one run.
- **Recursion depth cap:** Chained event-to-action execution stops strictly at `depth <= 2` so `add_canvas_node` (`canvas.updated`) and `create_task` (`creator.task`) never self-trigger infinitely.
- **Auditable, deduplicated actions & dry-run:** Actions are `run_skill`, `run_agent`, `auto_translate`, `add_tags`, `add_canvas_node` (creates a `digest`, `task` or `asset` card on `board_id`, default `'default'`, deduped by `ref_id` so the same entity is never added twice) and `create_task` (creates a follow-up `CreatorTask`, deduped by title/source). All six actions preview cleanly in `POST /api/v1/engine/rules/{id}:test` without mutating SQLite. Tag mutations record `actor="engine:<slug>"` in `change_log` so `⌘Z` / `POST /api/v1/changes:undo` can revert them; skill and agent actions emit reviewable proposals by default.
- **Run history & Insights pulse:** Every execution records `id`, `rule_id`, `rule_name`, `trigger_event`, `trigger_ref`, `status`, `summary`, `duration_ms` and `created_at` in `automation_runs`, broadcasts an `engine.run` SSE event and feeds `studio_pulse.automation_runs_7d` in `GET /api/v1/insights`.

### Built-in rule templates

Weft seeds five practical templates **disabled by default** so nothing runs automatically until you opt in (all editable and creatable with localized labels in Studio's `AutomationRulesPanel` & `RuleCreateModal`):

| Template | Trigger event | SOOTY / event filter | Action |
| --- | --- | --- | --- |
| Auto-tag new web clips | `vault.asset` | `source:web -has:tag` | `run_skill` (`auto-tagger`) |
| Translate high-rated assets to English | `vault.asset` | `rating:>=4` | `auto_translate` (`en`) |
| Generate release checklist on realized project | `creator.project` | `stage:realized` | `run_skill` (`monetize-pack`) |
| Pin research digest to Spatial Canvas (`research-digest-to-canvas`, `v1.4.0`) | `research.digest` | *(all new digests)* | `add_canvas_node` (`board_id: "default"`) |
| Dispatch agent on high-priority task (`high-priority-task-agent`, `v1.4.0`) | `creator.task` | *(high-priority tasks)* | `run_agent` |

### Automation HTTP API

| Method and path | Purpose |
| --- | --- |
| `GET /api/v1/engine/rules` | List database-backed and file-loaded automation rules. |
| `POST /api/v1/engine/rules` | Create a rule with `name`, `trigger_event`, `filter_query`, `action_kind` and `action_config`. |
| `PATCH /api/v1/engine/rules/{id}` | Toggle `enabled` or modify filter/action fields. |
| `DELETE /api/v1/engine/rules/{id}` | Delete a custom rule. |
| `POST /api/v1/engine/rules/{id}:test` | Dry-run the rule's `filter_query` against the RAM index without mutating assets. Returns `{rule_id, matched_count, sample_asset_ids, planned_action}`. |
| `GET /api/v1/engine/runs` | Inspect recent execution logs from `automation_runs`. |
| `POST /api/v1/engine:reload` | Scan `${WEFT_DATA}/engine/rules/*.{json,yaml}` and `${WEFT_DATA}/engine/skills/*.{json,yaml}` and reconcile immediately without restarting the daemon. |

### Hot-reload file format (`${WEFT_DATA}/engine/`)

Power users can track rules and custom skills in Git or edit them directly under `${WEFT_DATA}/engine/`:

```text
${WEFT_DATA}/engine/
  rules/
    web-auto-tag.json
    high-rated-en.yaml
  skills/
    release-notes.json
```

**JSON rule example (`${WEFT_DATA}/engine/rules/web-auto-tag.json`):**

```json
{
  "slug": "web-clip-tagger",
  "name": "Tag new web clips",
  "description": "Suggest normalized tags when an untagged web clip arrives.",
  "trigger_event": "vault.asset",
  "filter_query": "source:web -has:tag",
  "action_kind": "run_skill",
  "action_config": {
    "skill_slug": "auto-tagger"
  },
  "enabled": true
}
```

**Simple YAML rule example (`${WEFT_DATA}/engine/rules/high-rated-en.yaml`):**

```yaml
slug: translate-curated-en
name: Keep 4-star assets translated to English
description: Queue English translation for high-rated references.
trigger_event: vault.asset
filter_query: rating:>=4
action_kind: auto_translate
target_locale: en
enabled: false
```

Reload disk changes at any time via Studio (`AI & MCP -> Dynamic Rules -> Reload local directory`) or:

```sh
curl -X POST -H "X-Weft-Token: $(cat "$WEFT_DATA/run/token")" \
  http://127.0.0.1:17788/api/v1/engine:reload
```

See also: [Architecture](architecture.md) · [CLI and MCP reference](cli-and-mcp.md) · [ACP & dynamic engine spec](../openspec/specs/acp-and-dynamic-engine/spec.md)
