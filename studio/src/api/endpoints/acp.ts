import { useI18nStore, type StudioLocale } from '../../i18n'
import { encodePathSegment, request } from '../client'
import type { AgentProviderKind, SkillProposalDTO } from '../types.gen'

const BASE = '/api/v1'

export type AcpAgentKind = 'byok' | 'acp_stdio' | 'headless_cli' | 'acp_remote'
export type AcpSandboxMode = 'read_only' | 'workspace_write' | 'confirm_all'
/** How far Weft can hold an agent to its sandbox mode. */
export type AcpPermissionSupport = 'enforced' | 'on_request' | 'unsupported' | 'remote_policy'
export type AgentSessionStatus = 'idle' | 'running' | 'completed' | 'failed' | 'cancelled'

export interface AcpAgentDTO {
  id: string
  slug: string
  name: string
  kind: AcpAgentKind
  command: string
  args?: string[]
  workdir?: string
  remote_node_id?: string
  engine_id?: string
  provider_id?: string
  model?: string
  sandbox_mode: AcpSandboxMode
  /** Absent from daemons that predate permission enforcement. */
  permission_support?: AcpPermissionSupport
  max_concurrency: number
  timeout_sec: number
  allowed_dirs?: string[]
  env_allowlist?: string[]
  enabled: boolean
  builtin: boolean
  status: string
  last_health_at?: string
  last_error?: string
  created_at?: string
  updated_at?: string
}

export interface DiscoveredCliDTO {
  slug: string
  name?: string
  command: string
  path?: string
  kind?: AcpAgentKind
  args?: string[]
  version?: string
  available: boolean
  registered?: boolean
}

export interface ListAcpAgentsResponse {
  items: AcpAgentDTO[]
  discovered?: DiscoveredCliDTO[]
}

export interface CreateAcpAgentRequest {
  slug?: string
  name: string
  kind: AcpAgentKind
  command?: string
  args?: string[]
  workdir?: string
  remote_node_id?: string
  engine_id?: string
  provider_id?: string
  model?: string
  sandbox_mode?: AcpSandboxMode
  max_concurrency?: number
  timeout_sec?: number
  allowed_dirs?: string[]
  env_allowlist?: string[]
  enabled?: boolean
}

export interface UpdateAcpAgentRequest {
  name?: string
  kind?: AcpAgentKind
  command?: string
  args?: string[]
  workdir?: string
  remote_node_id?: string
  engine_id?: string
  provider_id?: string
  model?: string
  sandbox_mode?: AcpSandboxMode
  max_concurrency?: number
  timeout_sec?: number
  allowed_dirs?: string[]
  env_allowlist?: string[]
  enabled?: boolean
}

export interface AcpAgentHealthResponse {
  ok: boolean
  status?: string
  latency_ms?: number
  message?: string
  error?: string
  version?: string
  agent?: AcpAgentDTO
}

export interface AgentToolCallDTO {
  tool: string
  args_summary?: string
  status?: string
  duration_ms?: number
  result_preview?: string
}

export interface AgentMessageDTO {
  provider_id?: string
  model?: string
  agent_id?: string
  id: string
  session_id: string
  role: 'user' | 'assistant' | 'tool' | 'system' | string
  content_markdown: string
  tool_name?: string
  status?: string
  duration_ms?: number
  provider_mode?: string
  proposals?: SkillProposalDTO[]
  tool_calls?: AgentToolCallDTO[]
  run_id?: string
  created_at: string
}

export interface AgentSessionDTO {
  provider_id?: string
  model?: string
  id: string
  agent_id: string
  agent_slug: string
  title: string
  status: AgentSessionStatus | string
  asset_ids?: string[]
  project_id?: string
  query?: string
  locale?: string
  headless: boolean
  created_at: string
  updated_at: string
  messages?: AgentMessageDTO[]
}

export interface WorkspaceReferenceDTO {
  kind: 'project' | 'task' | 'topic' | 'module' | 'prototype' | 'folder' | 'tag'
  id: string
}

export interface WorkspaceContextDTO {
  references?: WorkspaceReferenceDTO[]
  route?: string
  project_id?: string
  prototype_id?: string
  screen_id?: string
  canvas_board_id?: string
  topic_id?: string
  selected_asset_ids?: string[]
}

export interface CreateAgentSessionRequest {
  provider_id?: string
  model?: string
  agent_id?: string
  agent_slug?: string
  title?: string
  asset_ids?: string[]
  project_id?: string
  query?: string
  locale?: StudioLocale
  headless?: boolean
  workspace_context?: WorkspaceContextDTO
}

export interface PromptAgentSessionRequest {
  provider_id?: string
  model?: string
  agent_id?: string
  history_token?: string
  async?: boolean
  queue?: boolean
  prompt: string
  locale?: StudioLocale
  headless?: boolean
  asset_ids?: string[]
  project_id?: string
  query?: string
  skill_slug?: string
  workspace_context?: WorkspaceContextDTO
}

export interface PromptAgentSessionResponse {
  queued?: boolean
  queued_count?: number
  turn_id?: string
  id?: string
  session?: AgentSessionDTO
  message?: AgentMessageDTO
  user_message?: AgentMessageDTO
  assistant_message?: AgentMessageDTO
  messages?: AgentMessageDTO[]
  job_id?: string
  status?: string
  run_id?: string
}

