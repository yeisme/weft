# CLI and MCP reference

## Choose an execution mode

`weft up` starts Studio and the writable leader on an ephemeral loopback port. `weft serve --detach` starts a headless leader with a 15-minute idle timeout. On Unix its default transport is a Unix domain socket (UDS). Use `weft daemon status --json` to inspect the endpoint. Set `WEFT_DATA` for a separate vault.

Capture, find, search, tag, insight, skill, agent, task, research, canvas, remote and deploy commands try the discovered leader, then open the local vault if unavailable. Their `--no-daemon` flag skips discovery. A local read needs an initialized database and hydrates the index on each invocation. Pack, vault maintenance and stdio MCP open local services directly. A direct local write has its own index. Use the running server's HTTP import for immediate visibility in Studio. [Command dispatcher and flags](../cmd/weft/main.go) · [Runtime](../internal/app/app.go)

## Command reference

The first column follows `weft`. Angle brackets denote values. Listed defaults reflect the flag parser. Go boolean flags accept `=false`. Most commands below accept flags after their positional arguments. Use `--` before a query beginning with `-`.

| Command and operands | Flags and behavior |
| --- | --- |
| `up`, `serve` | `--addr <host:port>`, `--uds`, `--detach`, `--idle-timeout <duration>`, repeatable `--watch-dir <dir>`, `--token-out <file>`, `--dev-ui <url>`, repeatable `--dev-origin <origin>`, `--dev-reusable-token`, `--no-browser`. `up` defaults to `127.0.0.1:0`, serves UI and opens its login URL unless suppressed. `serve` defaults to UDS and honors detachment. The foreground timeout defaults to zero. `--token-out` writes the API token. |
| `daemon status`, `daemon stop`, `daemon restart` | `--idle-timeout <duration>` (restart, default `15m`), `--json` (structured status/stop). Restart drains the leader if present and prints a spawn message. |
| `capture file <path>`, `capture url <url>`, `capture thought <text>`, `capture snippet <text>` | `--title <text>`, `--stage <stage>` (default `spark`), `--tags <csv>`, `--collection <id>`, `--lang <language>` (snippet), `--note <text>` (file/URL/snippet), `--auto-tag` (default true for URL/thought/snippet), `--no-daemon`, `--json`. Thought and snippet read up to 8 MiB from stdin with `-` or no text. |
| `find [query]`, `ls [query]` | `--limit <n>` (50), `--sort <order>` (default `newest`, also `updated`, `rating`, `title`, `recent`), `--stage <stage>`, `--tag <key>`, `--type <media-kind>`, `--no-daemon`, `--json`. |
| `search "<query>"` | Cross-entity search across assets, tasks, topics, projects, research digests and tags. `--scope <all\|assets\|tasks\|topics\|projects\|digests\|tags>` (default `all`), `--limit <n>` (20), `--no-daemon`, `--json`. |
| `tag ls`, `tag add <asset-id> <tag>…`, `tag rm <asset-id> <tag>…`, `tag rename <from> <to>`, `tag merge <source>… <target>` | `--no-daemon`, `--json`. Merge takes the final argument as the destination. Standalone `tag ls` emits facet tag buckets, while the daemon returns tag metadata, groups, `preview_assets` and `palette`. |
| `insight`, `insights` | `--no-daemon`, `--json`. Return the current Creator Insights snapshot (including `tag_cooccurrence`, localized `next_actions` and `studio_pulse`). |
| `skill ls`, `skill run <slug>` | `--no-daemon`, `--json`. Run accepts `--query <expr>`, repeatable `--asset <id>`, `--project <id>`, `--prompt <text>` and `--apply`. HTTP `POST /api/v1/skills/{slug}:run` also accepts `locale` (`zh-CN` or `en`) or `Accept-Language` for localized Markdown output and proposals. |
| `agent list`, `agent health <slug>`, `agent run <slug>` | Manage and invoke registered BYOK, ACP stdio, headless CLI and `acp_remote` agents. `agent run` accepts `--prompt <text>`, `--query <expr>`, `--headless`, `--no-daemon` and `--json`. `agent list` and `agent health` accept `--json`. See [ACP agents and dynamic engine](acp-and-engine.md). |
| `task list` | Filter creator tasks (`--status`, `--priority`, `--topic`, `--assignee <user\|agent>`, `--tag`), `--no-daemon`, `--json`. |
| `research link <url>…` | Read 1 to 10 links and the pages behind them that matter, save the pasted links as cards and print a report with its sources. `--question <text>`, `--locale <zh-CN\|en>` (default from `LC_ALL`, `LC_MESSAGES` or `LANG`), `--wait`, `--json`, `--no-daemon`. With a running leader the command returns the run ID at once unless `--wait` is given. Without one it always waits, and Ctrl-C stops the run. Progress goes to stderr. A failed, cancelled or interrupted run exits 1. |
| `research <list\|add\|run\|digests>` | Manage scheduled research watches and digests. Supports `--topic <id>`, `--asset <id>`, `--name <name>`, repeatable `--url <url>`, `--schedule <manual\|6h\|daily\|weekly>`, `--force`, `--no-daemon`, `--json`. See [Spatial canvas and research watches](spatial-canvas-and-research.md). |
| `canvas <boards\|show\|export-md>` | Inspect Spatial Canvas boards or export structured board Markdown. Supports `--board <id>` (default `default`), `--no-daemon`, `--json`. |
| `remote <engines\|nodes\|enroll\|revoke\|risk\|scrub>` | Operate `acp.remote.v1` remote nodes and run offline/live security checks. Supports `--name <name>`, `--engine <id>`, `--tool <name>`, `--remote`, `--text <text>`, `--no-daemon`, `--json`. `engines` enforces `agy-acp` `local_only_non_route: true` and masks `$HOME` to `~/`. See [Remote ACP](remote-acp.md). |
| `deploy <bundle\|providers\|history>` | Export offline deployment ZIPs (`--target <hub\|project>`, `--project <id>`, `--locale <bilingual\|zh-CN\|en>`, `--out <file.zip>`) or inspect deploy provider status/history (`--no-daemon`, `--json`). |
| `design <list\|extract\|export-md>` | Manage portable `DESIGN.md` design systems. `extract` builds WCAG-checked tokens from Vault assets (`--name`, `--query`, `--asset`, `--design-md`, `--json`). |
| `proto <list\|create\|show\|handoff>` | Create and inspect multi-screen prototypes, decks, decision rooms, visual kits and micro-tools (`--title`, `--kind`, `--device`, `--design-system`, `--prompt`, `--out`, `--json`). See [Prototype Studio & Playbook](prototype-studio-and-playbook.md). |
| `playbook <patterns\|prompts\|render\|taste\|inbox\|distill\|synthesize>` | Query Pattern Cards and Prompt Recipes, render `{{variable}}` templates (`--var k=v`), print compiled `TASTE.md`, inspect/approve Distill Inbox proposals, or synthesize a domain brief (`--tag`, `--query`, `--save-build`, `--json`). |
| `pack export [file]` | `-o <file>` overrides the positional output path. `--project <id>` takes precedence over `--collection <id>`. Omitting both selects the vault. `--include-private` opts out of public filtering. `--json` prints the export summary. Exports include eligible `translations`. |
| `pack import <file>` | `--dry-run` verifies the archive without importing. `--json` prints counts, `rewritten_refs` and the asset ID map when populated. Persists imported `translations` under remapped entity IDs. |
| `vault gc`, `vault duplicates`, `vault blobs` | `--json` on all three. GC removes files that no asset uses, neither in the library nor in the trash, once they are older than `--retention <duration>` (default `24h`). Duplicate grouping uses `--min-group <n>` (2) and perceptual hash `--max-distance <n>` (6). Blobs lists up to 200 recent records. |
| `mcp` | Serve stdio. `--allow-write` enables protected calls. Repeat `--allow-ingest-dir <dir>` for allowed file roots. `--list-tools` prints the catalog and exits. Add `--json` for input schemas. |
| `mcp call <tool>` | `--args <json-object>` (default `{}`), `--allow-write`, repeatable `--allow-ingest-dir <dir>`, `--json`. A one-shot JSON-RPC call. Inspect `result.isError` or the RPC error in the response. |
| `mcp setup` | `--client <name>` (default `claude`, also `cursor`, `codex`, `agy`, `json`, `http`), `--http`, `--allow-write`. Prints configuration. The `http` client selects HTTP. The write switch adds an argument to stdio configurations. |
| `doctor` | `--json`, `--bundle [--out weft-diagnostics.zip]`. Reports vault `schema_version` (`023`), version, index, daemon state, `canvas_boards`, `canvas_nodes`, `research_watches`, `remote_acp_engines` (`6`), `agy_local_only_locked: true` and `remote_acp_nodes`, or writes a redacted `0600` diagnostics archive. Unhealthy reports exit 1. |
| `clip` | Quick-capture local files, `--clipboard`, `--screenshot`, `--url`, or stdin (`--tags`, `--folder`, `--stage`, `--title`, `--json`). |
| `watch <ls\|add\|rm\|pause\|resume\|run>` | Manage host-local auto-ingest watch folders (`${WEFT_DATA}/watch_folders.json`, `0600`) or run a debounced local watch loop (`--once`, `--interval`, `--tags`, `--folder`, `--recursive`, `--json`). |
| `open <asset\|folder\|tag\|url>` | Open a Studio deep-link (`weft://` or entity ID) in the browser/desktop app (`--dry-run`, `--json`). |
| `clipper <pair\|install-host\|native-host\|clients\|revoke>` | Pair browser extensions, install Chrome/Chromium/Brave/Edge Native Messaging manifests, serve the stdio Native Messaging host, or list/revoke companion clients. |
| `music <ls\|playlists\|lyrics <asset_id>>` | Inspect local pure-Go audio tracks, playlists, and synced `.lrc` lyrics (`--no-daemon`, `--json`). |
| `trash <ls\|restore\|rm\|empty>` | `ls [--in <folder id>]` lists the trash or what lies in a trashed folder. `restore <id>… [--all] [--into <folder id>]` puts assets and folders back. `rm <id>…` and `empty --all --before <newest deleted_at>` delete for good. `--no-daemon`, `--json`. See [the trash](markdown-and-undo-history.md). |
| `share <ls\|show\|codes\|link\|export\|open>` | Export portable `public`/`unlisted`/`sealed` static share archives (`weft.pack.v3`), manage recipient access codes/revocation/CSV, format fragment links, and dry-run/open sealed shares. See [Sharing and export](sharing-and-export.md). |
| `sync <status\|pair\|now\|conflicts>` | Inspect local/headless sync state, pair LAN devices, trigger sync, or list open merge conflicts (`--no-daemon`, `--json`). |
| `help`, `-h`, `--help`, no arguments | Print top-level help. Command flag sets also handle `-h`/`--help`. |
| `version`, `-v`, `--version` | Print the compiled application version. |

