import { encodePathSegment, request } from '../client'
import type {
  AgentProfileDTO,
  AgentProviderDTO,
  AgentRunDTO,
  ApplyAgentProposalRequest,
  ApplyAgentProposalResponse,
  CreateAgentProfileRequest,
  CreateAgentProviderRequest,
  CreateAgentRunRequest,
  ListAgentProfilesResponse,
  ListAgentProvidersResponse,
  ListAgentRunsResponse,
  TestAgentProviderResponse,
  UpdateAgentProfileRequest,
  UpdateAgentProviderRequest,
} from '../types.gen'

const BASE = '/api/v1'

export function listAgentProviders(signal?: AbortSignal): Promise<ListAgentProvidersResponse> {
  return request<ListAgentProvidersResponse>(`${BASE}/agent/providers`, { signal })
}

export function createAgentProvider(body: CreateAgentProviderRequest): Promise<AgentProviderDTO> {
  return request<AgentProviderDTO>(`${BASE}/agent/providers`, {
    method: 'POST',
    body,
  })
}

export function updateAgentProvider(
  providerId: string,
  body: UpdateAgentProviderRequest,
): Promise<AgentProviderDTO> {
  return request<AgentProviderDTO>(`${BASE}/agent/providers/${encodePathSegment(providerId)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteAgentProvider(providerId: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/agent/providers/${encodePathSegment(providerId)}`, {
    method: 'DELETE',
  })
}

export function testAgentProvider(providerId: string): Promise<TestAgentProviderResponse> {
  return request<TestAgentProviderResponse>(
    `${BASE}/agent/providers/${encodePathSegment(providerId)}:test`,
    {
      method: 'POST',
      body: {},
    },
  )
}

export function listAgentProfiles(signal?: AbortSignal): Promise<ListAgentProfilesResponse> {
  return request<ListAgentProfilesResponse>(`${BASE}/agents`, { signal })
}

export function createAgentProfile(body: CreateAgentProfileRequest): Promise<AgentProfileDTO> {
  return request<AgentProfileDTO>(`${BASE}/agents`, {
    method: 'POST',
    body,
  })
}

export function updateAgentProfile(
  agentId: string,
  body: UpdateAgentProfileRequest,
): Promise<AgentProfileDTO> {
  return request<AgentProfileDTO>(`${BASE}/agents/${encodePathSegment(agentId)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteAgentProfile(agentId: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/agents/${encodePathSegment(agentId)}`, {
    method: 'DELETE',
  })
}

export interface ListAgentRunsParams {
  agent_id?: string
  limit?: number
}

export function listAgentRuns(
  params?: ListAgentRunsParams,
  signal?: AbortSignal,
): Promise<ListAgentRunsResponse> {
  const sp = new URLSearchParams()
  if (params?.agent_id) sp.set('agent_id', params.agent_id)
  if (params?.limit !== undefined) sp.set('limit', String(params.limit))
  const qs = sp.toString()
  return request<ListAgentRunsResponse>(`${BASE}/agent/runs${qs ? `?${qs}` : ''}`, { signal })
}

export function getAgentRun(runId: string, signal?: AbortSignal): Promise<AgentRunDTO> {
  return request<AgentRunDTO>(`${BASE}/agent/runs/${encodePathSegment(runId)}`, { signal })
}

export function createAgentRun(
  body: CreateAgentRunRequest,
  signal?: AbortSignal,
): Promise<AgentRunDTO> {
  return request<AgentRunDTO>(`${BASE}/agent/runs`, {
    method: 'POST',
    body,
    signal,
  })
}

export function applyAgentProposal(
  runId: string,
  body: ApplyAgentProposalRequest,
): Promise<ApplyAgentProposalResponse> {
  return request<ApplyAgentProposalResponse>(
    `${BASE}/agent/runs/${encodePathSegment(runId)}:apply-proposal`,
    {
      method: 'POST',
      body,
    },
  )
}
