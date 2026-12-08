import type { StudioLocale } from '../../i18n'
import { request } from '../client'
import type { CreatorInsightsResponse } from '../types.gen'

export interface TagCooccurrenceDTO {
  tag_a: string
  tag_b: string
  count: number
}

export interface StudioPulseDTO {
  tasks_total: number
  tasks_done: number
  tasks_in_progress: number
  canvas_boards: number
  canvas_nodes: number
  canvas_edges: number
  research_watches_active: number
  research_digests_total: number
  research_unread: number
  remote_acp_nodes: number
  remote_acp_online: number
  remote_acp_redactions: number
  automation_runs_7d: number
}

export interface CreatorInsightsV2Response extends CreatorInsightsResponse {
  studio_pulse?: StudioPulseDTO
  tag_cooccurrence?: TagCooccurrenceDTO[]
  distribution: CreatorInsightsResponse['distribution'] & {
    tag_cooccurrence?: TagCooccurrenceDTO[]
  }
}

export function getCreatorInsights(
  localeOrSignal?: StudioLocale | AbortSignal,
  maybeSignal?: AbortSignal,
): Promise<CreatorInsightsV2Response> {
  const locale = typeof localeOrSignal === 'string' ? localeOrSignal : undefined
  const signal = typeof localeOrSignal === 'string' ? maybeSignal : localeOrSignal
  const qs = locale ? `?locale=${encodeURIComponent(locale)}` : ''
  const headers = locale ? { 'Accept-Language': locale } : undefined
  return request<CreatorInsightsV2Response>(`/api/v1/insights${qs}`, { signal, headers })
}
