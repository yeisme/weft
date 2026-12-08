import { encodePathSegment, request } from '../client'

const BASE = '/api/v1'

export type RuleTriggerEvent =
  | 'vault.asset'
  | 'creator.tags'
  | 'creator.project'
  | 'research.digest'
  | 'creator.task'
  | 'canvas.updated'
export type RuleActionKind =
  | 'run_skill'
  | 'run_agent'
  | 'auto_translate'
  | 'add_tags'
  | 'add_canvas_node'
  | 'create_task'

export interface AutomationRuleDTO {
  id: string
  slug: string
  name: string
  description?: string
  trigger_event: RuleTriggerEvent | string
  filter_query: string
  action_kind: RuleActionKind | string
  action_config?: Record<string, unknown>
  source_file?: string
  enabled: boolean
  builtin: boolean
  run_count: number
  last_run_at?: string
  created_at?: string
  updated_at?: string
}

export interface AutomationRunDTO {
  id: string
  rule_id: string
  rule_name: string
  trigger_event: string
  trigger_ref?: string
  status: string
  summary?: string
  duration_ms?: number
  created_at: string
}

export interface CreateAutomationRuleRequest {
  slug?: string
  name: string
  description?: string
  trigger_event: RuleTriggerEvent | string
  filter_query?: string
  action_kind: RuleActionKind | string
  action_config?: Record<string, unknown>
  enabled?: boolean
}

export interface UpdateAutomationRuleRequest {
  name?: string
  description?: string
  trigger_event?: RuleTriggerEvent | string
  filter_query?: string
  action_kind?: RuleActionKind | string
  action_config?: Record<string, unknown>
  enabled?: boolean
}

export interface DryRunRuleResponse {
  rule_id: string
  matched_count: number
  sample_asset_ids?: string[]
  planned_action?: string
  summary?: string
}

export interface ReloadEngineResponse {
  reloaded?: boolean
  rules_loaded?: number
  skills_loaded?: number
  errors?: string[]
  message?: string
}

export const engineQueryKeys = {
  rules: ['engineRules'] as const,
  runs: ['engineRuns'] as const,
}

export function listEngineRules(signal?: AbortSignal): Promise<{ items: AutomationRuleDTO[] }> {
  return request<{ items: AutomationRuleDTO[] }>(`${BASE}/engine/rules`, { signal })
}

export function createEngineRule(body: CreateAutomationRuleRequest): Promise<AutomationRuleDTO> {
  return request<AutomationRuleDTO>(`${BASE}/engine/rules`, { method: 'POST', body })
}

export function updateEngineRule(
  id: string,
  body: UpdateAutomationRuleRequest,
): Promise<AutomationRuleDTO> {
  return request<AutomationRuleDTO>(`${BASE}/engine/rules/${encodePathSegment(id)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteEngineRule(id: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/engine/rules/${encodePathSegment(id)}`, {
    method: 'DELETE',
  })
}

export function testEngineRule(id: string): Promise<DryRunRuleResponse> {
  return request<DryRunRuleResponse>(`${BASE}/engine/rules/${encodePathSegment(id)}:test`, {
    method: 'POST',
    body: {},
  })
}

export function listEngineRuns(
  params?: { limit?: number },
  signal?: AbortSignal,
): Promise<{ items: AutomationRunDTO[] }> {
  const sp = new URLSearchParams()
  if (params?.limit !== undefined) sp.set('limit', String(params.limit))
  const qs = sp.toString()
  return request<{ items: AutomationRunDTO[] }>(`${BASE}/engine/runs${qs ? `?${qs}` : ''}`, {
    signal,
  })
}

export function reloadEngine(): Promise<ReloadEngineResponse> {
  return request<ReloadEngineResponse>(`${BASE}/engine:reload`, { method: 'POST', body: {} })
}
