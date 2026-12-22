import { useI18nStore, type StudioLocale } from '../../i18n'
import { encodePathSegment, request } from '../client'
import type { AssetDTO } from '../types.gen'
import type { AgentMessageDTO, AgentSessionDTO, WorkspaceContextDTO } from './acp'
import type { TopicDTO, TopicModuleDTO } from './topics'

const BASE = '/api/v1'

export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done'
export type TaskPriority = 'p0' | 'p1' | 'p2' | 'p3'
export type TaskAssigneeKind = 'user' | 'agent'

export interface TaskDTO {
  id: string
  title: string
  description_md?: string
  status: TaskStatus
  priority: TaskPriority
  due_at?: string
  topic_id?: string
  module_id?: string
  project_id?: string
  asset_ids?: string[]
  tags?: string[]
  assignee_kind: TaskAssigneeKind
  assignee_agent_id?: string
  source_md_line?: number
  sort_order: number
  created_at: string
  updated_at: string
}

export interface ListTasksParams {
  status?: TaskStatus | string
  priority?: TaskPriority | string
  topic_id?: string
  module_id?: string
  project_id?: string
  assignee_kind?: TaskAssigneeKind | string
  tag?: string
}

export interface CreateTaskRequest {
  title: string
  description_md?: string
  status?: TaskStatus
  priority?: TaskPriority
  due_at?: string
  topic_id?: string
  module_id?: string
  project_id?: string
  asset_ids?: string[]
  tags?: string[]
  assignee_kind?: TaskAssigneeKind
  assignee_agent_id?: string
  sort_order?: number
}

export interface UpdateTaskRequest {
  title?: string
  description_md?: string
  status?: TaskStatus
  priority?: TaskPriority
  due_at?: string
  topic_id?: string
  module_id?: string
  project_id?: string
  asset_ids?: string[]
  tags?: string[]
  assignee_kind?: TaskAssigneeKind
  assignee_agent_id?: string
  sort_order?: number
}

export interface RunTaskAgentRequest {
  workspace_context?: WorkspaceContextDTO
  provider_id?: string
  model?: string
  agent_id?: string
  prompt_override?: string
  asset_ids?: string[]
  async?: boolean
  prompt?: string
  locale?: StudioLocale
}

export interface RunTaskAgentResponse {
  task: TaskDTO
  session: AgentSessionDTO
  message?: AgentMessageDTO
  async?: boolean
  session_id?: string
  run_id?: string
  message_markdown?: string
  provider_mode?: string
}

export interface TagEntitiesResponse {
  tag: string
  assets?: AssetDTO[]
  tasks?: TaskDTO[]
  topics?: TopicDTO[]
  modules?: TopicModuleDTO[]
}

export const tasksQueryKeys = {
  all: ['tasks'] as const,
  list: (params?: ListTasksParams) => ['tasks', params ?? {}] as const,
  tagEntities: (key: string) => ['tagEntities', key] as const,
}

export function listTasks(
  params?: ListTasksParams,
  signal?: AbortSignal,
): Promise<{ items: TaskDTO[] }> {
  const sp = new URLSearchParams()
  if (params?.status) sp.set('status', params.status)
  if (params?.priority) sp.set('priority', params.priority)
  if (params?.topic_id) sp.set('topic_id', params.topic_id)
  if (params?.module_id) sp.set('module_id', params.module_id)
  if (params?.project_id) sp.set('project_id', params.project_id)
  if (params?.assignee_kind) sp.set('assignee_kind', params.assignee_kind)
  if (params?.tag) sp.set('tag', params.tag)
  const qs = sp.toString()
  return request<{ items: TaskDTO[] }>(`${BASE}/tasks${qs ? `?${qs}` : ''}`, { signal })
}

export interface TaskAgentRun {
  session_id: string
  run_id?: string
  agent_id: string
  agent_name?: string
  provider_id?: string
  model?: string
  status: string
  created_at: string
}

export function getTask(id: string, signal?: AbortSignal) {
  return request<TaskDTO & { agent_runs?: TaskAgentRun[] }>(`${BASE}/tasks/${encodePathSegment(id)}`, { signal })
}

export function createTask(body: CreateTaskRequest): Promise<TaskDTO> {
  return request<TaskDTO>(`${BASE}/tasks`, { method: 'POST', body })
}

export function updateTask(id: string, body: UpdateTaskRequest): Promise<TaskDTO> {
  return request<TaskDTO>(`${BASE}/tasks/${encodePathSegment(id)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteTask(id: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/tasks/${encodePathSegment(id)}`, {
    method: 'DELETE',
  })
}

export function runTaskWithAgent(
  id: string,
  body: RunTaskAgentRequest = {},
): Promise<RunTaskAgentResponse> {
  const locale = body.locale ?? useI18nStore.getState().locale
  return request<RunTaskAgentResponse>(`${BASE}/tasks/${encodePathSegment(id)}:run-agent`, {
    method: 'POST',
    body: { ...body, locale },
    headers: { 'Accept-Language': locale },
  })
}

export function getTagEntities(
  tagKey: string,
  signal?: AbortSignal,
): Promise<TagEntitiesResponse> {
  return request<TagEntitiesResponse>(`${BASE}/tags/${encodePathSegment(tagKey)}/entities`, {
    signal,
  })
}
