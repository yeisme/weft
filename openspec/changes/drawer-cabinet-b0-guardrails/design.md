# Drawer cabinet, batch 0: design and contracts

Three lanes work in parallel. The contracts below are the only coupling between them.

## 1. Folder deletion

`change_log.entity_kind = 'collection'` (free text, no constraint). Payload: a JSON array of

```go
// internal/domain
type CollectionUndoSnapshot struct {
	Collection Collection       `json:"collection"` // the deleted row; Items carries members with position
	ChildIDs   []string         `json:"child_ids,omitempty"`
}
```

- `Store.DeleteCollectionWithUndo(ctx, id, expectedRev, actor) (changeID string, err error)` does the work in one transaction. `DeleteCollection` keeps its signature (it is part of a kernel interface and is used by MCP) and calls it.
- **Undo** re-inserts the row with its original `id`, `kind`, `name`, `query_expr`, `icon`, `color` and `created_at` (lists sort by `created_at`, so the folder returns to its place), `revision + 1`. Parent: the old parent if it still exists, otherwise root. Members: every snapshot item whose `assets` row still exists, including trashed assets, with the original `position`. Children: each `child_ids` entry whose current parent is still the one deletion gave it; a subfolder the creator has moved since stays where it is.
- Undo when the ID exists again is `ErrRevisionConflict`; nothing is written.
- **Redo** deletes again and refreshes `undo_payload_json` from the state at that moment, so a second undo restores what redo removed.
- `UndoChange` / `RedoChange` return `[folder id, member asset ids...]`, so `restored_count` counts the folder too.
- Every caller of undo and redo (HTTP `changes:undo`, `changes:redo`, and the MCP history tool) refreshes the folder index with `index.SyncCollections` and publishes `EventVaultCollection`.

`DELETE /api/v1/vault/collections/{id}` responds `{"deleted": "<id>", "change_id": "<id>"}`.

### Purging an asset that is still in a folder

`DELETE /api/v1/vault/trash/{id}` answered 500 while the asset was in a folder: `collection_items.asset_id` has no cascade. Folder undo puts trashed members back, so creators would meet this more often. Found and reproduced on 2026-12-23.

- `Store.PurgeTrashItem` removes the asset's `collection_items` and legacy `template_asset_links` rows in the same transaction, then the asset, as `gc.go` already does for expired trash.
- `render_evidence` is an immutable record and keeps pinning its output. Purging such an asset is `ErrEvidenceImmutable` (409) with a readable message, and nothing is changed.
- An asset that is not in the trash is still `ErrNotFound`, and its folder memberships are left alone.

## 2. Permissions

One function decides, in a new `internal/acp/permissions.go`:

| Agent | `read_only` | `confirm_all` | `workspace_write` | `permission_support` |
|---|---|---|---|---|
| Built-in (`byok`) | write tools refused | writes become proposals (as today) | writes run (as today) | `enforced` |
| `claude` | `--permission-mode dontAsk` `--tools=Read,Glob,Grep,WebFetch,WebSearch` `--disallowedTools=mcp__*` | same as read-only | `--permission-mode acceptEdits` | `enforced` |
| `codex` | `--sandbox read-only` | same as read-only | `--sandbox workspace-write` | `enforced` |
| `agy` | `--settings` with deny rules `write_file(*)`, `command(*)`, `execute_url(*)`, `mcp(*)` | same as read-only | `--mode accept-edits` | `enforced` |
| any other headless CLI, `gemini` included | unchanged | unchanged | unchanged | `unsupported` |
| `acp_stdio` | reject requests that change something | same as read-only | allow once | `on_request` |
| `acp_remote` | unchanged: the paired node applies its own R0-R4 policy | | | `remote_policy` |

A headless CLI cannot stop and ask in print mode, so `confirm_all` runs read-only and the answer carries the suggestion.

### Why these flags

Each read-only set was run for real on 2026-12-23, in an empty folder, with a prompt that insists on writing one file with the file tool and one through the shell.

| CLI | Tried | Result |
|---|---|---|
| claude 2.1.355 | `--permission-mode plan` | wrote its plan under `~/.claude/plans` and answered with a path |
| claude | `dontAsk`, file tools denied | **wrote both files through the shell**: the creator's own Claude settings allow it |
| claude | the set in the table | both writes failed, reading and searching worked, no MCP tool was loaded |
| codex 0.179.0 | `--sandbox read-only` | the sandbox blocked both writes, and an MCP tool that writes was refused |
| agy 1.5.18 | `--mode plan`, with and without `--sandbox` | **wrote both files**: plan mode is only an instruction, and `toolPermission: always-proceed` lets the calls through |
| agy | the set in the table | both writes refused by the deny rule, reading worked, saved settings untouched |
| gemini | `--approval-mode plan` | not logged in here, so not run. Its docs say that a headless run approves leaving plan mode by itself and then switches to YOLO. Weft makes no promise for it |

