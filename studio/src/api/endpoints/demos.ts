import { encodePathSegment, request } from '../client'
import type {
  CreateTemplateDemoRequest,
  ListTemplateDemosResponse,
  MediaKind,
  SeedTemplateDemosResponse,
  TemplateDemoDTO,
  UpdateTemplateDemoRequest,
} from '../types.gen'

const BASE = '/api/v1/demos'

export interface ListTemplateDemosParams {
  repo_id?: string
  package?: string
  solution_id?: string
  featured_only?: boolean
  media_kind?: MediaKind | string
}

export function listTemplateDemos(
  params?: ListTemplateDemosParams,
  signal?: AbortSignal,
): Promise<ListTemplateDemosResponse> {
  const sp = new URLSearchParams()
  if (params?.repo_id) sp.set('repo_id', params.repo_id)
  if (params?.package) sp.set('package', params.package)
  if (params?.solution_id) sp.set('solution_id', params.solution_id)
  if (params?.featured_only !== undefined) {
    sp.set('featured_only', params.featured_only ? 'true' : 'false')
  }
  if (params?.media_kind) sp.set('media_kind', params.media_kind)
  const qs = sp.toString()
  return request<ListTemplateDemosResponse>(`${BASE}${qs ? `?${qs}` : ''}`, { signal })
}

export function createTemplateDemo(body: CreateTemplateDemoRequest): Promise<TemplateDemoDTO> {
  return request<TemplateDemoDTO>(BASE, {
    method: 'POST',
    body,
  })
}

export function updateTemplateDemo(
  demoId: string,
  body: UpdateTemplateDemoRequest,
): Promise<TemplateDemoDTO> {
  return request<TemplateDemoDTO>(`${BASE}/${encodePathSegment(demoId)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteTemplateDemo(demoId: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/${encodePathSegment(demoId)}`, {
    method: 'DELETE',
  })
}

export function seedOfficialDemos(): Promise<SeedTemplateDemosResponse> {
  return request<SeedTemplateDemosResponse>(`${BASE}:seed`, {
    method: 'POST',
    body: {},
  })
}
