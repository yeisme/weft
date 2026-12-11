import { encodePathSegment, request } from '../client'
import type { TagGroupDTO, TagItemDTO, TagMetaDTO } from '../types.gen'

export interface TagPreviewAssetDTO {
  id: string
  title: string
  media_kind: string
  mime_type?: string
  thumb_url?: string
  palette?: string[]
}

export interface TagWithPreviewDTO extends TagItemDTO {
  preview_assets?: TagPreviewAssetDTO[]
  palette?: string[]
}

export interface TagsWithPreviewResponse {
  items: TagWithPreviewDTO[]
  groups: TagGroupDTO[]
  untagged_count: number
}

export function listTags(signal?: AbortSignal): Promise<TagsWithPreviewResponse> {
  return request<TagsWithPreviewResponse>('/api/v1/tags', { signal })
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

// --- M19 Lane C: AI auto-classify & semantic group management -------------------

export interface TagGroupSuggestionDTO {
  id: string
  name: string
  name_zh: string
  color: string
  tag_keys: string[]
  existing_group_id?: string
  existing_name?: string
  reason?: string
  tag_count: number
  asset_count: number
  source?: 'heuristic' | 'llm'
}

export interface TagMergeSuggestionDTO {
  id: string
  target: string
  sources: string[]
  /** case | plural | separator | prefix | synonym */
  kind: string
  reason: string
  affected: number
}

export interface AssetTagSuggestionDTO {
  id: string
  asset_id: string
  title: string
  tags: string[]
  reason?: string
  source?: 'heuristic' | 'llm'
}

export interface TagClassifySummaryDTO {
  total_tags: number
  total_groups: number
  grouped_tags: number
  ungrouped_tags: number
  tagged_assets: number
  untagged_assets: number
  analyzed_assets: number
  merge_candidates: number
  proposed_groups: number
  proposed_merges: number
  proposed_asset_tags: number
  proposed_tag_entries: number
  locale: string
  mode: 'offline_fallback' | 'live_llm'
  provider?: string
  duration_ms?: number
  notes?: string[]
}

export interface TagAutoClassifyResponse {
  proposed_groups: TagGroupSuggestionDTO[]
  proposed_merges: TagMergeSuggestionDTO[]
  proposed_asset_tags: AssetTagSuggestionDTO[]
  summary: TagClassifySummaryDTO
}

export interface TagAutoClassifyRequest {
  locale?: 'zh-CN' | 'en'
  skip_llm?: boolean
  max_untagged?: number
  include_tagged?: boolean
 }

export interface TagApplyClassifyRequest {
  groups?: { name: string; color?: string; tag_keys: string[] }[]
  merges?: { sources: string[]; target: string }[]
  asset_tags?: { asset_id: string; tags: string[] }[]
}

export interface TagApplyClassifyResponse {
  applied: {
    groups: number
    group_tags: number
    merges: number
    asset_tags: number
    tagged_assets: number
  }
  groups: { group_id: string; name: string; color: string; created: boolean; tags: number }[]
  merges: { target: string; sources: string[]; affected: number; change_id?: string }[]
  change_id?: string
  change_ids: string[]
  warnings: string[]
}

/** Inspect the tag graph and return deterministic (+ optional LLM) proposals. Never throws on provider errors. */
export function autoClassifyTags(
  req: TagAutoClassifyRequest = {},
  signal?: AbortSignal,
): Promise<TagAutoClassifyResponse> {
  return request<TagAutoClassifyResponse>('/api/v1/tags:auto-classify', {
    method: 'POST',
    body: req,
    signal,
  })
}

/** Apply the user-selected subset of proposals. Every undoable mutation records a change log entry. */
export function applyTagClassify(
  req: TagApplyClassifyRequest,
): Promise<TagApplyClassifyResponse> {
  return request<TagApplyClassifyResponse>('/api/v1/tags:apply-classify', {
    method: 'POST',
    body: req,
  })
}
