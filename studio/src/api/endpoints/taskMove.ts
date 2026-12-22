import { encodePathSegment, request } from '../client'
import type { TaskDTO, TaskStatus, UpdateTaskRequest } from './tasks'

export type TaskMove = Pick<UpdateTaskRequest,
  'priority' | 'topic_id' | 'module_id' | 'project_id' | 'assignee_kind' | 'assignee_agent_id'
> & { status: TaskStatus; before_id?: string; source_md_line?: number; expected_updated_at: string }

export function moveTask(id: string, body: TaskMove) {
  return request<TaskDTO>(`/api/v1/tasks/${encodePathSegment(id)}:move`, { method: 'POST', body })
}
