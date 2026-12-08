import type { StudioLocale } from '../../i18n'
import { request } from '../client'
import type { CreatorInsightsResponse } from '../types.gen'

export interface TagCooccurrenceDTO {
  tag_a: string
  tag_b: string
  count: number
}

export interface CreatorInsightsV2Response extends CreatorInsightsResponse {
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
