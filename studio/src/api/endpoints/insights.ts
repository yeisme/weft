import { request } from '../client'
import type { CreatorInsightsResponse } from '../types.gen'

export function getCreatorInsights(signal?: AbortSignal): Promise<CreatorInsightsResponse> {
  return request<CreatorInsightsResponse>('/api/v1/insights', { signal })
}