export const acpQueryKeys = {
  agents: ['acpAgents'] as const,
  sessions: ['agentSessions'] as const,
  session: (id: string) => ['agentSession', id] as const,
  /** Models an ACP stdio agent advertises (`POST /acp/agents/{id}:models`). */
  agentModels: (id: string) => ['acpAgentModels', id] as const,
  /** Live model catalogue of a saved BYOK provider (`GET /agent/providers/{id}/models`). */
  providerModels: (id: string) => ['providerModels', id] as const,
}

export function listAcpAgents(signal?: AbortSignal): Promise<ListAcpAgentsResponse> {
  return request<ListAcpAgentsResponse>(`${BASE}/acp/agents`, { signal })
}

export function createAcpAgent(body: CreateAcpAgentRequest): Promise<AcpAgentDTO> {
  return request<AcpAgentDTO>(`${BASE}/acp/agents`, { method: 'POST', body })
}

export function updateAcpAgent(id: string, body: UpdateAcpAgentRequest): Promise<AcpAgentDTO> {
  return request<AcpAgentDTO>(`${BASE}/acp/agents/${encodePathSegment(id)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteAcpAgent(id: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/acp/agents/${encodePathSegment(id)}`, {
    method: 'DELETE',
  })
}

export function checkAcpAgentHealth(id: string): Promise<AcpAgentHealthResponse> {
  return request<AcpAgentHealthResponse>(`${BASE}/acp/agents/${encodePathSegment(id)}:health`, {
    method: 'POST',
    body: {},
  })
}

export function listAgentSessions(
  params?: { headless?: boolean; limit?: number },
  signal?: AbortSignal,
): Promise<{ items: AgentSessionDTO[] }> {
  const sp = new URLSearchParams()
  if (params?.headless !== undefined) sp.set('headless', String(params.headless))
  if (params?.limit !== undefined) sp.set('limit', String(params.limit))
  const qs = sp.toString()
  return request<{ items: AgentSessionDTO[] }>(`${BASE}/agent/sessions${qs ? `?${qs}` : ''}`, {
    signal,
  })
}

export function compareAssets(assetIds: string[], locale: StudioLocale): Promise<AgentSessionDTO> {
  return request<AgentSessionDTO>(`${BASE}/agent/asset-comparison`, {
    method: 'POST',
    body: { asset_ids: assetIds, locale },
    headers: { 'Accept-Language': locale },
  })
}

export function createAgentSession(body: CreateAgentSessionRequest): Promise<AgentSessionDTO> {
  const locale = body.locale ?? useI18nStore.getState().locale
  return request<AgentSessionDTO>(`${BASE}/agent/sessions`, {
    method: 'POST',
    body: { ...body, locale },
    headers: { 'Accept-Language': locale },
  })
}

export function getAgentSession(id: string, signal?: AbortSignal): Promise<AgentSessionDTO> {
  return request<AgentSessionDTO>(`${BASE}/agent/sessions/${encodePathSegment(id)}`, { signal })
}

export function promptAgentSession(
  id: string,
  body: PromptAgentSessionRequest,
): Promise<PromptAgentSessionResponse> {
  const locale = body.locale ?? useI18nStore.getState().locale
  return request<PromptAgentSessionResponse>(
    `${BASE}/acp/sessions/${encodePathSegment(id)}:prompt`,
    {
      method: 'POST',
      body: { ...body, locale },
      headers: { 'Accept-Language': locale },
    },
  )
}

export function cancelAgentSession(id: string): Promise<{ cancelled?: boolean; status?: string }> {
  return request<{ cancelled?: boolean; status?: string }>(
    `${BASE}/agent/sessions/${encodePathSegment(id)}:cancel`,
    { method: 'POST', body: {} },
  )
}

export interface AgentHistoryPreview {
  confirmation_required: boolean
  history_token?: string
  history_count: number
  previous_target: string
  target: string
  scopes: string[]
}

export function previewAgentPrompt(id: string, body: PromptAgentSessionRequest) {
  return request<AgentHistoryPreview>(`${BASE}/acp/sessions/${encodePathSegment(id)}:preview`, {
    method: 'POST', body,
  })
}

export function listProviderModels(id: string, signal?: AbortSignal) {
  return request<{ models: string[] }>(`${BASE}/agent/providers/${encodePathSegment(id)}/models`, { signal })
}

/** Where an ACP agent's model list came from. `unavailable` is a normal, quiet fallback to presets. */
export type AcpAgentModelsSource = 'probe' | 'cache' | 'preset' | 'unavailable'

export interface AcpAgentModelChoice {
  id: string
  name?: string
  description?: string
  group?: string
}

export interface AcpAgentModelsResponse {
  id: string
  slug: string
  source: AcpAgentModelsSource
  current?: string
  models: AcpAgentModelChoice[]
  message?: string
  checked_at?: string
}

/** Asks an ACP stdio agent which models it offers (starts it briefly; cached by the daemon). */
export function listAcpAgentModels(id: string, signal?: AbortSignal): Promise<AcpAgentModelsResponse> {
  return request<AcpAgentModelsResponse>(`${BASE}/acp/agents/${encodePathSegment(id)}:models`, {
    method: 'POST',
    body: {},
    signal,
  })
}

/**
 * Lists models for a provider that is not saved yet (or whose endpoint/key changed in the form).
 * The key travels in the body only for this call; the daemon never stores or echoes it.
 */
export type ProviderModelsQuery =
  | { provider_id: string }
  | { kind: AgentProviderKind; base_url?: string; api_key?: string }

export function previewProviderModels(body: ProviderModelsQuery, signal?: AbortSignal) {
  return request<{ models: string[] }>(`${BASE}/agent/providers:models`, { method: 'POST', body, signal })
}
