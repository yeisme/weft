## MODIFIED Requirements

### Requirement: Task Center CRUD, filtering, CLI and views

The daemon SHALL expose `GET/POST /api/v1/tasks` (supporting `status`, `priority`, `topic_id`, `module_id`, `project_id`, `assignee_kind` and `tag` query filters) and `PATCH/DELETE /api/v1/tasks/{id}`, broadcasting `creator.task` over SSE on every mutation. The CLI SHALL expose `weft task list`. Studio `/tasks` (`TasksPage`) SHALL default to the **Spatial Canvas** view (see `spatial-canvas`) with a 1-click `SegmentedPill` switch to **Compact Checklist** (retiring fixed 4-column Kanban columns) supporting inline quick-add, checkbox toggle, priority/topic/assignee metadata, `TaskDetailModal` (with `@` mentions and zero raw snake_case enums) and one-click Agent dispatch.

#### Scenario: Toggle between Spatial Canvas and Compact Checklist on `/tasks`

- **WHEN** a creator navigates to `/tasks` and switches `SegmentedPill` from **Spatial Canvas** to **Compact Checklist**
- **THEN** both views read and mutate the same durable `creator_tasks` store and support inline creation, completion and Agent dispatch

## ADDED Requirements

### Requirement: Integrated Topic research watches and card context menus

`TopicsPage` and `TopicModuleWorkspace` SHALL embed `ResearchWatchPanel` and `ResearchWatchModal` (see `scheduled-research`) so creators can attach recurring URL/keyword/prompt watches directly to a topic, trigger manual runs, inspect diff digests and attach captured Vault assets. Topic cards on `TopicsPage` and tag cards on `TagsPage` SHALL support native right-click `ContextMenu` actions.

#### Scenario: Open a Topic workspace and inspect its scheduled research watch

- **WHEN** a creator opens a seeded Topic in `/topics`
- **THEN** `TopicModuleWorkspace` displays the topic's modules alongside `ResearchWatchPanel` showing active watches, unread digest badges and a 1-click **Run Now** button
