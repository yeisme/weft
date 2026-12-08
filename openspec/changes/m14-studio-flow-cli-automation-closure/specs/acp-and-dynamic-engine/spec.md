## MODIFIED Requirements

### Requirement: Event-driven dynamic automation rules with M13/M14 event closure and loop guards

The automation engine (`internal/engine/`) SHALL subscribe to `events.Hub` for `vault.asset`, `creator.tags`, `creator.project`, `research.digest`, `creator.task` and `canvas.updated` events, evaluate enabled `automation_rules` against the in-memory `index.Engine` / event payload, and execute `run_skill`, `run_agent`, `auto_translate`, `add_tags`, `add_canvas_node` or `create_task` actions:

- `add_canvas_node` SHALL create a `digest`, `task` or `asset` card on `board_id` (default `'default'`), deduplicated by `ref_id` so the same entity is never duplicated onto a board, and SHALL preview cleanly in `:test` dry-runs without mutating SQLite.
- `create_task` SHALL create a follow-up `CreatorTask`, deduplicated by title/source, and SHALL preview cleanly in `:test` dry-runs without mutating SQLite.
- Execution MUST preserve both loop safety guards: 30-second `(rule_id, entity_id)` deduplication and hard `MaxRecursionDepth <= 2` so `canvas.updated` / `creator.task` rules cannot loop infinitely.
- Built-in rule seeding SHALL include 5 **disabled-by-default** templates: the 3 M10 templates plus `research-digest-to-canvas` (`trigger_event: "research.digest"`, `action_kind: "add_canvas_node"`, `enabled: false`) and `high-priority-task-agent` (`trigger_event: "creator.task"`, `action_kind: "run_agent"`, `enabled: false`).
- Studio `AutomationRulesPanel` and `RuleCreateModal` SHALL expose localized labels and creation options for `research.digest`, `creator.task` and `canvas.updated` triggers and `add_canvas_node` / `create_task` actions with zero native `<select>`.

#### Scenario: Prevent recursion loops on `canvas.updated` while supporting `research.digest -> add_canvas_node`

- **WHEN** `research-digest-to-canvas` handles a `research.digest` event or a rule reacts to `canvas.updated`
- **THEN** `add_canvas_node` creates at most one node per `ref_id` on the target board, dry-run `:test` previews the planned action without database writes, and `MaxRecursionDepth <= 2` plus 30-second deduplication prevent cascading loops

## ADDED Requirements

### Requirement: Agent Session Switcher, Save-to-Canvas and direct `/canvas` & `/research` commands

`AgentThreadView` SHALL include `AgentSessionBar` (opaque popover session switcher, New Session, Delete Session) and a 1-click **Save to Canvas** button on every assistant message bubble that creates an undoable sticky `note` on board `default`. `FloatingAgentBar` SHALL support direct `/canvas` (immediate sticky note creation on `default` with toast + undo) and `/research` (opening `QuickCreateModal('url')` or prefilling a research prompt).

#### Scenario: Switch sessions and drop an AI note onto Spatial Canvas

- **WHEN** a creator switches sessions via `AgentSessionBar`, clicks **Save to Canvas** on an assistant message, or submits `/canvas Review grid rhythm` in `FloatingAgentBar`
- **THEN** the target note persists on board `default`, shows toast confirmation and registers a reversible undo action
