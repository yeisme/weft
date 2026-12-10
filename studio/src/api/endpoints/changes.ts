import { queryOptions } from '@tanstack/react-query'
import { encodePathSegment, request } from '../client'
import type {
  ChangesApplyResponse,
  ChangesPreviewRequest,
  ChangesPreviewResponse,
  ChangesUndoResponse,
  ListChangesResponse,
} from '../types.gen'

export interface ChangesRedoResponse {
  change_id: string
  restored_count: number
}

export interface TrashAssetDTO {
  id: string
  title: string
  media_kind: string
  stage: string
  thumb_url?: string
  tags: string[]
  deleted_at: string
  retention_days_left: number
}

export interface ListTrashResponse {
  items: TrashAssetDTO[]
  total: number
}

export interface RestoreTrashResponse {
  restored_ids: string[]
  restored_count: number
}

export interface ProjectRevisionDTO {
  id: string
  project_id: string
  title: string
  summary: string
  markdown_doc: string
  actor: string
  reason: string
  char_count: number
  created_at: string
}

export interface ListProjectRevisionsResponse {
  items: ProjectRevisionDTO[]
}

export interface ProjectBacklinkDTO {
  source_kind: 'project' | 'task' | 'topic' | 'canvas_node' | string
  source_id: string
  title: string
  excerpt: string
  route: string
  relation: 'mention' | 'wikilink' | 'shared_asset' | string
  updated_at?: string
}

export interface ProjectBacklinksResponse {
  project_id: string
  items: ProjectBacklinkDTO[]
  total: number
}

export const historyQueryKeys = {
  changes: ['changes'] as const,
  trash: ['vault', 'trash'] as const,
  revisions: (projectId: string) => ['projectRevisions', projectId] as const,
  backlinks: (projectId: string) => ['projectBacklinks', projectId] as const,
}

export function listChanges(limit = 40, signal?: AbortSignal): Promise<ListChangesResponse> {
  return request<ListChangesResponse>(`/api/v1/changes?limit=${limit}`, { signal })
}

export function previewChanges(body: ChangesPreviewRequest): Promise<ChangesPreviewResponse> {
  return request<ChangesPreviewResponse>('/api/v1/changes:preview', {
    method: 'POST',
    body,
  })
}

export function applyChanges(body: ChangesPreviewRequest): Promise<ChangesApplyResponse> {
  return request<ChangesApplyResponse>('/api/v1/changes:apply', {
    method: 'POST',
    body,
  })
}

export function undoChange(changeId?: string): Promise<ChangesUndoResponse> {
  return request<ChangesUndoResponse>('/api/v1/changes:undo', {
    method: 'POST',
    body: changeId ? { change_id: changeId } : {},
  })
}

export function redoChange(changeId?: string): Promise<ChangesRedoResponse> {
  return request<ChangesRedoResponse>('/api/v1/changes:redo', {
    method: 'POST',
    body: changeId ? { change_id: changeId } : {},
  })
}

export const trashQuery = queryOptions({
  queryKey: historyQueryKeys.trash,
  queryFn: ({ signal }) => request<ListTrashResponse>('/api/v1/vault/trash', { signal }),
  staleTime: 10_000,
})

export function listTrash(signal?: AbortSignal): Promise<ListTrashResponse> {
  return request<ListTrashResponse>('/api/v1/vault/trash', { signal })
}

export function restoreTrash(assetIds: string[]): Promise<RestoreTrashResponse> {
  return request<RestoreTrashResponse>('/api/v1/vault/trash:restore', {
    method: 'POST',
    body: { asset_ids: assetIds },
  })
}

export function purgeTrashItem(assetId: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`/api/v1/vault/trash/${encodePathSegment(assetId)}`, {
    method: 'DELETE',
  })
}

export function listProjectRevisions(
  projectId: string,
  signal?: AbortSignal,
): Promise<ListProjectRevisionsResponse> {
  return request<ListProjectRevisionsResponse>(
    `/api/v1/projects/${encodePathSegment(projectId)}/revisions`,
    { signal },
  )
}

export function restoreProjectRevision(
  projectId: string,
  revisionId: string,
): Promise<{ restored: boolean; revision_id: string }> {
  return request<{ restored: boolean; revision_id: string }>(
    `/api/v1/projects/${encodePathSegment(projectId)}/revisions/${encodePathSegment(revisionId)}:restore`,
    { method: 'POST', body: {} },
  )
}

export function getProjectBacklinks(
  projectId: string,
  signal?: AbortSignal,
): Promise<ProjectBacklinksResponse> {
  return request<ProjectBacklinksResponse>(
    `/api/v1/projects/${encodePathSegment(projectId)}/backlinks`,
    { signal },
  )
}
