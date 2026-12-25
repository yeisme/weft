import { useI18nStore } from '../../i18n'
import { encodePathSegment, getSessionToken, request, WeftAPIError } from '../client'
import type { SkillProposalDTO } from '../types.gen'
import type { PromptAgentSessionRequest } from './acp'

const BASE = '/api/v1'

export type AgentRunPhase =
  | 'idle'
  | 'context'
  | 'thinking'
  | 'tools'
  | 'synthesizing'
  | 'done'
  | 'error'
  | 'cancelled'

export type AgentRunStepKind = 'phase' | 'tool' | 'step'

export type AgentRunStepStatus =
  | 'running'
  | 'ok'
  | 'error'
  | 'approval_required'
  | 'denied'
  | 'cancelled'

export type AgentRunArtifactKind =
  | 'asset'
  | 'project'
  | 'task'
  | 'topic'
  | 'folder'
  | 'prototype'
  | 'document'
  | string

export interface AgentRunStepDTO {
  id: string
  kind: AgentRunStepKind
  label: string
  tool?: string
  args_summary?: string
  result_preview?: string
  status: AgentRunStepStatus
  duration_ms?: number
  started_at?: string
  finished_at?: string
}

export interface AgentRunArtifactDTO {
  id: string
  kind: AgentRunArtifactKind
  title: string
  action?: 'created' | 'updated' | 'linked' | 'deleted' | string
  href?: string
}

export interface AgentSessionStatusResponse {
  session_id: string
  run_id?: string
  active: boolean
  goal?: string
  last_prompt?: string
  agent_id?: string
  agent_slug?: string
  agent_name?: string
  phase: AgentRunPhase | string
  status: string
  started_at?: string
  updated_at?: string
  finished_at?: string
  duration_ms?: number
  steps: AgentRunStepDTO[]
  artifacts: AgentRunArtifactDTO[]
  queued_count?: number
  error?: string
}

export interface CancelAgentSessionResponse {
  cancelled: boolean
  session_id: string
  run_id?: string
  status?: string
}

export type AgentStreamEventKind =
  | 'phase'
  | 'step'
  | 'tool_start'
  | 'tool_result'
  | 'tool'
  | 'artifact'
  | 'text'
  | 'proposal'
  | 'status'
  | 'cancelled'
  | 'error'
  | 'done'

export interface AgentStreamEventDTO {
  session_id: string
  run_id?: string
  turn_id?: string
  agent_id?: string
  agent_slug?: string
  agent_name?: string
  goal?: string
  kind?: AgentStreamEventKind | string
  phase?: AgentRunPhase | string
  status?: string
  step_id?: string
  step_label?: string
  step_status?: 'running' | 'done' | AgentRunStepStatus | string
  tool_name?: string
  args_summary?: string
  result_preview?: string
  duration_ms?: number
  content?: string
  delta?: string
  message_id?: string
  provider_mode?: string
  queued_count?: number
  artifact?: AgentRunArtifactDTO
  artifacts?: AgentRunArtifactDTO[]
  proposals?: SkillProposalDTO[]
  error?: string
  started_at?: string
  finished_at?: string
  metadata?: Record<string, unknown>
}

export interface MappedAgentRunStep {
  id: string
  kind: AgentRunStepKind
  label: string
  tool?: string
  argsSummary?: string
  resultPreview?: string
  status: AgentRunStepStatus
  durationMs?: number
  startedAt?: number
  finishedAt?: number
}

export interface MappedHydrateRunInput {
  sessionId: string
  runId?: string
  goal?: string
  agentId?: string
  agentName?: string
  phase: AgentRunPhase | string
  startedAt?: string
  updatedAt?: string
  finishedAt?: string
  steps: MappedAgentRunStep[]
  artifacts: AgentRunArtifactDTO[]
  error?: string
  lastPrompt?: string
}

export const agentRunQueryKeys = {
  status: (sessionId: string) => ['agentSessionStatus', sessionId] as const,
}

export function getAgentSessionStatus(
  sessionId: string,
  signal?: AbortSignal,
): Promise<AgentSessionStatusResponse> {
  return request<AgentSessionStatusResponse>(
    `${BASE}/agent/sessions/${encodePathSegment(sessionId)}/status`,
    { signal },
  )
}

