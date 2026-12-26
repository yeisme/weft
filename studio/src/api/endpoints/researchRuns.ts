import { encodePathSegment, request } from '../client'

const BASE = '/api/v1/research'

/** Research started from pasted links. The shapes mirror `pkg/apitypes/research_runs.go`. */
export type ResearchRunStatus = 'queued' | 'running' | 'done' | 'partial' | 'failed' | 'cancelled' | 'interrupted'
export type ResearchRunPhase = 'queued' | 'reading' | 'choosing' | 'searching' | 'writing' | 'matching' | 'finished'
export type ResearchRunOrigin = 'composer' | 'library' | 'capture' | 'extension' | 'cli'
/** Why a page could not be read, or not completely. */
export type WebNotice = 'login' | 'script' | 'missing' | 'blocked' | 'robots' | 'too_large' | 'timeout' | 'unsupported' | 'certificate' | 'unreachable'

export interface ResearchLimits { max_pages: number; max_searches: number; max_minutes: number }
export interface ResearchCounts { read: number; failed: number; searches: number }

export interface ResearchLink {
  url: string
  title: string
  host: string
  icon?: string
  asset_id?: string
  status: 'waiting' | 'reading' | 'ready' | 'failed'
  notice?: WebNotice
}

export interface ResearchStep {
  id: string
  kind: 'read' | 'search' | 'say' | 'write' | 'match' | 'steer'
  label: string
  url?: string
  status: 'running' | 'ok' | 'failed' | 'skipped'
  note?: string
  started_at?: string
  finished_at?: string
}

export interface ResearchSource {
  n: number
  url: string
  title: string
  site: string
  from: 'given' | 'linked' | 'searched'
  status: 'ok' | WebNotice
  excerpt?: string
  fetched_at?: string
}

export interface ResearchReport {
  headline: string
  points: { text: string; sources: number[]; inferred: boolean }[]
  related: { asset_id: string; title: string; why: string }[]
  gaps: string[]
  next: string[]
  markdown: string
  by: 'agent' | 'weft'
}

export interface ResearchSuggestion {
  id: string
  kind: 'tags' | 'folder' | 'note' | 'save_page' | 'watch'
  title: string
  detail?: string
  asset_ids: string[]
  payload: Record<string, unknown>
  state: 'open' | 'applied' | 'dismissed'
}

export interface AgentUsage { input_tokens: number; output_tokens: number; cached_tokens?: number; cost_usd?: number }

export interface ResearchRun {
  id: string
  session_id?: string
  origin: ResearchRunOrigin
  title: string
  question?: string
  agent_id?: string
  agent_name?: string
  model?: string
  status: ResearchRunStatus
  phase: ResearchRunPhase
  note: string
  links: ResearchLink[]
  steps: ResearchStep[]
  sources: ResearchSource[]
  report?: ResearchReport
  suggestions: ResearchSuggestion[]
  counts: ResearchCounts
  limits: ResearchLimits
  usage?: AgentUsage
  error?: string
  read: boolean
  created_at: string
  started_at?: string
  finished_at?: string
  updated_at: string
}

export interface StartResearchRunRequest {
  urls: string[]
  question?: string
  origin: ResearchRunOrigin
  session_id?: string
  agent_id?: string
  provider_id?: string
  model?: string
  locale?: string
  tags?: string[]
  collection_id?: string
  limits?: ResearchLimits
}

/** The payload of the event `research.run`: only what changed. */
export interface ResearchRunEvent {
  run_id: string
  session_id?: string
  status: ResearchRunStatus
  phase: ResearchRunPhase
  note: string
  title?: string
  step?: ResearchStep
  links?: ResearchLink[]
  counts: ResearchCounts
  updated_at: string
}

export interface ResearchAgentChoice {
  agent_id: string
  name: string
  usable: boolean
  search: 'own' | 'mcp' | 'none'
  reason?: 'has_tools' | 'no_provider' | 'not_installed'
}

export interface ResearchSettings {
  auto: boolean
  agent_id: string
  provider_id: string
  model: string
  limits: ResearchLimits
  effective: ResearchAgentChoice
  choices: ResearchAgentChoice[]
}

export const researchRunKeys = {
  all: ['researchRuns'] as const,
  list: (scope: string) => ['researchRuns', 'list', scope] as const,
  run: (id: string) => ['researchRuns', 'run', id] as const,
  settings: ['researchRuns', 'settings'] as const,
}

export function isResearchOpen(status: ResearchRunStatus): boolean {
  return status === 'queued' || status === 'running'
}

export function startResearchRun(body: StartResearchRunRequest): Promise<{ run: ResearchRun; merged: number }> {
  return request(`${BASE}/runs`, { method: 'POST', body })
}

export function listResearchRuns(
  params: { status?: ResearchRunStatus; asset_id?: string; session_id?: string; unread?: boolean; limit?: number } = {},
  signal?: AbortSignal,
): Promise<{ items: ResearchRun[]; unread: number; active: number }> {
  const q = new URLSearchParams()
  if (params.status) q.set('status', params.status)
  if (params.asset_id) q.set('asset_id', params.asset_id)
  if (params.session_id) q.set('session_id', params.session_id)
  if (params.unread) q.set('unread', '1')
  if (params.limit) q.set('limit', String(params.limit))
  const tail = q.toString()
  return request(`${BASE}/runs${tail ? `?${tail}` : ''}`, { signal })
}

export function getResearchRun(id: string, signal?: AbortSignal): Promise<ResearchRun> {
  return request(`${BASE}/runs/${encodePathSegment(id)}`, { signal })
}

const act = <T>(id: string, action: string, body?: unknown) =>
  request<T>(`${BASE}/runs/${encodePathSegment(id)}:${action}`, { method: 'POST', body: body ?? {} })

export const cancelResearchRun = (id: string) => act<ResearchRun>(id, 'cancel')
export const steerResearchRun = (id: string, text: string) => act<ResearchRun>(id, 'steer', { text })
export const retryResearchRun = (id: string) => act<{ run: ResearchRun; merged: number }>(id, 'retry')
export const markResearchRunRead = (id: string) => act<ResearchRun>(id, 'mark-read')
export const applyResearchSuggestions = (id: string, ids: string[]) => act<ResearchRun>(id, 'apply', { suggestion_ids: ids })
export const dismissResearchSuggestions = (id: string, ids: string[]) => act<ResearchRun>(id, 'dismiss', { suggestion_ids: ids })

export function deleteResearchRun(id: string): Promise<void> {
  return request(`${BASE}/runs/${encodePathSegment(id)}`, { method: 'DELETE' })
}

export function getResearchSettings(signal?: AbortSignal): Promise<ResearchSettings> {
  return request(`${BASE}/settings`, { signal })
}

export function saveResearchSettings(body: Omit<ResearchSettings, 'effective' | 'choices'>): Promise<ResearchSettings> {
  return request(`${BASE}/settings`, { method: 'PUT', body })
}
