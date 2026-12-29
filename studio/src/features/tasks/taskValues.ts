import type { CreateTaskRequest, TaskAssigneeKind, TaskDTO, TaskPriority, TaskStatus } from '../../api/endpoints/tasks'

/** What can be said about a task beside its name and what it is about. */
export interface TaskValues {
  status: TaskStatus
  priority: TaskPriority
  due_at: string
  topic_id: string
  module_id: string
  assignee_kind: TaskAssigneeKind
  assignee_agent_id: string
  project_id: string
  tags: string[]
  asset_ids: string[]
}

export function taskValues(from: Partial<TaskDTO> | Partial<CreateTaskRequest> = {}): TaskValues {
  const agent = from.assignee_kind === 'agent'
  return {
    status: from.status ?? 'todo', priority: from.priority ?? 'p2', due_at: from.due_at ?? '', topic_id: from.topic_id ?? '', module_id: from.topic_id ? from.module_id ?? '' : '',
    assignee_kind: agent ? 'agent' : 'user', assignee_agent_id: agent ? from.assignee_agent_id || 'weft-byok' : '', project_id: from.project_id ?? '', tags: from.tags ?? [], asset_ids: from.asset_ids ?? [],
  }
}
