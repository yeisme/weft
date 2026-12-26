import { useEffect } from 'react'
import { useQuery, type QueryClient } from '@tanstack/react-query'
import { acpQueryKeys, getAgentSession, type AgentMessageDTO, type AgentSessionDTO, type PromptAgentSessionResponse } from '../../api/endpoints/acp'
import type { AgentChunkEventDTO, AgentStatusEventDTO } from '../../api/sse'
import type { SkillProposalDTO } from '../../api/types.gen'
import { useUIStore } from '../../state/ui'

export interface StreamStep {
  id: string
  label?: string
  kind: 'step' | 'tool'
  done: boolean
  toolName?: string
  detail?: string
  status?: string
  durationMs?: number
  outputPreview?: string
}
export type TurnExecution = Pick<AgentMessageDTO, 'agent_id' | 'provider_id' | 'model' | 'provider_mode'>
export interface StreamTurn {
  execution?: TurnExecution
  status: string
  steps: StreamStep[]
  text: string
  proposals: SkillProposalDTO[]
  messageId?: string
  runId?: string
  afterMessageId?: string
  startedWithHistory: boolean
  error?: string
}

export interface SessionStream {
  turns: StreamTurn[]
  queued: number
  queueRevision: number
}
const empty: SessionStream = { turns: [], queued: 0, queueRevision: 0 }
export const streamKey = (sessionId: string | null) => ['agentStream', sessionId] as const

export function readStream(qc: QueryClient, sid: string) {
  return qc.getQueryData<SessionStream>(streamKey(sid)) ?? empty
}

export function useSessionStream(sid: string | null, fallbackStatus?: string) {
  const { data = empty } = useQuery<SessionStream>({
    queryKey: streamKey(sid),
    queryFn: () => empty,
    initialData: empty,
    enabled: false,
  })
  const latest = data.turns.at(-1)
  const running = !!sid && (latest?.status ?? fallbackStatus) === 'running'
  useEffect(() => {
    const ui = useUIStore.getState()
    if (ui.activeSessionId === sid && (latest || fallbackStatus)) ui.setAgentStreaming(running)
  }, [sid, running, latest, fallbackStatus])
  return { turns: data.turns, queued: data.queued, running }
}

function freshTurn(qc: QueryClient, sid: string): StreamTurn {
  const messages = qc.getQueryData<AgentSessionDTO>(acpQueryKeys.session(sid))?.messages
  return {
    status: 'running', steps: [], text: '', proposals: [],
    afterMessageId: messages?.at(-1)?.id, startedWithHistory: messages !== undefined,
  }
}

function mergeChunk(turn: StreamTurn, event: AgentChunkEventDTO): StreamTurn {
  const next = { ...turn, messageId: event.message_id || turn.messageId, runId: event.run_id || turn.runId }
  if (event.kind === 'step' || event.kind === 'tool') {
    const isTool = event.kind === 'tool'
    const meta = (event.metadata ?? {}) as Record<string, unknown>
    // The title is the action. A tool's `content` is its output, so it only titles a row that has nothing else.
    const label = event.step_label || event.tool_name || event.content || event.delta
    const id = isTool
      ? event.step_id || `tool-${next.steps.length}-${event.tool_name || 'call'}`
      : event.step_id || label || event.kind
    // A call reported again, as when it is refused after being announced, updates its own row.
    const previous = next.steps.find((step) => step.id === id && (!isTool || step.kind === 'tool'))
    const output = [meta.output_preview, event.result_preview, event.content].find(
      (text): text is string => typeof text === 'string' && text !== '',
    )
    // The daemon puts a tool's status in `step_status`; some payloads only carry it in the metadata.
    const status = event.step_status ?? (typeof meta.status === 'string' ? meta.status : undefined)
    const durationMs = typeof meta.duration_ms === 'number' ? meta.duration_ms : undefined
    const step: StreamStep = {
      id,
      kind: event.kind as StreamStep['kind'],
      label: label || previous?.label,
      done: isTool ? true : event.step_status === 'done',
      toolName: event.tool_name || previous?.toolName,
      detail: isTool ? event.content : undefined,
      status: status ?? previous?.status,
      durationMs: durationMs ?? previous?.durationMs,
      outputPreview: (output !== label ? output : undefined) ?? previous?.outputPreview,
    }
    next.steps = previous ? next.steps.map((s) => s.id === id ? step : s) : [...next.steps, step]
  } else if (event.kind === 'text' || !event.kind) {
    next.text += event.delta ?? event.content ?? ''
  }
  if (event.proposals?.length) {
    const proposals = new Map(next.proposals.map((p) => [p.id, p]))
    for (const p of event.proposals) proposals.set(p.id, p)
    next.proposals = [...proposals.values()]
  }
  return next
}

