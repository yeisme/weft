import { encodePathSegment, request } from '../client'

const BASE = '/api/v1/playbook'

export interface PatternCardDTO {
  id: string
  slug: string
  builtin?: boolean
  modified?: boolean
  title: string
  summary: string
  user_flow: string[]
  states_matrix: Record<string, string>
  layout_notes_md: string
  acceptance: string[]
  snippet_html_blob_sha256?: string
  snippet_html?: string
  source_asset_ids: string[]
  source_prototype_id?: string
  source_screen_id?: string
  tags: string[]
  rating: number
  use_count: number
  visibility: string
  created_at: string
  updated_at: string
}

export interface PromptVariableDTO {
  name: string
  label?: string
  default?: string
  options?: string[]
  description?: string
}

export interface PromptRecipeDTO {
  id: string
  slug: string
  builtin?: boolean
  modified?: boolean
  title: string
  summary: string
  category: string
  template_body: string
  variables: PromptVariableDTO[]
  negative_constraints?: string
  target_surface: string
  model_hint?: string
  proof_asset_id?: string
  proof_screen_id?: string
  source_kind: string
  tags: string[]
  rating: number
  use_count: number
  visibility: string
  last_used_at?: string
  created_at: string
  updated_at: string
}

export interface TasteRuleDTO {
  builtin?: boolean
  modified?: boolean
  id: string
  kind: 'prefer' | 'avoid' | 'craft' | string
  scope: string
  title: string
  rule_text: string
  rationale?: string
  evidence_refs: string[]
  confidence: number
  enabled: boolean
  private_only: boolean
  created_at: string
  updated_at: string
}

export interface DistillInboxItemDTO {
  id: string
  proposal_kind: string
  trigger_source: string
  title: string
  summary: string
  payload: Record<string, unknown>
  source_refs: string[]
  status: 'pending' | 'approved' | 'dismissed' | string
  committed_ref_id?: string
  created_at: string
  updated_at: string
}

export interface TagAliasDTO {
  alias_key: string
  canonical_key: string
  locale?: string
  created_at: string
}

export interface TaxonomyOverviewResponse {
  namespaces: string[]
  aliases: TagAliasDTO[]
}

export const playbookQueryKeys = {
  patterns: (tag = '', q = '', locale = '') => ['playbook-patterns', tag, q, locale] as const,
  prompts: (cat = '', tag = '', q = '', locale = '') => ['playbook-prompts', cat, tag, q, locale] as const,
  taste: ['playbook-taste'] as const,
  tasteMd: ['playbook-taste-md'] as const,
  inbox: (status = 'pending') => ['playbook-inbox', status] as const,
  taxonomy: ['playbook-taxonomy'] as const,
}

export async function listPatternCards(
  params?: { tag?: string; q?: string; locale?: string },
  signal?: AbortSignal,
): Promise<{ items: PatternCardDTO[]; total: number }> {
  const sp = new URLSearchParams()
  if (params?.locale) sp.set('locale', params.locale)
  if (params?.tag) sp.set('tag', params.tag)
  if (params?.q) sp.set('q', params.q)
  const qs = sp.toString()
  return request(`${BASE}/patterns${qs ? `?${qs}` : ''}`, { signal })
}

export interface PatternCardInput {
  title: string
  summary?: string
  user_flow?: string[]
  states_matrix?: Record<string, string>
  layout_notes_md?: string
  acceptance?: string[]
  snippet_html?: string
  source_asset_ids?: string[]
  tags?: string[]
  rating?: number
}
export async function createPatternCard(body: PatternCardInput): Promise<PatternCardDTO> {
  return request(`${BASE}/patterns`, { method: 'POST', body })
}

export async function deletePatternCard(id: string): Promise<{ deleted: boolean }> {
  return request(`${BASE}/patterns/${encodePathSegment(id)}`, { method: 'DELETE' })
}

export async function listPromptRecipes(
  params?: { category?: string; tag?: string; q?: string; locale?: string },
  signal?: AbortSignal,
): Promise<{ items: PromptRecipeDTO[]; total: number }> {
  const sp = new URLSearchParams()
  if (params?.category) sp.set('category', params.category)
  if (params?.locale) sp.set('locale', params.locale)
  if (params?.tag) sp.set('tag', params.tag)
  if (params?.q) sp.set('q', params.q)
  const qs = sp.toString()
  return request(`${BASE}/prompts${qs ? `?${qs}` : ''}`, { signal })
}

export interface PromptRecipeInput {
  title: string
  summary?: string
  category?: string
  template_body: string
  negative_constraints?: string
  target_surface?: string
  proof_asset_id?: string
  proof_screen_id?: string
  model_hint?: string
  variables?: PromptVariableDTO[]
  tags?: string[]
  rating?: number
}
export async function createPromptRecipe(body: PromptRecipeInput): Promise<PromptRecipeDTO> {
  return request(`${BASE}/prompts`, { method: 'POST', body })
}

export async function deletePromptRecipe(id: string): Promise<{ deleted: boolean }> {
  return request(`${BASE}/prompts/${encodePathSegment(id)}`, { method: 'DELETE' })
}

export async function renderPromptRecipe(
  id: string,
  values: Record<string, string>,
  locale?: string,
): Promise<{ recipe_id: string; rendered: string; used_vars: Record<string, string>; use_count: number }> {
  return request(`${BASE}/prompts/${encodePathSegment(id)}:render${language(locale)}`, {
    method: 'POST',
    body: { values },
  })
}

