import { encodePathSegment, request } from '../client'

export type TranslationEntityType = 'asset' | 'project'
export type TranslationLocale = 'zh-CN' | 'en'

export interface TranslationDTO {
  entity_type: TranslationEntityType
  entity_id: string
  locale: string
  title: string
  summary: string
  note: string
  markdown_doc: string
  source_hash: string
  provider_mode: string
  stale: boolean
  updated_at: string
}

export interface ListTranslationsResponse {
  entity_type?: string
  entity_id?: string
  source_hash?: string
  items: TranslationDTO[]
}

export interface UpsertTranslationRequest {
  title?: string
  summary?: string
  note?: string
  markdown_doc?: string
  provider_mode?: string
}

export interface TranslateRunRequest {
  entity_type?: TranslationEntityType
  entity_id?: string
  target_locale: string
  source_locale?: string
  agent_id?: string
  persist?: boolean
  text?: string
}

export interface TranslateRunResponse {
  translation?: TranslationDTO
  title?: string
  summary?: string
  note?: string
  markdown_doc?: string
  translated_text?: string
  provider_mode: string
  preserved_tokens?: number
  notice?: string
  stale?: boolean
}

export interface GlossaryTermDTO {
  id: string
  source_term: string
  target_locale: string
  target_term: string
  locked: boolean
  updated_at?: string
}

export interface ListGlossaryResponse {
  items: GlossaryTermDTO[]
}

export interface CreateGlossaryTermRequest {
  source_term: string
  target_locale: string
  target_term: string
  locked?: boolean
}

export const translationQueryKeys = {
  all: ['translations'] as const,
  byType: (entityType: TranslationEntityType) => ['translations', entityType] as const,
  entity: (entityType: TranslationEntityType, entityId: string) =>
    ['translations', entityType, entityId] as const,
  glossary: ['glossary'] as const,
}

export function listTranslations(
  entityType: TranslationEntityType,
  entityId: string,
  signal?: AbortSignal,
): Promise<ListTranslationsResponse> {
  return request<ListTranslationsResponse>(
    `/api/v1/translations/${encodePathSegment(entityType)}/${encodePathSegment(entityId)}`,
    { signal },
  )
}

export function upsertTranslation(
  entityType: TranslationEntityType,
  entityId: string,
  locale: string,
  body: UpsertTranslationRequest,
): Promise<TranslationDTO> {
  return request<TranslationDTO>(
    `/api/v1/translations/${encodePathSegment(entityType)}/${encodePathSegment(entityId)}/${encodePathSegment(locale)}`,
    { method: 'PUT', body },
  )
}

export function deleteTranslation(
  entityType: TranslationEntityType,
  entityId: string,
  locale: string,
): Promise<{ deleted: boolean; locale?: string }> {
  return request<{ deleted: boolean; locale?: string }>(
    `/api/v1/translations/${encodePathSegment(entityType)}/${encodePathSegment(entityId)}/${encodePathSegment(locale)}`,
    { method: 'DELETE' },
  )
}

export function runTranslation(body: TranslateRunRequest): Promise<TranslateRunResponse> {
  return request<TranslateRunResponse>('/api/v1/translate:run', {
    method: 'POST',
    body,
  })
}

export function listGlossary(signal?: AbortSignal): Promise<ListGlossaryResponse> {
  return request<ListGlossaryResponse>('/api/v1/glossary', { signal })
}

export function createGlossaryTerm(body: CreateGlossaryTermRequest): Promise<GlossaryTermDTO> {
  return request<GlossaryTermDTO>('/api/v1/glossary', {
    method: 'POST',
    body,
  })
}

export function deleteGlossaryTerm(id: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`/api/v1/glossary/${encodePathSegment(id)}`, {
    method: 'DELETE',
  })
}
