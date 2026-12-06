import { request } from '../client'
import type { OverviewAnalyticsResponse } from '../types.gen'

const BASE = '/api/v1'

export function getOverviewAnalytics(
  repoId?: string,
  signal?: AbortSignal,
): Promise<OverviewAnalyticsResponse> {
  const sp = new URLSearchParams()
  if (repoId) sp.set('repo_id', repoId)
  const qs = sp.toString()
  return request<OverviewAnalyticsResponse>(`${BASE}/analytics/overview${qs ? `?${qs}` : ''}`, {
    signal,
  })
}