export async function listTasteRules(
  signal?: AbortSignal,
  locale?: string,
): Promise<{ items: TasteRuleDTO[]; total: number }> {
  return request(`${BASE}/taste${language(locale)}`, { signal })
}

export async function getTasteMD(signal?: AbortSignal, locale?: string): Promise<{ markdown: string }> {
  return request(`${BASE}/taste.md${language(locale)}`, { signal })
}

export async function createTasteRule(body: {
  kind: 'prefer' | 'avoid' | 'craft'
  scope?: string
  title: string
  rule_text: string
  rationale?: string
  private_only?: boolean
}): Promise<TasteRuleDTO> {
  return request(`${BASE}/taste`, { method: 'POST', body })
}

export async function updateTasteRule(
  id: string,
  body: Partial<
    Pick<TasteRuleDTO, 'enabled' | 'private_only' | 'title' | 'rule_text' | 'kind' | 'scope' | 'rationale'>
  >,
): Promise<TasteRuleDTO> {
  return request(`${BASE}/taste/${encodePathSegment(id)}`, { method: 'PATCH', body })
}

export async function deleteTasteRule(id: string): Promise<{ deleted: boolean }> {
  return request(`${BASE}/taste/${encodePathSegment(id)}`, { method: 'DELETE' })
}

export async function listDistillInbox(
  status = 'pending',
  signal?: AbortSignal,
): Promise<{ items: DistillInboxItemDTO[]; total: number }> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : ''
  return request(`${BASE}/inbox${qs}`, { signal })
}

export async function approveDistillInbox(id: string): Promise<{ committed_id: string }> {
  return request(`${BASE}/inbox/${encodePathSegment(id)}:approve`, { method: 'POST', body: {} })
}

export async function dismissDistillInbox(id: string): Promise<DistillInboxItemDTO> {
  return request(`${BASE}/inbox/${encodePathSegment(id)}:dismiss`, { method: 'POST', body: {} })
}

export async function triggerDistill(body: {
  asset_ids?: string[]
  prototype_id?: string
  screen_id?: string
  query?: string
  locale?: string
}): Promise<{ items: DistillInboxItemDTO[]; total: number }> {
  return request(`${BASE}:distill`, { method: 'POST', body })
}

export async function reversePrompt(body: {
  asset_id?: string
  prototype_id?: string
  screen_id?: string
  commit_direct?: boolean
  locale?: string
}): Promise<DistillInboxItemDTO> {
  return request(`${BASE}:reverse-prompt`, { method: 'POST', body })
}

export async function synthesizePlaybook(body: {
  title?: string
  tag?: string
  query?: string
  save_as_build?: boolean
  locale?: string
}): Promise<{
  title: string
  markdown: string
  asset_count: number
  pattern_count: number
  project_id?: string
}> {
  return request(`${BASE}:synthesize`, { method: 'POST', body })
}

export async function getTaxonomyOverview(signal?: AbortSignal): Promise<TaxonomyOverviewResponse> {
  return request(`${BASE}/taxonomy`, { signal })
}

export async function upsertTagAlias(body: {
  alias_key: string
  canonical_key: string
  locale?: string
}): Promise<TagAliasDTO> {
  return request(`${BASE}/taxonomy/aliases`, { method: 'POST', body })
}

export function getPatternCard(id: string, locale?: string, signal?: AbortSignal): Promise<PatternCardDTO> {
  return request(`${BASE}/patterns/${encodePathSegment(id)}${language(locale)}`, { signal })
}
export function updatePatternCard(id: string, body: Partial<PatternCardInput>): Promise<PatternCardDTO> {
  return request(`${BASE}/patterns/${encodePathSegment(id)}`, { method: 'PATCH', body })
}

export function restorePatternCard(id: string, locale?: string): Promise<PatternCardDTO> {
  return request(`${BASE}/patterns/${encodePathSegment(id)}:restore${language(locale)}`, {
    method: 'POST',
    body: {},
  })
}

export function resetPatternCard(id: string, locale?: string): Promise<PatternCardDTO> {
  return request(`${BASE}/patterns/${encodePathSegment(id)}:reset${language(locale)}`, {
    method: 'POST',
    body: {},
  })
}

export function getPromptRecipe(
  id: string,
  locale?: string,
  signal?: AbortSignal,
): Promise<PromptRecipeDTO> {
  return request(`${BASE}/prompts/${encodePathSegment(id)}${language(locale)}`, { signal })
}
export function updatePromptRecipe(id: string, body: Partial<PromptRecipeInput>): Promise<PromptRecipeDTO> {
  return request(`${BASE}/prompts/${encodePathSegment(id)}`, { method: 'PATCH', body })
}

export function restorePromptRecipe(id: string, locale?: string): Promise<PromptRecipeDTO> {
  return request(`${BASE}/prompts/${encodePathSegment(id)}:restore${language(locale)}`, {
    method: 'POST',
    body: {},
  })
}

export function resetPromptRecipe(id: string, locale?: string): Promise<PromptRecipeDTO> {
  return request(`${BASE}/prompts/${encodePathSegment(id)}:reset${language(locale)}`, {
    method: 'POST',
    body: {},
  })
}

function language(locale?: string) {
  return locale ? '?locale=' + encodeURIComponent(locale) : ''
}