/** Stops the turn that runs. With `queue` the messages that wait behind it go too. */
export function cancelAgentSessionRun(sessionId: string, opts: { queue?: boolean } = {}): Promise<CancelAgentSessionResponse> {
  return request<CancelAgentSessionResponse>(
    `${BASE}/agent/sessions/${encodePathSegment(sessionId)}/cancel`,
    { method: 'POST', body: opts.queue ? { queue: true } : {} },
  )
}

function parseIsoMs(iso?: string): number | undefined {
  if (!iso) return undefined
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : undefined
}

export function mapAgentRunStepDTO(step: AgentRunStepDTO): MappedAgentRunStep {
  return {
    id: step.id,
    kind: step.kind,
    label: step.label,
    tool: step.tool,
    argsSummary: step.args_summary,
    resultPreview: step.result_preview,
    status: step.status,
    durationMs: step.duration_ms,
    startedAt: parseIsoMs(step.started_at),
    finishedAt: parseIsoMs(step.finished_at),
  }
}

export function mapSessionStatusToHydrateInput(
  res: AgentSessionStatusResponse,
): MappedHydrateRunInput {
  return {
    sessionId: res.session_id,
    runId: res.run_id,
    goal: res.goal,
    agentId: res.agent_id || res.agent_slug,
    agentName: res.agent_name || res.agent_slug,
    phase: res.phase,
    startedAt: res.started_at,
    updatedAt: res.updated_at,
    finishedAt: res.finished_at,
    steps: (res.steps ?? []).map(mapAgentRunStepDTO),
    artifacts: res.artifacts ?? [],
    error: res.error,
    lastPrompt: res.last_prompt ?? res.goal,
  }
}

export interface StreamAgentMessagesOptions {
  onEvent: (event: AgentStreamEventDTO) => void
  signal?: AbortSignal
}

export async function streamAgentSessionMessages(
  sessionId: string,
  body: PromptAgentSessionRequest,
  options: StreamAgentMessagesOptions,
): Promise<void> {
  const locale = body.locale ?? useI18nStore.getState().locale
  const headers = new Headers({
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    'Accept-Language': locale,
  })
  const token = getSessionToken()
  if (token) headers.set('X-Weft-Token', token)

  const res = await fetch(`${BASE}/agent/sessions/${encodePathSegment(sessionId)}/messages`, {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({ ...body, locale }),
    signal: options.signal,
  })

  if (!res.ok) {
    const raw = await res.json().catch(() => undefined)
    const errObj =
      raw && typeof raw === 'object' && 'error' in raw && typeof raw.error === 'object' && raw.error
        ? (raw.error as { code?: string; message?: string; retryable?: boolean })
        : undefined
    throw new WeftAPIError(res.status, {
      code: errObj?.code || `HTTP_${res.status}`,
      message: errObj?.message || `Request failed with HTTP ${res.status}`,
      retryable: Boolean(errObj?.retryable),
    })
  }

  if (!res.body) return

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let eventName = ''
  let dataLines: string[] = []

  const flushFrame = () => {
    if (dataLines.length === 0) {
      eventName = ''
      return
    }
    const rawData = dataLines.join('\n').trim()
    const currentEvent = eventName.trim()
    eventName = ''
    dataLines = []
    if (!rawData || rawData === '[DONE]') return
    try {
      const parsed = JSON.parse(rawData) as Record<string, unknown>
      const payload = (
        'data' in parsed && parsed.data && typeof parsed.data === 'object'
          ? parsed.data
          : parsed
      ) as AgentStreamEventDTO
      if (!payload.kind && currentEvent) {
        payload.kind = currentEvent
      }
      if (!payload.session_id) {
        payload.session_id = sessionId
      }
      options.onEvent(payload)
    } catch {
      // Ignore malformed SSE comment/data frames.
    }
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (line === '') {
          flushFrame()
        } else if (line.startsWith('event:')) {
          eventName = line.slice(6).trim()
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart())
        }
      }
    }
    if (buffer.trim()) {
      if (buffer.startsWith('data:')) {
        dataLines.push(buffer.slice(5).trimStart())
      }
      flushFrame()
    }
  } finally {
    reader.releaseLock()
  }
}