## Browser extension pairing

The daemon keeps up to 32 pairing challenges. A new request can replace an older challenge, but an approval in progress or a valid approval awaiting collection keeps its place. If every slot is protected, a new pairing request returns HTTP 409. Let the extension collect the approval or wait for it to expire, then retry pairing. Existing paired clients remain connected.

## Run local ACP and headless agents

Weft includes built-in `weft-byok` out of the box and discovers local `claude`, `codex` and `agy` executables without enabling them automatically. Inspect agents, verify binary health and run prompts synchronously or in headless background mode:

```sh
weft agent list
weft agent health weft-byok
weft agent run weft-byok --prompt "Summarize open design sparks" --query "stage:spark"
weft agent run claude --prompt "Check blueprint references" --query "stage:building" --headless
```

All external agent runs obey per-agent `sandbox_mode` (`read_only`, `workspace_write`, `confirm_all`), `max_concurrency`, `timeout_sec`, `allowed_dirs` and `env_allowlist`. See [ACP agents and dynamic engine](acp-and-engine.md) for HTTP/SSE session endpoints and `${WEFT_DATA}/engine/` automation hot-reload.

## M14 terminal workflows: search, research, canvas, remote ACP and doctor

Weft `v1.4.0` adds full CLI parity for cross-entity search, scheduled research watches, spatial canvas boards, remote `acp.remote.v1` operations and health checks. Every command speaks to the running leader daemon automatically or falls back directly to SQLite when passed `--no-daemon`:

