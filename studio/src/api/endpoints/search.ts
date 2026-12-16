import { request } from '../client'

const BASE = '/api/v1/search'

export type SearchScope =
  | 'all'
  | 'assets'
  | 'tasks'
  | 'topics'
  | 'projects'
  | 'prototypes'
  | 'digests'
  | 'tags'

export type SearchEntityKind =
  | 'asset'
  | 'task'
  | 'topic'
  | 'project'
  | 'prototype'
  | 'digest'
  | 'tag'

export interface SearchCountsDTO {
  assets: number
  tasks: number
  topics: number
  projects: number
  prototypes: number
  digests: number
  tags: number
}

export interface SearchHitDTO {
  entity_kind: SearchEntityKind | string
  id: string
  title: string
  snippet: string
  matched_terms?: string[]
  meta?: Record<string, unknown>
  route: string
}

export interface SearchResponseDTO {
  query: string
  scope: SearchScope | string
  total: number
  counts: SearchCountsDTO
  hits: SearchHitDTO[]
}

export interface GlobalSearchParams {
  q?: string
  scope?: SearchScope
  stage?: string
  media_kind?: string
  source?: string
  min_rating?: number
  color?: string
  tag?: string
  limit?: number
}

export const searchQueryKeys = {
  all: ['globalSearch'] as const,
  query: (params: GlobalSearchParams) => ['globalSearch', params] as const,
}

export function normalizeSearchEntityKind(raw: string): SearchEntityKind {
  switch (raw.toLowerCase()) {
    case 'asset':
    case 'assets':
      return 'asset'
    case 'task':
    case 'tasks':
      return 'task'
    case 'topic':
    case 'topics':
      return 'topic'
    case 'project':
    case 'projects':
      return 'project'
    case 'prototype':
    case 'prototypes':
      return 'prototype'
    case 'digest':
    case 'digests':
    case 'research_digest':
      return 'digest'
    case 'tag':
    case 'tags':
      return 'tag'
    default:
      return 'asset'
  }
}

export async function globalSearch(
  params: GlobalSearchParams,
  signal?: AbortSignal,
): Promise<SearchResponseDTO> {
  const sp = new URLSearchParams()
  if (params.q?.trim()) sp.set('q', params.q.trim())
  if (params.scope) sp.set('scope', params.scope)
  if (params.stage) sp.set('stage', params.stage)
  if (params.media_kind) sp.set('media_kind', params.media_kind)
  if (params.source) sp.set('source', params.source)
  if (params.min_rating && params.min_rating > 0) {
    sp.set('min_rating', String(params.min_rating))
  }
  if (params.color) sp.set('color', params.color)
  if (params.tag) sp.set('tag', params.tag)
  if (params.limit !== undefined) sp.set('limit', String(params.limit))

  const qs = sp.toString()
  const raw = await request<Partial<SearchResponseDTO>>(`${BASE}${qs ? `?${qs}` : ''}`, {
    signal,
  })
  const counts: SearchCountsDTO = {
    assets: raw.counts?.assets ?? 0,
    tasks: raw.counts?.tasks ?? 0,
    topics: raw.counts?.topics ?? 0,
    projects: raw.counts?.projects ?? 0,
    prototypes: raw.counts?.prototypes ?? 0,
    digests: raw.counts?.digests ?? 0,
    tags: raw.counts?.tags ?? 0,
  }
  const hits = Array.isArray(raw.hits) ? raw.hits : []
  const computedTotal =
    counts.assets +
    counts.tasks +
    counts.topics +
    counts.projects +
    counts.prototypes +
    counts.digests +
    counts.tags
  return {
    query: raw.query ?? params.q ?? '',
    scope: raw.scope ?? params.scope ?? 'all',
    total: raw.total ?? Math.max(computedTotal, hits.length),
    counts,
    hits,
  }
}
