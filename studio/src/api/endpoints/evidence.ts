import { request } from '../client'
import type {
  EvidenceSummaryItemDTO,
  EvidenceSummaryResponse,
  ListEvidenceResponse,
  QAStatus,
  RecordEvidenceRequest,
  RenderEvidenceDTO,
} from '../types.gen'

const BASE = '/api/v1/vault/evidence'

export interface ListEvidenceParams {
  asset_id?: string
  solution_ref?: string
  role?: string
  locale?: string
  qa?: QAStatus | string
  canonical?: boolean
  limit?: number
}

export async function listEvidence(
  params?: ListEvidenceParams,
  signal?: AbortSignal,
): Promise<ListEvidenceResponse> {
  const sp = new URLSearchParams()
  if (params?.asset_id) sp.set('asset_id', params.asset_id)
  if (params?.solution_ref) sp.set('solution_ref', params.solution_ref)
  if (params?.role) sp.set('role', params.role)
  if (params?.locale) sp.set('locale', params.locale)
  if (params?.qa) sp.set('qa', params.qa)
  if (params?.canonical !== undefined) sp.set('canonical', String(params.canonical))
  if (params?.limit !== undefined && params.limit > 0) sp.set('limit', String(params.limit))
  const qs = sp.toString()

  const res = await request<{ items?: RenderEvidenceDTO[] | null }>(
    `${BASE}${qs ? `?${qs}` : ''}`,
    { signal },
  )
  return {
    items: Array.isArray(res?.items) ? res.items : [],
  }
}

/**
 * Append-only render evidence creation (`POST /api/v1/vault/evidence`).
 * Recorded evidence is strictly immutable: no update or delete endpoints exist.
 */
export function recordEvidence(
  body: RecordEvidenceRequest,
  idempotencyKey?: string,
  signal?: AbortSignal,
): Promise<RenderEvidenceDTO> {
  return request<RenderEvidenceDTO>(BASE, {
    method: 'POST',
    body,
    idempotencyKey,
    signal,
  })
}

export async function getEvidenceSummary(
  repoId?: string,
  signal?: AbortSignal,
): Promise<EvidenceSummaryResponse> {
  const sp = new URLSearchParams()
  if (repoId) sp.set('repo_id', repoId)
  const qs = sp.toString()
  const res = await request<{ items?: EvidenceSummaryItemDTO[] | null }>(
    `${BASE}/summary${qs ? `?${qs}` : ''}`,
    { signal },
  )
  return {
    items: Array.isArray(res?.items) ? res.items : [],
  }
}