```sh
# Unified cross-entity search across assets, tasks, topics, projects, digests and tags
weft search "瑞士" --scope all --limit 20 --json
weft search "grid" --scope digests --no-daemon --json

# Autonomous research watches & digests
weft research list --json
weft research add --topic <topic-id> --name "Editorial Grid Radar" \
  --url https://example.org/typography --schedule daily --json
weft research run <watch-id> --force --json
weft research digests --json

# Multi-board Spatial Canvas inspection and Markdown export
weft canvas boards --json
weft canvas show --board default --json
weft canvas export-md --board default

# Remote ACP (acp.remote.v1) engines, nodes, enrollment, risk & RE2 scrub
weft remote engines --no-daemon --json
weft remote nodes --json
weft remote enroll --name studio-worker --json
weft remote risk --engine agy-acp --remote --tool shell --json
weft remote scrub --text "Authorization: Bearer sk-ant-example123456" --json
weft remote revoke <node-id> --json

# Extended vault, canvas, research & AGY compliance health report
weft doctor --json
```

`weft doctor --json` verifies vault schema `015`, index counts, daemon status, `canvas_boards`, `canvas_nodes`, `research_watches`, `remote_acp_engines` (`6`), `agy_local_only_locked: true` and `remote_acp_nodes` with zero host home-path leaks.

