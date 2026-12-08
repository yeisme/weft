import { encodePathSegment, request } from '../client'

const BASE = '/api/v1'

export type TopicStatus = 'active' | 'paused' | 'archived'
export type ModuleKind = 'design' | 'code' | 'content' | 'release' | 'research'
export type ModuleStatus = 'todo' | 'active' | 'done'

export interface TopicModuleDTO {
  id: string
  topic_id: string
  project_id?: string
  name: string
  summary?: string
  kind: ModuleKind
  status: ModuleStatus
  sort_order: number
  asset_ids?: string[]
  tags?: string[]
  open_task_count?: number
  total_task_count?: number
  created_at: string
  updated_at: string
}

export interface TopicDTO {
  id: string
  slug: string
  name: string
  description?: string
  color?: string
  icon?: string
  status: TopicStatus
  cover_asset_id?: string
  cover_url?: string
  tags?: string[]
  sort_order: number
  modules?: TopicModuleDTO[]
  open_task_count?: number
  total_task_count?: number
  created_at: string
  updated_at: string
}

export interface CreateTopicRequest {
  name: string
  description?: string
  color?: string
  icon?: string
  status?: TopicStatus
  cover_asset_id?: string
  tags?: string[]
  sort_order?: number
}

export interface UpdateTopicRequest {
  name?: string
  description?: string
  color?: string
  icon?: string
  status?: TopicStatus
  cover_asset_id?: string
  tags?: string[]
  sort_order?: number
}

export interface CreateTopicModuleRequest {
  name: string
  summary?: string
  kind?: ModuleKind
  status?: ModuleStatus
  project_id?: string
  asset_ids?: string[]
  tags?: string[]
  sort_order?: number
}

export interface UpdateTopicModuleRequest {
  name?: string
  summary?: string
  kind?: ModuleKind
  status?: ModuleStatus
  project_id?: string
  asset_ids?: string[]
  tags?: string[]
  sort_order?: number
}

export const topicsQueryKeys = {
  all: ['topics'] as const,
  detail: (id: string) => ['topic', id] as const,
}

export function listTopics(signal?: AbortSignal): Promise<{ items: TopicDTO[] }> {
  return request<{ items: TopicDTO[] }>(`${BASE}/topics`, { signal })
}

export function getTopic(id: string, signal?: AbortSignal): Promise<TopicDTO> {
  return request<TopicDTO>(`${BASE}/topics/${encodePathSegment(id)}`, { signal })
}

export function createTopic(body: CreateTopicRequest): Promise<TopicDTO> {
  return request<TopicDTO>(`${BASE}/topics`, { method: 'POST', body })
}

export function updateTopic(id: string, body: UpdateTopicRequest): Promise<TopicDTO> {
  return request<TopicDTO>(`${BASE}/topics/${encodePathSegment(id)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteTopic(id: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/topics/${encodePathSegment(id)}`, {
    method: 'DELETE',
  })
}

export function createTopicModule(
  topicId: string,
  body: CreateTopicModuleRequest,
): Promise<TopicModuleDTO> {
  return request<TopicModuleDTO>(`${BASE}/topics/${encodePathSegment(topicId)}/modules`, {
    method: 'POST',
    body,
  })
}

export function updateTopicModule(
  moduleId: string,
  body: UpdateTopicModuleRequest,
): Promise<TopicModuleDTO> {
  return request<TopicModuleDTO>(`${BASE}/modules/${encodePathSegment(moduleId)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteTopicModule(moduleId: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/modules/${encodePathSegment(moduleId)}`, {
    method: 'DELETE',
  })
}