export function recordAgentEvent(qc: QueryClient, event: (AgentChunkEventDTO | AgentStatusEventDTO) & TurnExecution & { run_id?: string }) {
  const sid = event.session_id
  if (!sid) return
  const current = readStream(qc, sid)
  const previous = current.turns.at(-1)
  const isStatus = 'status' in event
  const status = isStatus ? event.status : event.kind === 'error' ? 'error' : event.kind === 'done' ? 'completed' : 'running'
  // Words can come after the answer was fetched whole. They do not start a finished run again: only a research goes on
  // under the id it had, and it says so with its status.
  if (!isStatus && status === 'running' && event.run_id && event.run_id === previous?.runId && previous.status !== 'running') return
  const newTurn = !previous || (previous.status !== 'running' && status === 'running')
  const base = newTurn ? freshTurn(qc, sid) : previous
  const turn = isStatus ? { ...base, messageId: event.message_id || base.messageId, error: event.error || base.error } : mergeChunk(base, event)
  turn.status = status
  turn.runId = event.run_id || base.runId
  const previousTarget = event.run_id && event.run_id !== base.runId ? undefined : base.execution
  turn.execution = {
    agent_id: event.agent_id ?? previousTarget?.agent_id,
    provider_id: event.provider_id ?? previousTarget?.provider_id,
    model: event.model ?? previousTarget?.model,
    provider_mode: event.provider_mode ?? previousTarget?.provider_mode,
  }
  if (status === 'completed') turn.steps = turn.steps.map((s) => ({ ...s, done: true }))
  const remaining = isStatus ? event.queued_count : undefined
  const queued = remaining ?? (newTurn ? Math.max(0, current.queued - 1) : current.queued)
  qc.setQueryData<SessionStream>(streamKey(sid), {
    turns: [...(newTurn ? current.turns : current.turns.slice(0, -1)), turn],
    queueRevision: current.queueRevision + (remaining !== undefined || (previous && (newTurn || previous.status !== status)) ? 1 : 0),
    queued,
  })
  const ui = useUIStore.getState()
  if (ui.activeSessionId === sid) ui.setAgentStreaming(status === 'running')
}

// Events may arrive before the HTTP acknowledgement, including a terminal event.
export function acceptPrompt(qc: QueryClient, sid: string, res: PromptAgentSessionResponse, before: SessionStream) {
  const current = readStream(qc, sid)
  if (res.queued) {
    // Without a turn of its own the message went into the research that runs. It was taken, so nothing waits.
    const waiting = res.queued_count ?? current.queued + (res.turn_id ? 1 : 0)
    if (before.queueRevision === current.queueRevision) {
      qc.setQueryData(streamKey(sid), { ...current, queued: waiting, queueRevision: current.queueRevision + 1 })
    }
  } else if (current === before) {
    recordAgentEvent(qc, { session_id: sid, status: res.session?.status ?? res.status ?? 'running', queued_count: res.queued_count })
  }
  void qc.invalidateQueries({ queryKey: acpQueryKeys.session(sid) })
  void qc.invalidateQueries({ queryKey: acpQueryKeys.sessions })
}

