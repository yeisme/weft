import { encodePathSegment, request } from '../client'
import type { TagGroupDTO, TagMetaDTO, TagsListResponse } from '../types.gen'

export function listTags(signal?: AbortSignal): Promise<TagsListResponse> {
  return request<TagsListResponse>('/api/v1/tags', { signal })
}

export function renameTag(
  from: string,
  to: string,
): Promise<{ affected: number; change_id?: string }> {
  return request<{ affected: number; change_id?: string }>('/api/v1/tags:rename', {
    method: 'POST',
    body: { from, to },
  })
}

export function mergeTags(
  sources: string[],
  target: string,
): Promise<{ affected: number; change_id?: string }> {
  return request<{ affected: number; change_id?: string }>('/api/v1/tags:merge', {
    method: 'POST',
    body: { sources, target },
  })
}

export function updateTagMeta(
  key: string,
  body: { group_id?: string; color?: string; pinned?: boolean },
): Promise<TagMetaDTO> {
  return request<TagMetaDTO>(`/api/v1/tags/${encodePathSegment(key)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteTag(
  key: string,
): Promise<{ deleted: string; affected: number; change_id?: string }> {
  return request<{ deleted: string; affected: number; change_id?: string }>(
    `/api/v1/tags/${encodePathSegment(key)}`,
    { method: 'DELETE' },
  )
}

export function createTagGroup(body: { name: string; color?: string }): Promise<TagGroupDTO> {
  return request<TagGroupDTO>('/api/v1/tag-groups', {
    method: 'POST',
    body,
  })
}

export function deleteTagGroup(id: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`/api/v1/tag-groups/${encodePathSegment(id)}`, {
    method: 'DELETE',
  })
}
