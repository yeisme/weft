# Tasks, topics, modules and cross-entity tags

Weft `v1.2.0` (M12) adds durable tasks (`/tasks`), structured topic/module workspaces (`/topics`) and cross-entity `#tag` navigation backed by SQLite Migration `007_m12_tasks_topics_deploy`. Every planning entity integrates directly with Build Markdown blueprints, `@` mentions and the local ACP/BYOK Agent runtime.

## 1. Data model (Migration `007`)

Migration `007_m12_tasks_topics_deploy.{up,down}.sql` adds three planning tables alongside `deployments`:

| Table | Core columns & constraints |
| --- | --- |
| `topics` | `id`, `slug UNIQUE`, `name`, `description`, `color`, `icon`, `status CHECK('active','paused','archived')`, `cover_asset_id REFERENCES assets(id) ON DELETE SET NULL`, `tags_json`, `sort_order`, `created_at`, `updated_at` |
| `topic_modules` | `id`, `topic_id REFERENCES topics(id) ON DELETE CASCADE`, `project_id REFERENCES creator_projects(id) ON DELETE SET NULL`, `name`, `summary`, `kind CHECK('design','code','content','release','research')`, `status CHECK('todo','active','done')`, `sort_order`, `asset_ids_json`, `tags_json`, `created_at`, `updated_at` |
| `creator_tasks` | `id`, `title`, `description_md`, `status CHECK('todo','in_progress','review','done')`, `priority CHECK('p0','p1','p2','p3')`, `due_at`, `topic_id REFERENCES topics(id) ON DELETE SET NULL`, `module_id REFERENCES topic_modules(id) ON DELETE SET NULL`, `project_id REFERENCES creator_projects(id) ON DELETE SET NULL`, `asset_ids_json`, `tags_json`, `assignee_kind CHECK('user','agent')`, `assignee_agent_id`, `source_md_line`, `sort_order`, `created_at`, `updated_at` |

Loading the starter workspace via `POST /api/v1/vault/starter:seed?locale=zh-CN|en` seeds 2 topics, 6 modules and 6 tasks (including one task assigned to `weft-byok` and checklist items linked to starter blueprints) so `/tasks` and `/topics` are immediately usable on first launch.

## 2. Task Center (`/tasks`)

Open **Tasks** from the left rail (or press `⌘P` and jump to `/tasks`) to manage work across three views via `SegmentedPill`:

- **Kanban:** Four drag-and-drop columns (`todo`, `in_progress`, `review`, `done`) displaying localized priority labels (`P0`–`P3`), parent topic/module pill, due date, tags and assignee (`User` vs `Agent`).
- **List:** Compact tabular view filterable by priority, topic, assignee (`All` / `Mine` / `Agent`) and tags.
- **Today Focus:** High-priority and due-soon tasks distilled into one execution queue.

Clicking any task opens `TaskDetailModal` to edit its Markdown description (with `@` mention autocomplete), linked assets, topic/module assignment, tags and jump link back to the originating Build project when synced from Markdown.

### Two-way Build checklist sync

Every Build blueprint checklist (`- [ ]` / `- [x]`) can synchronize bidirectionally with `/tasks`:

1. Click **Sync Tasks** in the Build header, or call `POST /api/v1/projects/{id}:sync-tasks`.
2. The server scans `- [ ]` and `- [x]` lines in `creator_projects.markdown_doc`, idempotently creating or updating `creator_tasks` rows carrying `project_id` and `source_md_line`.
3. Repeated calls return `{synced, created, updated, items}` without duplicating tasks, and task completion changes in `/tasks` reconcile cleanly back to the project checklist.

### One-click Agent task dispatch

When a task has `assignee_kind: "agent"` (for example `assignee_agent_id: "weft-byok"` or an enabled local `claude` / `codex` / `agy` agent):

1. Click **Dispatch Agent** on the task card (or call `POST /api/v1/tasks/{id}:run-agent`).
2. Weft bundles the task title, Markdown description, attached assets and parent topic/module context into an `acp.Manager` session.
3. Live chunks stream into the right Agent drawer over SSE (`agent.chunk`, `agent.status`), the response returns `{task, session_id, message_markdown, provider_mode}`, and `todo`/`in_progress` tasks move automatically to `review`.
4. Any suggested tag, stage or blueprint edits follow Weft's **Approve-Before-Apply** workflow—nothing writes to SQLite silently.

## 3. Topics and Modules (`/topics`)

Open **Topics** (`/topics`) to organize larger multi-asset initiatives into Bento cards:

- **Topic grid (`TopicBentoCard`):** Displays cover image or color dot, description, module completion progress bar, open/total task ratio and tag pills.
- **Module workspace (`TopicModuleWorkspace`):** Click any topic to open its structured module grid grouped by kind (`design`, `code`, `content`, `release`, `research`). Each module card surfaces:
  - attached vault asset thumbnails
  - inline checkable module tasks (toggleable directly inside the module)
  - a one-click jump to its linked Build project
  - tags and quick actions to add module tasks or attach assets

## 4. Cross-entity `#tags` and `@` mentions

Tags and inline mentions bridge Library, Build, Tasks and Topics:

- **Cross-entity tag drawer:** Clicking any `#tag` in `/tags` opens `TagPreviewDrawer` with `Assets`, `Tasks` and `Topics & Modules` segments powered by `GET /api/v1/tags/{key}/entities`.
- **Readable `@[Title](weft://...)` links:** Inside Build (`LiveMarkdownEditor`) or `AssetInspector` notes, type `@` to search across Assets, Tasks, Topics, Modules and Tags and insert readable links (`@[Title](weft://task/<id>)`, `@[Title](weft://topic/<id>)`, `@[Title](weft://module/<id>)`, `@[Title](weft://asset/<id>)`) or `#tag` chips. Clicking rendered task/topic/module chips navigates straight to `/tasks?task=<id>` or `/topics?topic=<id>&module=<id>`.

## 5. HTTP, SSE and CLI reference

| Surface | Behavior |
| --- | --- |
| `GET/POST /api/v1/topics`, `GET/PATCH/DELETE /api/v1/topics/{id}` | Manage topics; `TopicDTO` embeds `modules`, `open_task_count` and `total_task_count`. |
| `POST /api/v1/topics/{id}/modules`, `PATCH/DELETE /api/v1/modules/{id}` | Manage modules under a topic (`kind`: `design`, `code`, `content`, `release`, `research`). |
| `GET/POST /api/v1/tasks` | List/filter (`status`, `priority`, `topic_id`, `module_id`, `project_id`, `assignee_kind`, `tag`) and create tasks. |
| `PATCH/DELETE /api/v1/tasks/{id}` | Update status, priority, assignee, links or delete a task. |
| `POST /api/v1/tasks/{id}:run-agent` | Dispatch task context to `acp.Manager` and move active tasks to `review`. |
| `POST /api/v1/projects/{id}:sync-tasks` | Idempotent 2-way sync between project Markdown checklists and `creator_tasks`. |
| `GET /api/v1/tags/{key}/entities` | Return `{tag, assets, tasks, topics, modules}` for a normalized tag key. |
| SSE `creator.task`, `creator.topic` | Sequenced EventHub updates on `GET /api/v1/events` refreshing Studio caches automatically. |
| `weft task list` | Inspect tasks from the terminal against the running daemon or local vault. |

See also: [Creator workflow and Studio craft](creator-workflow.md) · [ACP agents and dynamic engine](acp-and-engine.md) · [Tasks and topics spec](../openspec/specs/tasks-and-topics/spec.md)
