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

Open **Tasks** from the side bar or with `⌘K`. The side bar then shows today, what is under way and each topic. The **View** menu switches between five ways to look at the same tasks; each works with the same four states, `todo`, `in_progress`, `review` and `done`.

- **Board** gives populated columns more space. Empty columns still accept drops and quick entry. Expand them individually. Phones show one column and four status selectors with counts.
- **Lanes** group by priority, topic, project or assignee (user or Agent). Create in a cell or drag between lanes to change its group and status together. Switching topics clears incompatible modules. Changing projects detaches the old checklist line.
- **Timeline** puts tasks under the day they are due. **List** is the same without days. Rescheduling a completed item keeps it completed.
- **Canvas** arranges tasks alongside other objects. If the task saves but its card fails to mount, retry the card from the same browser tab without creating another task.

Choose priority and date ordering or switch to manual ordering for drag insertion and keyboard-accessible move controls. Undo restores the last board move when the task revision is still current. Batch edit changes status, priority or assignee on selected tasks. Failed items remain selected. Optional work-in-progress limits warn when the full column exceeds its limit, even with filters active. They never block a move.

Studio remembers the view, filters other than search text, grouping, density, sort mode, expanded columns, collapsed lanes and limits locally per workspace or device. Manual positions are stored in the vault. A view specified in the URL takes precedence when opening Tasks.

Select a task to see it in **Details** on the right. What you change there is kept at once, and `⌘Z` takes it back; there is nothing to save. The text is shown as it reads, with its links and its boxes to tick, and a click beside a link writes on. If something could not be kept, the words stay and the panel offers to try again. Lock **Agent** to keep chatting while selecting a task or tag, then use the reference action to attach it to the draft.

### Two-way Build checklist sync

Every Build blueprint checklist (`- [ ]` / `- [x]`) can synchronize bidirectionally with `/tasks`:

1. Click **Sync Tasks** in the Build header, or call `POST /api/v1/projects/{id}:sync-tasks`.
2. The server scans `- [ ]` and `- [x]` lines in `creator_projects.markdown_doc`, idempotently creating or updating `creator_tasks` rows carrying `project_id` and `source_md_line`.
3. Repeated calls return `{synced, created, updated, items}` without duplicating tasks, and task completion changes in `/tasks` reconcile cleanly back to the project checklist.

### Dispatch and review

1. Choose **Dispatch Agent**, review the instruction and attached objects, then confirm the Agent and model.
2. Weft records the task, session and run together before execution. Follow its steps in the conversation above the box. The asynchronous receipt confirms admission only.
3. A successful latest run moves an unchanged task from `todo` or `in_progress` to `review`. Edits made during the run take precedence. A failed or cancelled run leaves the status alone.
4. What Agents did for a task stands at the foot of its details. A press opens the conversation, and a run that failed or was stopped can be asked for again. Review proposed changes separately and mark the task done when satisfied.

## 3. Topics and Modules (`/topics`)

Open **Topics** (`/topics`) to keep larger undertakings together:

- **All topics (`TopicCard`, `TopicsKanbanView`):** a wall, or columns by how far a topic is. Each has its picture, its name and one line: how many of its parts are done, how many tasks are open, and whether there is news.
- **Module workspace (`TopicModuleWorkspace`):** Opening a topic shows its parts by kind (`design`, `code`, `content`, `release`, `research`). Each has:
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
| `GET /api/v1/tasks/{id}` | Read a task and its linked `agent_runs`, newest first. |
| `POST /api/v1/tasks/{id}:move` | Send `status`, `expected_updated_at`, optional group changes and `before_id`. Omit the anchor to append. A stale revision returns HTTP 412. |
| `PATCH/DELETE /api/v1/tasks/{id}` | Update status, priority, assignee, links or delete a task. |
| `POST /api/v1/tasks/{id}:run-agent` | Start a linked run with optional `provider_id`, `model`, `workspace_context` and `prompt_override`. |
| `POST /api/v1/projects/{id}:sync-tasks` | Idempotent 2-way sync between project Markdown checklists and `creator_tasks`. |
| `GET /api/v1/tags/{key}/entities` | Return `{tag, assets, tasks, topics, modules}` for a normalized tag key. |
| SSE `creator.task`, `creator.topic` | Sequenced EventHub updates on `GET /api/v1/events` refreshing Studio caches automatically. |
| `weft task list` | Inspect tasks from the terminal against the running daemon or local vault. |

See also: [Creator workflow and Studio craft](creator-workflow.md) · [ACP agents and dynamic engine](acp-and-engine.md) · [Tasks and topics spec](../openspec/specs/tasks-and-topics/spec.md)
