import { queryOptions } from '@tanstack/react-query'
import { encodePathSegment, request } from '../client'
import type { AssetDTO } from '../types.gen'

/** A folder a trashed thing goes back into. `live` is false while that folder is in the trash itself. */
export interface TrashPlaceDTO { id: string; path: string; live: boolean }

export interface TrashAssetDTO {
  id: string
  title: string
  media_kind: string
  stage: string
  thumb_url?: string
  tags: string[]
  deleted_at: string
  /** Missing when nothing clears the trash on its own. */
  retention_days_left?: number
  from: TrashPlaceDTO[]
  /** The whole asset as it was. Its addresses work while it lies here. */
  asset: AssetDTO
}

export interface TrashFolderDTO {
  id: string
  kind: string
  name: string
  icon?: string
  color?: string
  note?: string
  parent_path?: string
  deleted_at: string
  /** Filed in it or below, and still in the library. */
  item_count: number
  /** What went into the trash with it, at any depth. */
  asset_count: number
  folder_count: number
  preview_urls: string[]
  retention_days_left?: number
}

export interface ListTrashResponse {
  items: TrashAssetDTO[]
  folders: TrashFolderDTO[]
  total: number
  next_cursor?: string
  /** With `in`: the folder that is shown, and those above it from the entry of the trash down. */
  folder?: TrashFolderDTO
  trail?: { id: string; name: string }[]
  entry_count: number
  asset_count: number
  folder_count: number
  frees_bytes: number
  auto_clear_days: number
}

export interface TrashRequest {
  asset_ids?: string[]
  folder_ids?: string[]
  /** Also what lies in these folders and in no other one. */
  with_assets?: boolean
  keep_subfolders?: boolean
}
export interface TrashResponse { change_id?: string; asset_ids: string[]; folder_ids: string[]; kept_assets: number }

export interface RestoreTrashRequest { asset_ids?: string[]; folder_ids?: string[]; all?: boolean; into?: string }
export interface RestoreTrashResponse { restored_ids: string[]; restored_count: number; restored_folder_ids: string[]; change_id?: string }

export interface EmptyTrashRequest { asset_ids?: string[]; folder_ids?: string[]; all?: boolean; before?: string }
export interface EmptyTrashResponse {
  asset_count: number
  folder_count: number
  freed_bytes: number
  kept: { id: string; title: string; reason: string }[]
}

export type AutoClearDays = 0 | 7 | 30 | 90

const BASE = '/api/v1/vault/trash'

export const trashQueryKeys = {
  all: ['vault', 'trash'] as const,
  pages: (inside?: string) => ['vault', 'trash', 'pages', inside ?? ''] as const,
}

export function listTrash(params: { in?: string; limit?: number; cursor?: string } = {}, signal?: AbortSignal): Promise<ListTrashResponse> {
  const sp = new URLSearchParams()
  if (params.in) sp.set('in', params.in)
  if (params.limit) sp.set('limit', String(params.limit))
  if (params.cursor) sp.set('cursor', params.cursor)
  const qs = sp.toString()
  return request<ListTrashResponse>(qs ? `${BASE}?${qs}` : BASE, { signal })
}

/** The newest entry and the numbers of the whole trash. */
export const trashQuery = queryOptions({
  queryKey: trashQueryKeys.all,
  queryFn: ({ signal }) => listTrash({ limit: 1 }, signal),
  staleTime: 10_000,
})

export const putInTrash = (body: TrashRequest) => request<TrashResponse>(BASE, { method: 'POST', body })
export const restoreTrash = (body: RestoreTrashRequest) => request<RestoreTrashResponse>(`${BASE}:restore`, { method: 'POST', body })
export const emptyTrash = (body: EmptyTrashRequest) => request<EmptyTrashResponse>(`${BASE}:empty`, { method: 'POST', body })
export const setTrashSettings = (days: AutoClearDays) =>
  request<{ auto_clear_days: number }>(`${BASE}/settings`, { method: 'PUT', body: { auto_clear_days: days } })
export const getTrashedAsset = (id: string, signal?: AbortSignal) =>
  request<AssetDTO>(`/api/v1/vault/assets/${encodePathSegment(id)}?trashed=1`, { signal })