## Connect an MCP client

With `weft` on the client process's PATH and the vault initialized, generate the block for your client. Merge the printed entry into that client's MCP configuration, then reload its servers.

```sh
weft mcp setup --client claude
weft mcp setup --client cursor
weft mcp setup --client codex
weft mcp setup --client agy
```

Claude Code, Cursor and AGY use this stdio JSON shape. Codex uses the TOML form below.

```json
{"mcpServers":{"weft":{"command":"weft","args":["mcp"]}}}
```

```toml
[mcp_servers.weft]
command = "weft"
args = ["mcp"]
```

For Streamable HTTP, start `weft up --addr 127.0.0.1:17788` and add `--http` to the setup command. The generator uses `http://127.0.0.1:17788/api/v1/mcp`. When using an ephemeral port, substitute the running Studio endpoint. Claude's generated block uses `type: "http"` and `url`, Cursor uses `url`, AGY uses `serverUrl`, and Codex emits `url` in the TOML table. Configure HTTP credentials separately for protected calls. [Setup implementation](../internal/mcpserver/setup.go)

## The twenty-two MCP tools and their input schemas

Weft MCP 2.0 uses JSON-RPC 2.0. The protocol default is `2024-11-05`. Initialization also recognizes `2025-03-26` and `2025-06-18`. Both transports share the exact same **22-tool whitelisted catalog** (covering Vault, Unified Search, Workspace Snapshot, Projects, Prototypes, Design Systems, Designer Playbook, Spatial Canvas, Tasks, Topics, Skills, Undo History, and Packs). All inputs are JSON objects. A bare field below is a string, `[]` means array of strings, `bool` means boolean, `num` means number, and `int` means integer. **Required fields are bold.** The advertised schema and invocation-level permission checks are distinct.

