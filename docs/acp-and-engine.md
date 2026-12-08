# ACP agents and dynamic automation engine

Weft `v1.1.0` (M10) runs built-in BYOK models, local ACP (Agent Client Protocol) stdio servers and headless CLI agents through one session, sandbox and SSE streaming layer, and pairs them with an in-process event-driven automation engine.

## 1. Unified agent runtime (`acp_agents`)

Every configured agent lives in SQLite table `acp_agents` (Migration `006_m10_acp_engine_i18n`) with one of three execution kinds:

| `kind` | Execution transport | Typical use |
| --- | --- | --- |
| `byok` | Built-in Weft HTTP client using configured BYOK provider credentials | Built-in `weft-byok` (seeded enabled); lightweight summarization, tagging and drafting |
| `acp_stdio` | JSON-RPC 2.0 over stdin/stdout (`initialize`, `session/new`, `session/prompt`, `session/cancel`, `session/update` notifications) | Local ACP-compliant agent binaries and custom stdio tools |
| `headless_cli` | Local CLI subprocess with normalized stdout streaming (`claude`, `codex`, `agy` or generic line-stream template) | Running local coding/research CLIs in sync or background headless jobs |

All three kinds normalize incremental output into `StreamChunk{kind, content, metadata}` (`kind` in `text`, `tool`, `proposal`, `status`) and publish `agent.chunk` and `agent.status` events over `GET /api/v1/events`.

### Local CLI discovery (opt-in)

`GET /api/v1/acp/agents` runs `exec.LookPath` for `claude`, `codex` and `agy` and reports detected binaries under `discovered`. External binaries are **not** enabled or executed automatically; a creator explicitly registers or enables them in Studio (`AI & MCP -> Agent Manager`) or via `POST /api/v1/acp/agents`.

### Sandbox and process isolation

Each agent record enforces five runtime guardrails:

| Field | Allowed values / default | Enforcement |
| --- | --- | --- |
| `sandbox_mode` | `read_only` (default), `workspace_write`, `confirm_all` | Controls whether an agent may request workspace writes or must prompt on every action. Vault database changes always pass through Approve-Before-Apply diff proposals rather than silent writes. |
| `max_concurrency` | Integer `1..8` (default `2`) | Per-agent semaphore limiting simultaneous subprocesses or runs. |
| `timeout_sec` | Integer seconds (default `120`) | Hard deadline per run. Unix subprocesses launch in their own process group (`Setpgid`) so timeout or `:cancel` terminates child trees cleanly. |
| `allowed_dirs_json` | JSON array of permitted roots | Requested `workdir` must fall within `allowed_dirs` or the active Vault data directory. |
| `env_allowlist_json` | JSON array of variable names | Subprocesses receive only minimal `PATH`, `HOME` and `LANG` plus explicitly allowlisted keys. Unlisted host secrets and BYOK credential files are never inherited. |

### Agent HTTP & SSE API

| Method and path | Purpose |
| --- | --- |
| `GET /api/v1/acp/agents` | List registered agents (`items`) plus local CLI discovery (`discovered`). |
| `POST /api/v1/acp/agents` | Register an `acp_stdio`, `headless_cli` or `byok` agent. |
| `PATCH /api/v1/acp/agents/{id}` | Update command, args, sandbox mode, concurrency, timeout, `allowed_dirs`, `env_allowlist` or `enabled`. |
| `DELETE /api/v1/acp/agents/{id}` | Remove a custom agent (built-in `weft-byok` is protected). |
| `POST /api/v1/acp/agents/{id}:health` | Probe binary/provider reachability and latency; updates `status`, `last_health_at` and `last_error`. |
| `GET /api/v1/agent/sessions` | List persisted conversational and headless sessions (`agent_sessions`). |
| `POST /api/v1/agent/sessions` | Create a session bound to `agent_id` / `agent_slug` and optional `asset_ids`, `project_id`, `query`, `locale`, `headless`. |
| `GET /api/v1/agent/sessions/{id}` | Fetch session details and ordered `agent_messages` (including `proposals_json`). |
| `POST /api/v1/agent/sessions/{id}:prompt` | Send a prompt; pass `"headless": true` to run asynchronously in the background while streaming `agent.chunk` / `agent.status` over SSE. |
| `POST /api/v1/agent/sessions/{id}:cancel` | Cancel an active session and terminate its subprocess group. |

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

The automation engine subscribes to `events.Hub` for `vault.asset`, `creator.tags` and `creator.project` events. When a matching event arrives, it evaluates enabled `automation_rules` against the in-memory `index.Engine` using standard [SOOTY query syntax](sooty-query-syntax.md).

### Loop and safety guards

- **30-second deduplication:** Repeated triggers for the same `(rule_id, entity_id)` within 30 seconds coalesce into one run.
- **Recursion depth cap:** Chained event-to-action execution stops at `depth <= 2`.
- **Auditable writes & undo:** Actions are `run_skill`, `run_agent`, `auto_translate` or `add_tags`. Tag mutations record `actor="engine:<slug>"` in `change_log` so `⌘Z` / `POST /api/v1/changes:undo` can revert them; skill and agent actions emit reviewable proposals by default.
- **Run history:** Every execution records `id`, `rule_id`, `rule_name`, `trigger_event`, `trigger_ref`, `status`, `summary`, `duration_ms` and `created_at` in `automation_runs` and broadcasts an `engine.run` SSE event.

### Built-in rule templates

Migration `006` seeds three practical templates **disabled by default** so nothing runs automatically until you opt in:

| Template | Trigger event | SOOTY filter | Action |
| --- | --- | --- | --- |
| Auto-tag new web clips | `vault.asset` | `source:web -has:tag` | `run_skill` (`auto-tagger`) |
| Translate high-rated assets to English | `vault.asset` | `rating:>=4` | `auto_translate` (`en`) |
| Generate release checklist on realized project | `creator.project` | `stage:realized` | `run_skill` (`monetize-pack`) |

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
