import { useI18nStore, type StudioLocale } from '../../i18n'
import { encodePathSegment, request } from '../client'
import type { AssetDTO } from '../types.gen'

const BASE = '/api/v1'

export type ResearchTargetKind = 'topic' | 'asset'
export type ResearchSchedule = 'manual' | '6h' | 'daily' | 'weekly'
export type ResearchWatchStatus = 'idle' | 'running' | 'succeeded' | 'failed'

export interface ResearchSourceDTO {
  url: string
  title: string
  excerpt: string
  status?: 'ok' | 'error' | 'offline' | string
  error?: string
}

export interface ResearchWatchDTO {
  id: string
  target_kind: ResearchTargetKind
  target_id: string
  name: string
  urls: string[]
  keywords: string[]
  prompt: string
  schedule: ResearchSchedule
  agent_id?: string
  enabled: boolean
  last_run_at?: string
  next_run_at?: string
  last_status: ResearchWatchStatus
  last_error?: string
  unread_count: number
  created_at: string
  updated_at: string
}

export interface ResearchDigestDTO {
  id: string
  watch_id: string
  target_kind: ResearchTargetKind
  target_id: string
  title: string
  summary_md: string
  diff_highlights: string[]
  sources: ResearchSourceDTO[]
  attached_asset_ids: string[]
  provider_mode: string
  duration_ms: number
  read_at?: string
  created_at: string
}

export interface ListResearchWatchesParams {
  target_kind?: ResearchTargetKind
  target_id?: string
}

export interface ListResearchDigestsParams {
  watch_id?: string
  target_kind?: ResearchTargetKind
  target_id?: string
  unread_only?: boolean
  limit?: number
}

export interface CreateResearchWatchRequest {
  target_kind: ResearchTargetKind
  target_id: string
  name: string
  urls: string[]
  keywords?: string[]
  prompt?: string
  schedule?: ResearchSchedule
  agent_id?: string
  enabled?: boolean
}

export interface UpdateResearchWatchRequest {
  name?: string
  urls?: string[]
  keywords?: string[]
  prompt?: string
  schedule?: ResearchSchedule
  agent_id?: string
  enabled?: boolean
}

export interface RunResearchWatchRequest {
  force?: boolean
  locale?: StudioLocale
}

export interface RunResearchWatchResponse {
  watch: ResearchWatchDTO
  digest: ResearchDigestDTO
  attached_assets: AssetDTO[]
}

export interface ListResearchWatchesResponse {
  watches: ResearchWatchDTO[]
  items: ResearchWatchDTO[]
}

export interface ListResearchDigestsResponse {
  digests: ResearchDigestDTO[]
  items: ResearchDigestDTO[]
  unread_total: number
}

export interface MarkResearchDigestReadResponse {
  digest: ResearchDigestDTO
  watch?: ResearchWatchDTO
}

export const researchQueryKeys = {
  watchesAll: ['researchWatches'] as const,
  watches: (params?: ListResearchWatchesParams) => ['researchWatches', params ?? {}] as const,
  digestsAll: ['researchDigests'] as const,
  digests: (params?: ListResearchDigestsParams) => ['researchDigests', params ?? {}] as const,
}

export async function listResearchWatches(
  params?: ListResearchWatchesParams,
  signal?: AbortSignal,
): Promise<ListResearchWatchesResponse> {
  const sp = new URLSearchParams()
  if (params?.target_kind) sp.set('target_kind', params.target_kind)
  if (params?.target_id) sp.set('target_id', params.target_id)
  const qs = sp.toString()
  const res = await request<Partial<ListResearchWatchesResponse>>(
    `${BASE}/research/watches${qs ? `?${qs}` : ''}`,
    { signal },
  )
  const list = res.watches ?? res.items ?? []
  return { watches: list, items: list }
}

export function createResearchWatch(body: CreateResearchWatchRequest): Promise<ResearchWatchDTO> {
  return request<ResearchWatchDTO>(`${BASE}/research/watches`, { method: 'POST', body })
}

export function updateResearchWatch(
  id: string,
  body: UpdateResearchWatchRequest,
): Promise<ResearchWatchDTO> {
  return request<ResearchWatchDTO>(`${BASE}/research/watches/${encodePathSegment(id)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteResearchWatch(id: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/research/watches/${encodePathSegment(id)}`, {
    method: 'DELETE',
  })
}

export function runResearchWatch(
  id: string,
  body: RunResearchWatchRequest = { force: true },
): Promise<RunResearchWatchResponse> {
  const locale = body.locale ?? useI18nStore.getState().locale
  return request<RunResearchWatchResponse>(
    `${BASE}/research/watches/${encodePathSegment(id)}:run`,
    {
      method: 'POST',
      body: { force: true, ...body, locale },
      headers: { 'Accept-Language': locale },
    },
  )
}

export async function listResearchDigests(
  params?: ListResearchDigestsParams,
  signal?: AbortSignal,
): Promise<ListResearchDigestsResponse> {
  const sp = new URLSearchParams()
  if (params?.watch_id) sp.set('watch_id', params.watch_id)
  if (params?.target_kind) sp.set('target_kind', params.target_kind)
  if (params?.target_id) sp.set('target_id', params.target_id)
  if (params?.unread_only) sp.set('unread_only', 'true')
  if (params?.limit) sp.set('limit', String(params.limit))
  const qs = sp.toString()
  const res = await request<Partial<ListResearchDigestsResponse>>(
    `${BASE}/research/digests${qs ? `?${qs}` : ''}`,
    { signal },
  )
  const list = res.digests ?? res.items ?? []
  return {
    digests: list,
    items: list,
    unread_total: typeof res.unread_total === 'number' ? res.unread_total : list.filter((d) => !d.read_at).length,
  }
}

export function markResearchDigestRead(id: string): Promise<MarkResearchDigestReadResponse> {
  return request<MarkResearchDigestReadResponse>(
    `${BASE}/research/digests/${encodePathSegment(id)}:mark-read`,
    { method: 'POST', body: {} },
  )
}
