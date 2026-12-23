# Drawer cabinet, batch 0: guardrails

## Why

Five defects lose data or ignore a setting the creator chose. Each was reproduced on 2026-12-22 against an isolated daemon built from `c489191`:

1. **Undoing a folder deletion returns an empty folder.** Studio recreates a folder with the same name. A folder with three assets and one subfolder came back with a new ID, no assets, and the subfolder left under the grandparent. `change_log` had no entry.
2. **`read_only` agents write.** The built-in agent ships as `read_only`; a prompt that asked for a fix moved a prototype screen from revision 2 to 3. External CLI and ACP agents never see the setting at all: only `confirm_all` is read, and only for the built-in agent (`internal/acp/manager.go`).
3. **An ACP permission request breaks the turn.** `readLoop` treats every frame with an ID as a response. A request that reuses the ID of the pending `session/prompt` ends the turn at once with an empty answer; any other ID is dropped and the turn hangs until its timeout.
4. **The paged reader does not respond as it says.** Clicking the cover does nothing, `→` opens the next asset instead of the next page, and "SPACE · READ" closes the window.
5. **An open document takes the arrow keys away from the Agent composer.** With a Markdown file open beside the sidebar, `←`/`→` in the composer turn pages and the caret does not move.

More defects turned up on 2026-12-23 while this batch was being built and tested with the real tools. They are fixed with it:

- Purging a trashed asset fails with 500 while a folder still holds it.
- An older dispatch of a task can rarely count as the newest one (its test failed about once in a hundred runs).
- The Claude Code and Codex agents that Weft discovers and offers to add never start with their default arguments.
- An external agent without a working directory runs beside the database, the login token and the provider keys.
- A picture attached for the built-in agent never reaches the model.
- An ACP agent's announcement of an edit is shown as done before it has asked for permission.

## What Changes

- Folder deletion records a snapshot in `change_log` and returns `change_id`. Undo restores the same folder: ID, position in the list, colour, members in order, and the subfolders that deletion had moved up. Dropping assets on a folder registers an undo that removes only what the drop added.
- Purging from the trash removes the asset's folder memberships with it.
- `sandbox_mode` is applied to every launch path, and an agent that Weft cannot control says so. The seeded built-in agent becomes `workspace_write`, which is how it has behaved until now.
- The ACP client separates requests, responses and notifications, answers permission requests from `sandbox_mode`, and returns "method not found" for anything it does not implement.
- The paged reader owns its arrow keys until the first or last page, ignores keys typed elsewhere, opens from its cover, and shows hints that match what the keys do.

## Capabilities

### Modified Capabilities

- `acp-and-dynamic-engine`: permission enforcement and peer requests.
- `audio-mobile-markdown-undo`: folder deletion and filing are reversible.
- `studio-craft-and-themes`: paged document keyboard contract, honest permission labels.

## Impact

- **Data:** migration `018_builtin_agent_permission` updates one seeded row. No table changes. (The plan reserved 018 for folder ordering; that becomes 019.)
- **API:** `DELETE /api/v1/vault/collections/{id}` adds `change_id`; the agent DTO adds `permission_support`. Nothing is removed.
- **Behaviour:** an agent left on `read_only` stops writing. That is what the label promised.
- **Not in this batch:** inline permission cards, plan and goal modes, move-versus-add semantics, the batch filing endpoint, and the new reading page.
