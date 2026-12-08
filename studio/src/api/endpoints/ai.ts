import { useI18nStore, type StudioLocale } from '../../i18n'
import { encodePathSegment, request } from '../client'
import type {
  AgentProviderDTO,
  ApplyProposalResponse,
  CreateAgentProviderRequest,
  CreateSkillRequest,
  CreatorSkillDTO,
  SkillRunDTO,
  SkillRunRequest,
  TestAgentProviderResponse,
  UpdateAgentProviderRequest,
  UpdateSkillRequest,
} from '../types.gen'

const BASE = '/api/v1'

// BYOK Providers
export function listProviders(signal?: AbortSignal): Promise<{ items: AgentProviderDTO[] }> {
  return request<{ items: AgentProviderDTO[] }>(`${BASE}/agent/providers`, { signal })
}

export function createProvider(body: CreateAgentProviderRequest): Promise<AgentProviderDTO> {
  return request<AgentProviderDTO>(`${BASE}/agent/providers`, { method: 'POST', body })
}

export function updateProvider(
  id: string,
  body: UpdateAgentProviderRequest,
): Promise<AgentProviderDTO> {
  return request<AgentProviderDTO>(`${BASE}/agent/providers/${encodePathSegment(id)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteProvider(id: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/agent/providers/${encodePathSegment(id)}`, {
    method: 'DELETE',
  })
}

export function testProvider(id: string): Promise<TestAgentProviderResponse> {
  return request<TestAgentProviderResponse>(
    `${BASE}/agent/providers/${encodePathSegment(id)}:test`,
    { method: 'POST', body: {} },
  )
}

// Creator Skills
export function listSkills(signal?: AbortSignal): Promise<{ items: CreatorSkillDTO[] }> {
  return request<{ items: CreatorSkillDTO[] }>(`${BASE}/skills`, { signal })
}

export function createSkill(body: CreateSkillRequest): Promise<CreatorSkillDTO> {
  return request<CreatorSkillDTO>(`${BASE}/skills`, { method: 'POST', body })
}

export function updateSkill(id: string, body: UpdateSkillRequest): Promise<CreatorSkillDTO> {
  return request<CreatorSkillDTO>(`${BASE}/skills/${encodePathSegment(id)}`, {
    method: 'PATCH',
    body,
  })
}

export function deleteSkill(id: string): Promise<{ deleted: string }> {
  return request<{ deleted: string }>(`${BASE}/skills/${encodePathSegment(id)}`, {
    method: 'DELETE',
  })
}

export interface LocalizedSkillRunRequest extends SkillRunRequest {
  locale?: StudioLocale
}

export function runSkill(
  slug: string,
  body: LocalizedSkillRunRequest,
  signal?: AbortSignal,
): Promise<SkillRunDTO> {
  const locale = body.locale ?? useI18nStore.getState().locale
  return request<SkillRunDTO>(`${BASE}/skills/${encodePathSegment(slug)}:run`, {
    method: 'POST',
    body: { ...body, locale },
    headers: { 'Accept-Language': locale },
    signal,
  })
}

// Skill Runs & Approve-Before-Apply
export function listSkillRuns(
  params?: { skill_id?: string; limit?: number },
  signal?: AbortSignal,
): Promise<{ items: SkillRunDTO[] }> {
  const sp = new URLSearchParams()
  if (params?.skill_id) sp.set('skill_id', params.skill_id)
  if (params?.limit !== undefined) sp.set('limit', String(params.limit))
  const qs = sp.toString()
  return request<{ items: SkillRunDTO[] }>(`${BASE}/agent/runs${qs ? `?${qs}` : ''}`, { signal })
}

export function applySkillProposal(
  runId: string,
  proposalId: string,
): Promise<ApplyProposalResponse> {
  return request<ApplyProposalResponse>(
    `${BASE}/agent/runs/${encodePathSegment(runId)}:apply-proposal`,
    {
      method: 'POST',
      body: { proposal_id: proposalId },
    },
  )
}
