# Tasks: drawer cabinet, batch 0

## A. Folders (Go)

- [x] A1 `CollectionUndoSnapshot`, `DeleteCollectionWithUndo`, undo and redo branches in `changes.go`
- [x] A2 `change_id` in the DELETE response; index refresh and event on undo and redo, HTTP and MCP
- [x] A3 Tests: contents and order, moved subfolder, missing parent, trashed member, smart folder, undo-redo-undo, ID conflict
- [x] A4 `docs/markdown-and-undo-history.md`
- [x] A5 Purge works while the asset is in a folder; render evidence answers 409
- [x] A6 Newest dispatch of a task is the last one written (`task_dispatch.go`), so its test stops failing at random
- [x] A7 Pictures reach the built-in agent's model; MCP folder deletion is recorded as `mcp`

## B. Agents (Go)

- [x] B1 `permissions.go`: flag mapping, conflict removal, `permission_support`
- [x] B2 `ApprovalModeReadOnly` in the tool bridge and the native orchestrator; both launch paths
- [x] B3 Peer requests: raw IDs, permission answers, `-32601`, timeline chunk
- [x] B4 Migration 018 and DTO field
- [x] B5 Tests, including a fake peer that reuses the prompt ID and one with string IDs
- [x] B6 `docs/acp-and-engine.md`
- [x] B7 Read-only by taking the writing tools away: new flags for `claude` and `agy`, `gemini` no longer claimed
- [x] B8 A folder of its own for agents without a `workdir`
- [x] B9 Discovered CLIs start; no repeated answer, separate paragraphs
- [x] B10 One step per ACP tool call; thoughts are not reply text

## C. Studio

- [x] C1 Folder delete undo through `change_id`; one helper for both call sites
- [x] C2 Undo for assets dropped on a folder (rail and folder page)
- [x] C3 Reader keys, cover and hints
- [x] C4 Session bar states and `permission_support` line, both locales
- [x] C5 Tests
- [x] C6 Refused steps, shared step status parser
- [x] C7 Uncontrolled and remote labels in the session bar, working directory hint

## D. Acceptance

- [x] D1 Full Go and Studio gates in the primary tree
- [x] D2 The reproduction scripts pass against a rebuilt daemon
- [x] D2b The three real CLIs, started by Weft as read-only, change nothing; Claude and Codex write when allowed
- [x] D3 Browser check: reader, composer caret, folder undo; five themes, 1440 and 390, reduced motion
- [x] D4 CHANGELOG, README and CLI docs
- [x] D5 `scripts/release-verify.sh`: all 40 checks pass, run from a copy that skips the old `allow-same-origin` false alarm (see Known gaps in design.md)
