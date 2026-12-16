import { useI18nStore, type StudioLocale } from '../../i18n'
import { encodePathSegment, request } from '../client'
import type { SkillProposalDTO } from '../types.gen'

const BASE = '/api/v1'

export type AcpAgentKind = 'byok' | 'acp_stdio' | 'headless_cli' | 'acp_remote'
export type AcpSandboxMode = 'read_only' | 'workspace_write' | 'confirm_all'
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
  sandbox_mode: AcpSandboxMode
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

export interface WorkspaceContextDTO {
  route?: string
  project_id?: string
  prototype_id?: string
  screen_id?: string
  canvas_board_id?: string
  topic_id?: string
  selected_asset_ids?: string[]
}

export interface CreateAgentSessionRequest {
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