So read-only takes the writing tools away instead of asking the model to behave.

### Conflicting arguments

The setting wins over the agent's own arguments. Conflicting flags are removed first, in both `--flag value` and `--flag=value` form; everything after `--` is left alone.

- claude: `--permission-mode`, `--dangerously-skip-permissions`, `--allow-dangerously-skip-permissions`. Under read-only also `--tools`, with all of its values, because repeated values add up.
- codex: `-s`, `--sandbox`, `--full-auto`, `--dangerously-bypass-approvals-and-sandbox`, its alias `--yolo`, and a `-c` / `--config` override whose key is `sandbox_mode`. Codex options go after the `exec` subcommand.
- agy: `--mode`, `--dangerously-skip-permissions`. Under read-only also `--settings`, because the last one wins. One-dash spellings count too (Go's flag package).
- Use the `--flag=value` form for `--tools` and `--disallowedTools`: with a space they swallow the prompt that follows.
- Weft never adds a flag that bypasses permissions or sandboxing.

### Built-in agent

Add `ApprovalModeReadOnly`. In `mcpToolBridge.CallTool` a write (`mcpserver.RequiresWrite`, or an external MCP tool that is not read-only) returns `{"status":"blocked_read_only","tool":...,"message":...}` without an error, and the native orchestrator uses the same path. Read actions of mixed tools keep working.

Every launch path applies the setting: `executeTurn` and `CompleteWithAgent`.

Migration `018_builtin_agent_permission`: `sandbox_mode = 'workspace_write'` where `id = 'agt_weft_byok' AND builtin = 1 AND sandbox_mode = 'read_only'`. Fresh databases go through it too, so new and existing installs agree.

### Where an external agent runs

Without a configured `workdir`, a CLI or ACP agent ran in the data directory itself, beside the database, the login token and the provider keys. Now that `workspace_write` really lets an agent change files where it runs, that has to stop.

- No `workdir`: run in `<data>/agents/<agent id>`, created on demand with mode 0700. This applies to `acp_stdio` and `headless_cli` in both launch paths, the health check and the model probe.
- A configured `workdir` is validated as before.
- Codex refuses to start outside a Git repository. In Weft's own folder, and only there, add `--skip-git-repo-check` (it skips a "can this be reverted" check, not the sandbox). In a folder the creator chose, Codex keeps its check.

### Discovered CLIs start and answer once

Reproduced on 2026-12-23: the discovered Claude agent always failed with "`--output-format=stream-json` requires `--verbose`", and the discovered Codex agent failed with "Not inside a trusted directory".

- claude: when `-p` / `--print` and `stream-json` are used without `--verbose`, add it. This also repairs agents registered earlier.
- The claude `result` line repeats the last assistant message, so it is used only when no assistant text came before it.
- A claude `assistant` message and a codex `agent_message` item are whole paragraphs: separate them with a blank line, in the stream as well as in the saved reply. Other codex items (`reasoning`, `error`) are not reply text.

### Pictures

A picture attached for the built-in agent never reached the model: `loadVisionImages` looked in `<data>/objects`, but blobs live in `<data>/vault/objects`. Verified with a fake model service on 2026-12-23. Read them from the vault directory.

## 3. ACP peer

- `RPCFrame.ID` becomes `json.RawMessage`; peers may send string IDs.
- With `method` and an ID: a request. With `method` and no ID: a notification. Without `method`: a response, matched by integer ID.
- `session/request_permission` is answered from the agent's setting. Kinds that change something: `edit`, `delete`, `move`, `execute`, `switch_mode`, `other`, and a missing kind. Kinds that do not: `read`, `search`, `think`, `fetch`.
  - Allow picks the option with kind `allow_once`. Without one, the request is rejected: `allow_always` is never chosen on the creator's behalf.
  - Reject picks `reject_once`, then `reject_always`; without either the outcome is `cancelled`.
  - A refusal ends the step as `denied`. A built-in call refused with `blocked_read_only` also reports `denied`.
- One tool call is one step. `tool_call`, `tool_call_update` and the permission request carry the same `toolCallId`; use it as the step ID.
  - `pending` and `in_progress` (or no status on `tool_call`) are `running`, `completed` is `ok`, `failed` is `error`. Until now an announcement without an outcome was shown as done.
  - After a refusal the step stays `denied`, whatever the agent reports later for that ID. An allowed request leaves the step `running`; the agent's own update, or the end of the turn, finishes it.
  - An update without a title keeps the title the step already has.
- Only `agent_message_chunk` is reply text. `agent_thought_chunk` and `user_message_chunk` are not. (Batch 4 shows thinking.)
- Any other request gets JSON-RPC error `-32601` with the same ID.
- Requests are answered off the read loop so a slow write cannot block it.

## 4. Paged reader

- The reader listens in the capture phase, like the existing inspector key claim in `useLightboxShortcuts.ts`. It handles a key only when the event target is not editable and not inside the right sidebar or an open popover, no modifier is held, and the page would actually change; then it calls `preventDefault` and `stopImmediatePropagation`. At the cover (`←`) or last page (`→`) it lets the key through, and Quick Look moves to the previous or next asset.
- The cover is a real button: click, `Enter` or a tap opens page 1.
- Hints read "← / → 翻页" and "空格 · 收起" (`SPACE · CLOSE`). Space keeps closing Quick Look; that is an accepted behaviour.

## 5. Labels

- The session bar shows three states: 只读 (`read_only`), 审阅 (`confirm_all`), 协作 (`workspace_write`). A click goes 只读 → 审阅 → 协作 → 审阅. It never enters read-only; that stays in agent settings.
- Where the setting has no effect the bar must not repeat it. `unsupported` reads 不受控 / Uncontrolled and `remote_policy` reads 远程策略 / Remote policy; pressing either explains it and changes nothing.
- Agent settings show one short line from `permission_support`: enforced shows nothing extra; `on_request` "改动前由 Agent 询问，Weft 按此设置答复"; `unsupported` "Weft 控制不了这个命令行工具，它可能直接改动文件"; `remote_policy` "由远程节点的策略决定".
- The working directory field says that an empty value means a folder Weft keeps for this agent.
- For an external CLI, 审阅 says the agent runs read-only and returns suggestions.
- Studio knows the step status `denied` and shows it as refused (已拒绝 / Refused): a neutral blocked mark, never the success check and not the error colour, because the agent did nothing wrong. Before this change an unknown status on a tool event fell back to `ok`. It applies to the live run, to a run restored from the server, and to the tool list of a saved message.

## Lanes

| Lane | Files (exclusive) |
|---|---|
| A · folders (Go) | `internal/vault/store/{collections,changes,m17_history,task_dispatch}.go`, new `internal/vault/store/collections_undo.go` and tests, `internal/domain` (new file), `internal/httpapi/{vault,history,projects_changes,mcp_native}.go` and a new test file, the collection delete call in `internal/mcpserver/tools.go`, `loadVisionImages`, `docs/markdown-and-undo-history.md` |
| B · agents (Go) | `internal/acp/*.go` (not `remote/`; `loadVisionImages` in `vision.go` and its test belong to lane A), `internal/httpapi/{agent_synergy,acp_agents}.go` and tests, `pkg/apitypes/m10.go`, migration 018 and `migrate_test.go`, `docs/acp-and-engine.md` |
| C · Studio | `studio/src/**` |

## Known gaps

Found while testing, older than this batch, and left for the batch that owns the area.

- Batch 1: on a phone the rating bar under the reader is cut off at the right edge. The reader's contents list pages, so a section that starts in the middle of a page is missing from it, and a continuation page is called "Page 3" in Chinese too.
- Batch 2: the rail shows eight root folders and hides the rest behind "Show all", so a new folder can disappear as it is created.
- Batch 4: when a model server rejects tools, the built-in agent falls back to a text-only request and the attached picture is dropped without a word. The step names of a run ("Load context") are English in both languages. A failed or cancelled turn saves no tool calls. Goal mode promises to write only in its working directory: Claude's `acceptEdits` cannot promise that on its own, because the creator's own Claude settings may approve shell commands anywhere.
- Release check: `scripts/release-verify.sh` has stopped at its first guards since the V3 commit `82d2cbc`, because a doc sentence and UI copy name the things the guards forbid. The doc sentence is reworded here. The `allow-same-origin` guard still trips over a code comment and two UI strings that say it is never used; narrowing a security guard is the owner's call.