| Tool | Input properties | Call permission and result |
| --- | --- | --- |
| `weft_asset_get` | **`asset_id`** | Read. Inspect one asset's metadata, tags, summary, excerpt, and palette. Restricted assets are denied. |
| `weft_asset_compare` | **`asset_ids[]`**, `locale` | Read. Select 2–6 distinct assets in order. Returns an `asset-compare` card with bounded metadata. Missing, deleted or restricted assets fail the whole call. Locale accepts `zh-CN` (default) or `en`. Available in creator and full profiles. |
| `weft_canvas_manage` | **`action`**, `board_id`, `node_id`, `edge_id`, `kind`, `ref_id`, `title`, `body_md`, `x:num`, `y:num`, `w:num`, `h:num`, `color`, `source_node_id`, `target_node_id`, `label`, `style` | Read for `list_boards`/`get_board`/`export_markdown`; Write for `create_node`/`update_node`/`delete_node`/`create_edge`/`delete_edge`/`auto_layout`/`export_project`. Includes overlap & orphan diagnostics. |
| `weft_capture` | **`mode`**, `title`, `content`, `url`, `local_path`, `filename`, `language`, `tags[]`, `stage`, `auto_tag:bool` | Write. Modes are `file`, `base64`, `url`, `thought`, `snippet`. Base64 payloads are limited to 20 MiB decoded. `file` mode validates `local_path` against `--allow-ingest-dir` roots. |
| `weft_collection_manage` | **`action`**, `collection_id`, `name`, `kind`, `query_expr`, `asset_id` | Write. `create` (kind `folder` or `smart`), `delete`, `add_item`, `remove_item`. |
| `weft_design_system` | **`action`**, `design_system_id`, `name`, `asset_ids[]`, `design_md`, `locale` | Read for `list`/`get`/`export_md`; Write for `extract`/`create`. Manages portable `DESIGN.md` & `tokens.css` systems. |
| `weft_find` | `query`, `sort`, `limit:int` | Read. Sub-millisecond SOOTY query search over RAM bitset index (default 20, max 50). |
| `weft_history_undo` | **`action`**, `change_id`, `limit:int` | Read for `list`; Write for `undo`/`redo`. Enables safe self-recovery over undoable workspace mutations. |
| `weft_insights` | none | Read. Returns the cached O(1) Creator Insights snapshot. |
| `weft_pack_export` | `project_id`, `collection_id`, `include_private:bool` | Write, including default public export. Returns export summary; use `weft pack`/`weft share` CLI to save archives. |
| `weft_playbook_distill` | **`action`**, `inbox_id`, `asset_ids[]`, `prototype_id`, `screen_id`, `tag`, `query`, `save_as_build:bool`, `locale` | Read for `synthesize` preview (`save_as_build:false`); Write for `distill`, `approve`, `reverse_prompt`, or `synthesize` with `save_as_build:true`. |
| `weft_playbook_query` | **`target`**, `id`, `tag`, `category`, `query`, `include_private:bool` | Read (`patterns`/`prompts`/`taste`/`taste_md`/`taxonomy`/`inbox`/`render_prompt`). Private taste rules obey local-only boundary. |
| `weft_project_get` | `project_id` | Read. Inspect a Build/Realize/Monetize project and linked assets (omit ID to list). |
| `weft_project_manage` | **`action`**, `project_id`, `title`, `summary`, `stage`, `markdown_doc`, `append_md`, `edits[]`, `revision_id`, `asset_id`, `asset_ids[]`, `role`, `tags[]`, `cascade_assets:bool`, `sync_back:bool`, `reason` | Read for `list`/`get`/`list_revisions`; Write for `create`/`update`/`patch_doc`/`restore_revision`/`link_asset`/`unlink_asset`/`promote`/`sync_checklist`. |
| `weft_prototype_manage` | **`action`**, `prototype_id`, `project_id`, `screen_id`, `title`, `slug`, `artifact_kind`, `device_type`, `design_system_id`, `prompt`, `html`, `edits[]`, `revision_id`, `revision_no:int`, `from_revision_no:int`, `to_revision_no:int`, `selector`, `element_label`, `body`, `tweaks_state:object`, `creative_range`, `count:int`, `apply_queued_pins:bool` | Read for `list`/`get`/`observe`/`handoff`/`list_revisions`/`list_annotations`/`diff_revisions`; Write for `create`/`from_project`/`generate`/`add_screen`/`edit`/`autofix`/`restore_revision`/`variants`/`promote`/`critique`/`annotate`/`update_tweaks`/`sync_canvas`. |
| `weft_search` | `query`, `scope`, `tag`, `limit:int` | Read. Unified cross-entity search across assets, projects, prototypes, tasks, topics, digests, and tags. |
| `weft_skill_run` | **`slug`**, `prompt`, `query`, `asset_ids[]`, `project_id`, `apply:bool` | Read permission for proposal generation. `apply:true` requires write. |
| `weft_tag_list` | none | Read. Tags, groups, live counts, and untagged count. |
| `weft_tag_mutate` | `query`, `asset_ids[]`, `add_tags[]`, `remove_tags[]`, `stage`, `rename_from`, `rename_to`, `dry_run:bool` | Preview with read permission when `dry_run` is omitted or true; `dry_run:false` requires write. |
| `weft_task_manage` | **`action`**, `task_id`, `title`, `description_md`, `status`, `priority`, `project_id`, `topic_id`, `assignee_kind`, `assignee_agent_id`, `tags[]`, `asset_ids[]` | Read for `list`/`get`; Write for `create`/`update`/`delete`. |
| `weft_topic_manage` | **`action`**, `topic_id`, `name`, `description`, `summary`, `kind`, `status`, `project_id`, `tags[]`, `limit:int` | Read for `list`/`get`/`list_digests`; Write for `create`/`update`/`add_module`. |
| `weft_workspace_snapshot` | `project_id`, `prototype_id`, `screen_id`, `canvas_board_id` | Read. Live situational-awareness snapshot of active focus, recent projects, prototypes (critique & open pins), open tasks, canvas boards, and untagged inbox. |

