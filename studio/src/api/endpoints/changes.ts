import { request } from '../client'
import type {
  ChangesApplyResponse,
  ChangesPreviewRequest,
  ChangesPreviewResponse,
  ChangesUndoResponse,
  ListChangesResponse,
} from '../types.gen'

export function listChanges(limit = 20, signal?: AbortSignal): Promise<ListChangesResponse> {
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
