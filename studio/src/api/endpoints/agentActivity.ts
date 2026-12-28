import { encodePathSegment, request } from '../client'
import type { AgentSessionDTO, PromptAgentSessionRequest, PromptAgentSessionResponse } from './acp'
import type { AgentUsage } from './researchRuns'

const BASE = '/api/v1/agent'

/** What the Agents did, are doing and wait for. The shapes mirror `pkg/apitypes/agent_activity.go`. */
export interface AgentActivityItem {
  id: string
  kind: 'chat' | 'research' | 'task'
  title: string
  status: 'queued' | 'running' | 'ok' | 'partial' | 'failed' | 'cancelled' | 'interrupted'
  phase?: string
  note?: string
  session_id?: string
  agent_id?: string
  agent_slug?: string
  agent_name?: string
  asset_ids: string[]
  needs_you: boolean
  read: boolean
  usage?: AgentUsage
  error?: string
  duration_ms?: number
  created_at: string
  finished_at?: string
}

export interface AgentActivity { items: AgentActivityItem[]; active: number; unread: number }

export interface QueuedTurn { turn_id: string; prompt: string; asset_ids: string[]; created_at: string }
export interface AgentQueue { items: QueuedTurn[]; paused: boolean }

export const agentActivityKeys = {
  list: ['agentActivity'] as const,
  queue: (sessionId: string) => ['agentQueue', sessionId] as const,
}

export function getAgentActivity(limit = 40, signal?: AbortSignal): Promise<AgentActivity> {
  return request(`${BASE}/activity?limit=${limit}`, { signal })
}

export function markActivityRead(target: { ids: string[] } | { all: true }): Promise<AgentActivity> {
  return request(`${BASE}/activity:mark-read`, { method: 'POST', body: target })
}

const session = (id: string) => `${BASE}/sessions/${encodePathSegment(id)}`

export function getAgentQueue(sessionId: string, signal?: AbortSignal): Promise<AgentQueue> {
  return request(`${session(sessionId)}/queue`, { signal })
}

export function editQueuedTurn(sessionId: string, turnId: string, prompt: string): Promise<AgentQueue> {
  return request(`${session(sessionId)}/queue/${encodePathSegment(turnId)}`, { method: 'PATCH', body: { prompt } })
}

export function removeQueuedTurn(sessionId: string, turnId: string): Promise<AgentQueue> {
  return request(`${session(sessionId)}/queue/${encodePathSegment(turnId)}`, { method: 'DELETE' })
}

/** Stops the turn that runs and answers this message instead. What was written so far stays. */
export function redirectAgentSession(sessionId: string, body: PromptAgentSessionRequest): Promise<PromptAgentSessionResponse> {
  return request(`${session(sessionId)}:redirect`, { method: 'POST', body })
}

/** After a restart nothing that waited runs by itself. */
export function resumeAgentQueue(sessionId: string): Promise<AgentQueue> {
  return request(`${session(sessionId)}:resume`, { method: 'POST', body: {} })
}

/** Removes this message and everything after it, and hands back the person's words to edit or send again. */
export function rewindAgentSession(sessionId: string, messageId: string): Promise<{ session: AgentSessionDTO; removed: number; prompt: string }> {
  return request(`${session(sessionId)}:rewind`, { method: 'POST', body: { message_id: messageId } })
}

export function renameAgentSession(sessionId: string, title: string): Promise<AgentSessionDTO> {
  return request(session(sessionId), { method: 'PATCH', body: { title } })
}

export function deleteAgentSession(sessionId: string): Promise<void> {
  return request(session(sessionId), { method: 'DELETE' })
}