**File ingest directories.** `weft_capture` with `mode: "file"` validates `local_path` against `--allow-ingest-dir <dir>` roots and the [format list](../internal/vault/format/format.go), including camera negatives, artwork, films, sound, documents, spreadsheets, fonts, models, source code and archives. Folder import and watch use the same list, skip hidden and lock files, and report up to ten skipped extensions in `skipped_types`. Manual uploads can also keep unknown files. MCP asset reads include `original_name` and can return a bounded picture when available. HTTP MCP runs without configured filesystem ingest roots by default. [Published schemas and gates](../internal/mcpserver/tools.go) · [Adapter](../internal/httpapi/mcp.go) · [Golden tool names](../internal/mcpserver/testdata/tools.golden)

| Transport | Read calls and previews | Protected calls |
| --- | --- | --- |
| Stdio or `mcp call` | Allowed by default on an initialized local vault. | Start with `--allow-write`. Without it the tool returns `MCP_WRITE_DISABLED`. |
| `POST /api/v1/mcp` on token-protected loopback HTTP | Accepted without a token after Host/Origin checks. Includes initialization, listing, resources, prompts and read-permission tool calls. | Present `X-Weft-Token` or a valid `weft_session` cookie. Unauthenticated mutations receive HTTP 403. |

HTTP returns JSON for requests and 202 for accepted notifications. The protocol engine under `internal/mcpserver` has no `net/http` dependency. `GET /api/v1/mcp/status` reports the endpoint, tools, resources, prompts and recent calls. [Transport handler](../internal/httpapi/mcp.go) · [Protocol dispatch](../internal/mcpserver/server.go)

### Resources and prompts

`resources/list` advertises `weft://insights`, `weft://tags`, `weft://playbook/taste`, `weft://playbook/taxonomy`, and available `weft://project/<id>`, `weft://smart-folder/<id>`, `weft://design-system/<id>`, and `weft://prototype/<id>` entries. `resources/read` also accepts `weft://asset/<id>`, subject to the restricted-asset check. Prompt names are `skill/<slug>`. Use `prompts/list` and `prompts/get` to discover and read enabled skill prompts.

### Approve a change and undo it

1. Run `weft skill run auto-tagger --query '-has:tag' --json`. Read `mode`, `response_markdown` and each proposal's `before_text`, `after_text` and `patch_payload`. With no available provider, the mode is `offline_fallback`. With a successful provider response it is `live_llm`.
2. Approve the selected proposal in Studio, or send `POST /api/v1/agent/runs/{id}:apply-proposal` with its `proposal_id`. For batch tags/stage, `POST /api/v1/changes:preview` returns a matched count and up to 20 before/after sample items. Supply explicit approved `asset_ids` to `POST /api/v1/changes:apply` to keep a changing query from selecting new items.
3. Inspect `GET /api/v1/changes`. For logged asset mutations (including `actor="engine:<slug>"` automation writes), `POST /api/v1/changes:undo` accepts `{"change_id":"…"}` or `{}` for the latest available entry. The log keeps 20 changes. Project document edits, summary proposals and Smart Folder creation have separate apply paths and do not produce batch undo IDs.

For a one-shot MCP tag preview:

```sh
weft mcp call weft_tag_mutate --args '{"query":"stage:spark","add_tags":["review"],"dry_run":true}' --json
```

[Skill engine](../internal/skills/skills.go) · [Batch and undo handlers](../internal/httpapi/projects_changes.go) · [AI capability](../openspec/specs/ai-skills-and-mcp/spec.md)
