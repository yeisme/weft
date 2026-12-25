import { request } from '../client'
import type { CollectionDTO } from '../types.gen'
import type { ListAssetsParams } from './vault'

const BASE = '/api/v1/vault'

export interface CollectionsChangedResponse { items: CollectionDTO[]; change_id?: string }

/** Puts folders, in this order, under a parent ('' is the top level) and in front of a sibling, or at the end. */
export const moveCollections = (body: { ids: string[]; parent_id: string; before_id?: string }) =>
  request<CollectionsChangedResponse>(`${BASE}/collections:move`, { method: 'POST', body })

/** Pins folders, or puts pinned ones in order. */
export const pinCollections = (body: { ids: string[]; pinned: boolean; before_id?: string }) =>
  request<CollectionsChangedResponse>(`${BASE}/collections:pin`, { method: 'POST', body })

export interface CountedDTO { value: string; count: number }
export interface PlaceShareDTO { value: string; count: number; size_bytes: number }

/** What lies in one place: the library, a folder, a smart folder or a search. */
export interface PlaceSummaryResponse {
  total: number
  size_bytes: number
  kinds: PlaceShareDTO[]
  formats: PlaceShareDTO[]
  tags: CountedDTO[]
  sites: CountedDTO[]
  colors: string[]
  untagged: number
  oldest_at?: string
  newest_at?: string
  changed_at?: string
  preview_asset_ids: string[]
}

export const placeQueryKeys = {
  all: ['placeSummary'] as const,
  one: (params: PlaceParams) => ['placeSummary', params] as const,
}
export type PlaceParams = Pick<ListAssetsParams, 'q' | 'collection_id'> & { deep?: boolean }

export function getPlaceSummary(params: PlaceParams, signal?: AbortSignal): Promise<PlaceSummaryResponse> {
  const sp = new URLSearchParams()
  if (params.q) sp.set('q', params.q)
  if (params.collection_id) sp.set('collection_id', params.collection_id)
  if (params.deep) sp.set('deep', '1')
  const qs = sp.toString()
  return request<PlaceSummaryResponse>(`${BASE}/summary${qs ? `?${qs}` : ''}`, { signal })
}
