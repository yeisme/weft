# Tasks, topics and topic modules

## Purpose

Make creator tasks, topics and structured topic modules durable first-class entities in SQLite with 2-way Build blueprint checklist sync, one-click ACP/BYOK Agent execution and cross-entity navigation.

## Requirements

### Requirement: Persistent topics, modules and creator tasks (Migration 007)

Migration `007_m12_tasks_topics_deploy.{up,down}.sql` SHALL define three planning tables with foreign-key integrity and matching down-migration rollback:

- `topics(id, slug UNIQUE, name, description, color, icon, status, cover_asset_id, tags_json, sort_order, created_at, updated_at)` with `status IN ('active', 'paused', 'archived')` and `cover_asset_id REFERENCES assets(id) ON DELETE SET NULL`.
- `topic_modules(id, topic_id, project_id, name, summary, kind, status, sort_order, asset_ids_json, tags_json, created_at, updated_at)` with `topic_id REFERENCES topics(id) ON DELETE CASCADE`, `project_id REFERENCES creator_projects(id) ON DELETE SET NULL`, `kind IN ('design', 'code', 'content', 'release', 'research')` and `status IN ('todo', 'active', 'done')`.
- `creator_tasks(id, title, description_md, status, priority, due_at, topic_id, module_id, project_id, asset_ids_json, tags_json, assignee_kind, assignee_agent_id, source_md_line, sort_order, created_at, updated_at)` with `status IN ('todo', 'in_progress', 'review', 'done')`, `priority IN ('p0', 'p1', 'p2', 'p3')` and `assignee_kind IN ('user', 'agent')`.

#### Scenario: Seed a localized starter workspace with topics, modules and tasks

- **WHEN** a client calls `POST /api/v1/vault/starter:seed?locale=zh-CN` (or `en`) on an empty vault
- **THEN** `GET /api/v1/topics` returns at least 2 seeded topics containing at least 6 modules across them, including `open_task_count` and `total_task_count`
- **AND** `GET /api/v1/tasks` returns at least 6 seeded tasks, including at least one task assigned to the built-in `weft-byok` agent

### Requirement: Topics and modules HTTP API and Studio Bento workspace

The daemon SHALL expose `GET/POST /api/v1/topics`, `GET/PATCH/DELETE /api/v1/topics/{id}`, `POST /api/v1/topics/{id}/modules` and `PATCH/DELETE /api/v1/modules/{id}`, broadcasting `creator.topic` over `GET /api/v1/events` on mutations. `TopicDTO` SHALL include embedded `modules`, `open_task_count` and `total_task_count`. Studio `/topics` (`TopicsPage`) SHALL render a Bento topic grid (with native right-click `ContextMenu` including **Open in Spatial Canvas**) opening into `TopicModuleWorkspace`, where each module card displays its localized kind (`design`/`code`/`content`/`release`/`research`), attached asset thumbnails, inline checkable module tasks, linked Build project button and tags, alongside an **Open in Spatial Canvas** button navigating directly to `/tasks?board=topic:<topic.id>` (auto-hydrating via `:hydrate-topic`) and the embedded `ResearchWatchPanel` (see `scheduled-research`) for recurring URL/topic monitoring.

#### Scenario: Organize assets and tasks under a topic module and open its Spatial Canvas board

- **WHEN** a creator creates a topic with a `design` module and clicks **Open in Spatial Canvas** in `TopicModuleWorkspace` or the `TopicBentoCard` context menu
- **THEN** `GET /api/v1/topics/{id}` embeds that module and its task counts
- **AND** Studio navigates to `/tasks?board=topic:<id>` and auto-hydrates the Topic's dedicated Spatial Canvas board

### Requirement: Task Center CRUD, filtering, automation closure, CLI and Spatial Canvas / Compact Checklist views

The daemon SHALL expose `GET/POST /api/v1/tasks` (supporting `status`, `priority`, `topic_id`, `module_id`, `project_id`, `assignee_kind` and `tag` query filters) and `PATCH/DELETE /api/v1/tasks/{id}`, broadcasting `creator.task` over SSE on every mutation (also consumed by `internal/engine/` for `creator.task` automation rules and `create_task` follow-up actions). The CLI SHALL expose `weft task list`. Studio `/tasks` (`TasksPage`) SHALL default to multi-board **Spatial Canvas** (see `spatial-canvas`) with a 1-click `SegmentedPill` toggle to **Compact Checklist** (retiring fixed 4-column Kanban), supporting inline quick-add, checkbox completion, priority/topic/assignee metadata, `TaskDetailModal` (with `@` mentions and zero raw snake_case enums) and one-click Agent dispatch.

#### Scenario: Create, transition and delete a task

- **WHEN** a client creates a `todo` task via `POST /api/v1/tasks`, updates it via `PATCH /api/v1/tasks/{id}` to `in_progress` and `p0`, and deletes it via `DELETE /api/v1/tasks/{id}`
- **THEN** each state change persists in SQLite, broadcasts `creator.task` over SSE and removes the task cleanly on delete

### Requirement: Two-way Build Markdown checklist sync

`POST /api/v1/projects/{id}:sync-tasks` SHALL parse `- [ ]` and `- [x]` checklist lines in the project's `markdown_doc`, idempotently create or update linked `creator_tasks` recording `project_id` and `source_md_line`, and return `{synced, created, updated, items}`. Completing or reopening a synced task in `/tasks` SHALL stay reconcilable with its source project checklist without duplicating tasks on repeated sync calls.

#### Scenario: Sync unchecked and checked checklist lines from a Build blueprint

- **WHEN** a project `markdown_doc` contains `- [ ] Draft release note` and `- [x] Verify cover rights` and a client calls `POST /api/v1/projects/{id}:sync-tasks`
- **THEN** `creator_tasks` receives two linked records (`todo` and `done`) with `project_id` and `source_md_line > 0`
- **AND** calling `:sync-tasks` a second time without changes does not create duplicate task rows

### Requirement: One-click Agent task dispatch

`POST /api/v1/tasks/{id}:run-agent` SHALL assemble task context (title, description, linked assets, topic and module metadata) and dispatch it to `acp.Manager` using the task's `assignee_agent_id` (or `weft-byok` by default), returning `{task, session_id, message_markdown, provider_mode}` (with optional `run_id`). If the task was in `todo` or `in_progress`, dispatch SHALL advance its status to `review` and broadcast `creator.task`. All vault mutations proposed by the agent SHALL remain subject to Approve-Before-Apply review.

#### Scenario: Dispatch an agent-assigned task from `/tasks`

- **WHEN** a creator clicks **Dispatch Agent** on a `todo` task assigned to `weft-byok`
- **THEN** `POST /api/v1/tasks/{id}:run-agent` streams output into the right Agent drawer, returns `session_id` and `provider_mode`, and transitions the task to `review`

See also: [Tasks, topics and modules guide](../../../docs/tasks-and-topics.md) · [Spatial canvas and research watches](../../../docs/spatial-canvas-and-research.md) · [M14 design](../../changes/m14-studio-flow-cli-automation-closure/design.md) · [M13 design](../../changes/m13-spatial-canvas-remote-acp-research/design.md)
