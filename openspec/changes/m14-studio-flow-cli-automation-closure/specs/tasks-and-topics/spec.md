## ADDED Requirements

### Requirement: Direct Topic-to-Canvas jump with auto-hydration and `creator.task` automation closure

`TopicModuleWorkspace` and `TopicBentoCard` (including its macOS right-click `ContextMenu`) SHALL expose an **Open in Spatial Canvas** action navigating to `/tasks?board=topic:<topic.id>`, where `TasksPage` automatically calls `POST /api/v1/canvas/boards/topic:<topic.id>:hydrate-topic` when the Topic board is empty.

Task mutations emitting `creator.task` SHALL be handled by `internal/engine/` (supporting the disabled-by-default `high-priority-task-agent` template and deduplicated `create_task` automation actions).

#### Scenario: Jump from a Topic workspace directly into its Spatial Canvas board

- **WHEN** a creator clicks **Open in Spatial Canvas** in `TopicModuleWorkspace` or right-clicks a card in `TopicsPage`
- **THEN** Studio navigates to `/tasks?board=topic:<topic.id>` and renders the Topic's frame, modules, tasks, linked assets and digests on its dedicated Spatial Canvas board
