## RENAMED Requirements

- FROM: `### Requirement: One-click Agent task dispatch`
- TO: `### Requirement: Confirmation-first Agent task dispatch`

## MODIFIED Requirements

### Requirement: Task Center CRUD, filtering, automation closure, CLI and Spatial Canvas / Compact Checklist views

The daemon SHALL expose `GET/POST /api/v1/tasks` (supporting `status`, `priority`, `topic_id`, `module_id`, `project_id`, `assignee_kind` and `tag` query filters) and `PATCH/DELETE /api/v1/tasks/{id}`, broadcasting `creator.task` over SSE on every mutation (also consumed by `internal/engine/` for `creator.task` automation rules and `create_task` follow-up actions). The CLI SHALL expose `weft task list`. Studio `/tasks` (`TasksPage`) SHALL default to multi-board **Spatial Canvas** (see `spatial-canvas`) with a 1-click `SegmentedPill` toggle to **Compact Checklist** (retiring fixed 4-column Kanban), supporting inline quick-add, checkbox completion, priority/topic/assignee metadata, `TaskDetailModal` (with `@` mentions and zero raw snake_case enums) and staged Agent dispatch.

#### Scenario: Create, transition and delete a task

- **WHEN** a client creates a `todo` task via `POST /api/v1/tasks`, updates it via `PATCH /api/v1/tasks/{id}` to `in_progress` and `p0`, and deletes it via `DELETE /api/v1/tasks/{id}`
- **THEN** each state change persists in SQLite, broadcasts `creator.task` over SSE and removes the task cleanly on delete

### Requirement: Confirmation-first Agent task dispatch

Task actions in the canvas, checklist and detail view SHALL stage a DispatchConfirmBar showing the task title, priority, topic context, editable prompt, Agent choice and removable asset pills in the visible composer. The client SHALL call `POST /api/v1/tasks/{id}:run-agent` only upon confirmation, carrying `prompt_override`, `agent_id`, `asset_ids`, `locale` and `async: true`. The server SHALL assemble the confirmed context, use the assigned Agent (default `weft-byok`) and identify the session in the response. The synchronous action SHALL remain available to existing callers. A dispatched todo or in-progress task advances to review and broadcasts `creator.task`. Proposed vault changes require approval.

#### Scenario: Cancel an edited dispatch

- **WHEN** the creator stages a task, edits its prompt and presses Esc
- **THEN** the draft closes without a run-agent request, new session or task state change

#### Scenario: Confirm once from the active composer

- **WHEN** the creator adjusts attachments and presses Enter or clicks Confirm dispatch
- **THEN** Studio sends one request with the edited values and opens the returned Agent session
- **AND** the bar appears in the drawer when the Agent tab is visible and in the floating composer otherwise