export async function refreshAgentSession(qc: QueryClient, sid: string, signal: AbortSignal) {
  const before = readStream(qc, sid)
  const session = await getAgentSession(sid, signal)
  const active = before.turns.at(-1)
  // Reconcile a missed terminal event without rolling back chunks received during the GET. A turn that has ended keeps
  // its end: the last answer may be that of a later run, of which nothing was heard here.
  const last = session.messages?.at(-1)
  const ofAnother = Boolean(last?.run_id && active?.runId && last.run_id !== active.runId)
  const finalId = session.status !== 'running' && last?.role === 'assistant' && !ofAnother ? last.id : undefined
  const open = active?.status === 'running' || session.status === 'running'
  if (active && before === readStream(qc, sid) && session.status &&
      ((open && session.status !== active.status) || (finalId && !active.messageId))) {
    recordAgentEvent(qc, {
      session_id: sid, status: session.status,
      message_id: finalId,
    })
  }
  return session
}

export function markProposalApplied(qc: QueryClient, sid: string, proposalId: string) {
  const current = readStream(qc, sid)
  qc.setQueryData<SessionStream>(streamKey(sid), {
    ...current, turns: current.turns.map((turn) => ({
      ...turn, proposals: turn.proposals.map((p) => p.id === proposalId ? { ...p, applied: true } : p),
    })),
  })
}

function matchStreamTurns(messages: AgentMessageDTO[], turns: StreamTurn[]) {
  const matched = new Map<string, StreamTurn>()
  for (const turn of turns) {
    const after = messages.findIndex((m) => m.id === turn.afterMessageId)
    const candidates = messages.slice(after + 1).filter((m) => m.role === 'assistant' && !matched.has(m.id))
    if (turn.messageId) {
      const saved = messages.find((m) => m.id === turn.messageId && m.role === 'assistant')
      if (saved) matched.set(saved.id, turn)
      continue
    }
    const match = candidates.find((m) => (turn.runId && m.run_id === turn.runId)
      || (turn.text && turn.text === m.content_markdown)
      || turn.proposals.some((p) => m.proposals?.some((saved) => saved.id === p.id)))
      ?? (turn.status !== 'running' && turn.startedWithHistory ? candidates[0] : undefined)
    if (match) matched.set(match.id, turn)
  }
  return matched
}

export function threadMessages(messages: AgentMessageDTO[], turns: StreamTurn[], sid: string, running: boolean) {
  const matched = matchStreamTurns(messages, turns)
  const reconciled = new Set(matched.values())
  const visible = messages.map((saved) => {
    const turn = matched.get(saved.id)
    if (!turn) return { msg: saved, turn }
    const live = turn.status === 'running'
    const proposals = new Map(turn.proposals.map((p) => [p.id, p]))
    for (const p of saved.proposals ?? []) {
      proposals.set(p.id, proposals.get(p.id)?.applied ? { ...p, applied: true } : p)
    }
    const msg = {
      ...turn.execution, ...saved, content_markdown: live && turn.text ? turn.text : saved.content_markdown || turn.text,
      run_id: saved.run_id || turn.runId, proposals: [...proposals.values()],
    }
    return { msg, turn }
  })
  const pending: StreamTurn[] = !turns.length && running
    ? [{ status: 'running', text: '', steps: [], proposals: [], startedWithHistory: false }] : turns
  pending.forEach((turn, index) => {
    if (reconciled.has(turn)) return
    if (turn.status === 'completed' && !turn.steps.length && !turn.text && !turn.proposals.length) return
    visible.push({ turn, msg: {
      id: turn.messageId ?? `stream-${sid}-${index}`, session_id: sid,
      ...turn.execution, role: 'assistant', content_markdown: turn.text, proposals: turn.proposals, run_id: turn.runId, created_at: '',
    } })
  })
  return visible
}
