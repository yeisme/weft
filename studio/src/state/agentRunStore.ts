import { create } from 'zustand'
import type { AgentStreamEventDTO } from '../api/endpoints/agents'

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

export interface AgentRunStep {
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

export interface AgentRunStepInput {
  id: string
  kind?: AgentRunStepKind
  label?: string
  tool?: string
  argsSummary?: string
  resultPreview?: string
  status?: AgentRunStepStatus
  durationMs?: number
  startedAt?: number
  finishedAt?: number
}

export interface AgentRunArtifact {
  id: string
  kind: AgentRunArtifactKind
  title: string
  action?: 'created' | 'updated' | 'linked' | 'deleted' | string
  href?: string
}

export interface ActiveAgentRun {
  sessionId: string
  runId: string
  goal: string
  agentId?: string
  agentName?: string
  phase: AgentRunPhase
  startedAt: number
  updatedAt: number
  finishedAt?: number
  steps: AgentRunStep[]
  artifacts: AgentRunArtifact[]
  error?: string
  lastPrompt?: string
}

export interface StartAgentRunInput {
  sessionId: string
  runId?: string
  goal: string
  agentId?: string
  agentName?: string
  phase?: AgentRunPhase
  startedAt?: number
  lastPrompt?: string
}

export interface UpdateAgentPhaseMeta {
  runId?: string
  goal?: string
  agentId?: string
  agentName?: string
  label?: string
  error?: string
}

export interface FinishAgentRunMeta {
  runId?: string
  error?: string
  finishedAt?: number
}

export interface HydrateAgentRunInput {
  sessionId: string
  runId?: string
  goal?: string
  agentId?: string
  agentName?: string
  phase?: AgentRunPhase | string
  startedAt?: number | string
  updatedAt?: number | string
  finishedAt?: number | string | null
  steps?: AgentRunStepInput[]
  artifacts?: AgentRunArtifact[]
  error?: string
  lastPrompt?: string
}

export interface AgentRunStoreState {
  runsBySession: Record<string, ActiveAgentRun>
  activeSessionId: string | null
  activeRun: ActiveAgentRun | null
  dismissedRunIds: Record<string, true>
  startRun: (input: StartAgentRunInput) => ActiveAgentRun
  updatePhase: (sessionId: string, phase: AgentRunPhase, meta?: UpdateAgentPhaseMeta) => void
  upsertStep: (sessionId: string, step: AgentRunStepInput) => void
  addArtifact: (sessionId: string, artifact: AgentRunArtifact) => void
  finishRun: (
    sessionId: string,
    phase: 'done' | 'error' | 'cancelled',
    meta?: FinishAgentRunMeta,
  ) => void
  hydrateRun: (input: HydrateAgentRunInput) => ActiveAgentRun | null
  clearRun: (sessionId?: string) => void
  dismissRunStrip: (runId: string) => void
}

let runSeq = 0

export function isAgentRunRunning(phase: AgentRunPhase | string | null | undefined): boolean {
  return (
    phase === 'context' ||
    phase === 'thinking' ||
    phase === 'tools' ||
    phase === 'synthesizing'
  )
}

export function isAgentRunTerminal(phase: AgentRunPhase | string | null | undefined): boolean {
  return phase === 'done' || phase === 'error' || phase === 'cancelled'
}

export function normalizeAgentRunPhase(raw?: string | null): AgentRunPhase {
  switch ((raw ?? '').trim().toLowerCase()) {
    case 'context':
      return 'context'
    case 'thinking':
    case 'running':
    case 'queued':
    case 'planning':
      return 'thinking'
    case 'tools':
    case 'tool':
    case 'executing':
      return 'tools'
    case 'synthesizing':
    case 'streaming':
    case 'writing':
      return 'synthesizing'
    case 'done':
    case 'completed':
    case 'complete':
    case 'ok':
      return 'done'
    case 'error':
    case 'failed':
      return 'error'
    case 'cancelled':
    case 'canceled':
    case 'aborted':
      return 'cancelled'
    default:
      return 'idle'
  }
}

function parseTimestamp(value: number | string | null | undefined, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

/**
 * The one reading of a step status from the daemon, shared by every path that shows a step. A missing status
 * takes `fallback`, which depends on the event. A status Studio does not know ends the step without claiming
 * success or failure: it reads as cancelled, which no later settling turns into a success.
 */
export function parseStepStatus(raw: string | undefined, fallback: AgentRunStepStatus): AgentRunStepStatus {
  switch ((raw ?? '').trim().toLowerCase()) {
    case '':
      return fallback
    case 'running':
    case 'pending':
    case 'in_progress':
      return 'running'
    case 'ok':
    case 'done':
    case 'completed':
    case 'success':
      return 'ok'
    case 'error':
    case 'failed':
      return 'error'
    case 'approval_required':
    case 'awaiting_approval':
    case 'pending_approval':
      return 'approval_required'
    case 'denied':
      return 'denied'
    case 'cancelled':
    case 'canceled':
    default:
      return 'cancelled'
  }
}

function buildStep(input: AgentRunStepInput, existing: AgentRunStep | undefined, now: number): AgentRunStep {
  const status = input.status ? parseStepStatus(input.status, 'running') : existing?.status ?? 'running'
  const startedAt = input.startedAt ?? existing?.startedAt ?? now
  const finishedAt =
    input.finishedAt ??
    existing?.finishedAt ??
    (status !== 'running' ? now : undefined)
  const durationMs =
    input.durationMs ??
    existing?.durationMs ??
    (finishedAt !== undefined && startedAt !== undefined
      ? Math.max(0, finishedAt - startedAt)
      : undefined)
  return {
    id: input.id,
    kind: input.kind ?? existing?.kind ?? (input.tool ? 'tool' : 'step'),
    label: input.label?.trim() || existing?.label || input.tool || input.id,
    tool: input.tool ?? existing?.tool,
    argsSummary: input.argsSummary ?? existing?.argsSummary,
    resultPreview: input.resultPreview ?? existing?.resultPreview,
    status,
    durationMs,
    startedAt,
    finishedAt,
  }
}

function mergeArtifacts(
  current: AgentRunArtifact[],
  incoming: AgentRunArtifact[],
): AgentRunArtifact[] {
  if (incoming.length === 0) return current
  const next = [...current]
  for (const item of incoming) {
    if (!item.id) continue
    const key = `${item.kind}:${item.id}`
    const idx = next.findIndex((a) => `${a.kind}:${a.id}` === key)
    if (idx >= 0) {
      next[idx] = { ...next[idx], ...item }
    } else {
      next.push(item)
    }
  }
  return next
}

function pickActiveRun(
  runsBySession: Record<string, ActiveAgentRun>,
  preferredSessionId: string | null,
): ActiveAgentRun | null {
  const runs = Object.values(runsBySession).filter((r) => r.phase !== 'idle')
  if (runs.length === 0) return null
  const running = runs.filter((r) => isAgentRunRunning(r.phase))
  if (running.length > 0) {
    if (preferredSessionId) {
      const preferred = running.find((r) => r.sessionId === preferredSessionId)
      if (preferred) return preferred
    }
    return running.reduce((best, cur) => (cur.updatedAt >= best.updatedAt ? cur : best))
  }
  if (preferredSessionId && runsBySession[preferredSessionId]?.phase !== 'idle') {
    return runsBySession[preferredSessionId]
  }
  return runs.reduce((best, cur) => (cur.updatedAt >= best.updatedAt ? cur : best))
}

function makeDefaultRun(sessionId: string, now: number, runId?: string): ActiveAgentRun {
  return {
    sessionId,
    runId: runId?.trim() || `run-${now}-${++runSeq}`,
    goal: '',
    phase: 'context',
    startedAt: now,
    updatedAt: now,
    steps: [],
    artifacts: [],
  }
}

export function selectActiveRun(state: AgentRunStoreState): ActiveAgentRun | null {
  return state.activeRun
}

export function selectRunBySession(
  sessionId: string | null | undefined,
): (state: AgentRunStoreState) => ActiveAgentRun | null {
  return (state) => (sessionId ? state.runsBySession[sessionId] ?? null : null)
}

export const useAgentRunStore = create<AgentRunStoreState>((set) => ({
  runsBySession: {},
  activeSessionId: null,
  activeRun: null,
  dismissedRunIds: {},

  startRun: (input) => {
    const now = input.startedAt ?? Date.now()
    const runId = input.runId?.trim() || `run-${now}-${++runSeq}`
    const run: ActiveAgentRun = {
      sessionId: input.sessionId,
      runId,
      goal: input.goal.trim(),
      agentId: input.agentId,
      agentName: input.agentName,
      phase: input.phase ?? 'context',
      startedAt: now,
      updatedAt: now,
      steps: [],
      artifacts: [],
      lastPrompt: input.lastPrompt ?? input.goal,
    }
    set((s) => {
      const runsBySession = { ...s.runsBySession, [input.sessionId]: run }
      const dismissedRunIds = { ...s.dismissedRunIds }
      delete dismissedRunIds[runId]
      return {
        runsBySession,
        activeSessionId: input.sessionId,
        activeRun: pickActiveRun(runsBySession, input.sessionId),
        dismissedRunIds,
      }
    })
    return run
  },

  updatePhase: (sessionId, phase, meta) => {
    if (!sessionId) return
    const now = Date.now()
    set((s) => {
      const existing = s.runsBySession[sessionId]
      const base = existing ?? makeDefaultRun(sessionId, now, meta?.runId)
      const isNewRun = Boolean(meta?.runId && existing && existing.runId !== meta.runId && isAgentRunTerminal(existing.phase))
      const target = isNewRun ? makeDefaultRun(sessionId, now, meta?.runId) : base
      const terminal = isAgentRunTerminal(phase)
      const nextRun: ActiveAgentRun = {
        ...target,
        runId: meta?.runId?.trim() || target.runId,
        goal: meta?.goal?.trim() || target.goal,
        agentId: meta?.agentId ?? target.agentId,
        agentName: meta?.agentName ?? target.agentName,
        phase,
        updatedAt: now,
        finishedAt: terminal ? (target.finishedAt ?? now) : undefined,
        error: meta?.error !== undefined ? meta.error : target.error,
      }
      if (meta?.label?.trim()) {
        const phaseStepId = `phase:${phase}`
        const prevStep = nextRun.steps.find((st) => st.id === phaseStepId)
        const phaseStep = buildStep(
          {
            id: phaseStepId,
            kind: 'phase',
            label: meta.label.trim(),
            status: terminal ? (phase === 'done' ? 'ok' : phase === 'cancelled' ? 'cancelled' : 'error') : 'running',
          },
          prevStep,
          now,
        )
        nextRun.steps = prevStep
          ? nextRun.steps.map((st) => (st.id === phaseStepId ? phaseStep : st))
          : [...nextRun.steps, phaseStep]
      }
      const runsBySession = { ...s.runsBySession, [sessionId]: nextRun }
      return {
        runsBySession,
        activeSessionId: sessionId,
        activeRun: pickActiveRun(runsBySession, sessionId),
      }
    })
  },

  upsertStep: (sessionId, stepInput) => {
    if (!sessionId || !stepInput.id) return
    const now = Date.now()
    set((s) => {
      const base = s.runsBySession[sessionId] ?? makeDefaultRun(sessionId, now)
      const existing = base.steps.find((st) => st.id === stepInput.id)
      const nextStep = buildStep(stepInput, existing, now)
      const steps = existing
        ? base.steps.map((st) => (st.id === stepInput.id ? nextStep : st))
        : [...base.steps, nextStep]
      const nextPhase =
        nextStep.kind === 'tool' && nextStep.status === 'running' && isAgentRunRunning(base.phase)
          ? 'tools'
          : base.phase
      const nextRun: ActiveAgentRun = {
        ...base,
        phase: nextPhase,
        updatedAt: now,
        steps,
      }
      const runsBySession = { ...s.runsBySession, [sessionId]: nextRun }
      return {
        runsBySession,
        activeSessionId: s.activeSessionId ?? sessionId,
        activeRun: pickActiveRun(runsBySession, s.activeSessionId ?? sessionId),
      }
    })
  },

  addArtifact: (sessionId, artifact) => {
    if (!sessionId || !artifact.id) return
    const now = Date.now()
    set((s) => {
      const base = s.runsBySession[sessionId] ?? makeDefaultRun(sessionId, now)
      const nextRun: ActiveAgentRun = {
        ...base,
        updatedAt: now,
        artifacts: mergeArtifacts(base.artifacts, [artifact]),
      }
      const runsBySession = { ...s.runsBySession, [sessionId]: nextRun }
      return {
        runsBySession,
        activeRun: pickActiveRun(runsBySession, s.activeSessionId ?? sessionId),
      }
    })
  },

  finishRun: (sessionId, phase, meta) => {
    if (!sessionId) return
    const now = meta?.finishedAt ?? Date.now()
    const finalStepStatus: AgentRunStepStatus =
      phase === 'done' ? 'ok' : phase === 'cancelled' ? 'cancelled' : 'error'
    set((s) => {
      const base = s.runsBySession[sessionId] ?? makeDefaultRun(sessionId, now, meta?.runId)
      const steps = base.steps.map((st) =>
        st.status === 'running'
          ? {
              ...st,
              status: finalStepStatus,
              finishedAt: st.finishedAt ?? now,
              durationMs:
                st.durationMs ??
                (st.startedAt !== undefined ? Math.max(0, now - st.startedAt) : undefined),
            }
          : st,
      )
      const nextRun: ActiveAgentRun = {
        ...base,
        runId: meta?.runId?.trim() || base.runId,
        phase,
        updatedAt: now,
        finishedAt: now,
        error: meta?.error ?? (phase === 'done' ? undefined : base.error),
        steps,
      }
      const runsBySession = { ...s.runsBySession, [sessionId]: nextRun }
      return {
        runsBySession,
        activeSessionId: sessionId,
        activeRun: pickActiveRun(runsBySession, sessionId),
      }
    })
  },

  hydrateRun: (input) => {
    if (!input.sessionId) return null
    const now = Date.now()
    const phase = normalizeAgentRunPhase(input.phase)
    if (phase === 'idle' && !input.runId && !(input.steps?.length || input.artifacts?.length)) {
      return null
    }
    let result: ActiveAgentRun | null = null
    set((s) => {
      const existing = s.runsBySession[input.sessionId]
      const sameRun = Boolean(existing && input.runId && existing.runId === input.runId)
      const startedAt = parseTimestamp(input.startedAt, sameRun ? existing!.startedAt : now)
      const updatedAt = parseTimestamp(input.updatedAt, now)
      const terminal = isAgentRunTerminal(phase)
      const finishedAt =
        input.finishedAt !== undefined && input.finishedAt !== null
          ? parseTimestamp(input.finishedAt, updatedAt)
          : terminal
            ? (sameRun ? existing?.finishedAt : undefined) ?? updatedAt
            : undefined

      const baseSteps = sameRun ? existing!.steps : []
      let steps = baseSteps
      if (input.steps?.length) {
        const merged = [...baseSteps]
        for (const rawStep of input.steps) {
          if (!rawStep.id) continue
          const prevIdx = merged.findIndex((st) => st.id === rawStep.id)
          const built = buildStep(rawStep, prevIdx >= 0 ? merged[prevIdx] : undefined, startedAt)
          if (prevIdx >= 0) merged[prevIdx] = built
          else merged.push(built)
        }
        steps = merged
      }

      const artifacts = mergeArtifacts(
        sameRun ? existing!.artifacts : [],
        input.artifacts ?? [],
      )

      const nextRun: ActiveAgentRun = {
        sessionId: input.sessionId,
        runId: input.runId?.trim() || (sameRun ? existing!.runId : `run-${startedAt}-${++runSeq}`),
        goal: input.goal?.trim() || (sameRun ? existing!.goal : ''),
        agentId: input.agentId ?? (sameRun ? existing!.agentId : undefined),
        agentName: input.agentName ?? (sameRun ? existing!.agentName : undefined),
        phase,
        startedAt,
        updatedAt,
        finishedAt,
        steps,
        artifacts,
        error: input.error ?? (terminal && phase !== 'done' ? existing?.error : undefined),
        lastPrompt: input.lastPrompt ?? (sameRun ? existing?.lastPrompt : input.goal),
      }
      result = nextRun
      const runsBySession = { ...s.runsBySession, [input.sessionId]: nextRun }
      return {
        runsBySession,
        activeSessionId: isAgentRunRunning(phase) ? input.sessionId : (s.activeSessionId ?? input.sessionId),
        activeRun: pickActiveRun(runsBySession, isAgentRunRunning(phase) ? input.sessionId : s.activeSessionId),
      }
    })
    return result
  },

  clearRun: (sessionId) => {
    set((s) => {
      if (!sessionId) {
        return {
          runsBySession: {},
          activeSessionId: null,
          activeRun: null,
          dismissedRunIds: {},
        }
      }
      const runsBySession = { ...s.runsBySession }
      const removed = runsBySession[sessionId]
      delete runsBySession[sessionId]
      const dismissedRunIds = { ...s.dismissedRunIds }
      if (removed) delete dismissedRunIds[removed.runId]
      const nextSession = s.activeSessionId === sessionId ? null : s.activeSessionId
      return {
        runsBySession,
        activeSessionId: nextSession,
        activeRun: pickActiveRun(runsBySession, nextSession),
        dismissedRunIds,
      }
    })
  },

  dismissRunStrip: (runId) => {
    if (!runId) return
    set((s) => ({
      dismissedRunIds: { ...s.dismissedRunIds, [runId]: true },
    }))
  },
}))

/**
 * Applies a live `agent.chunk` or `agent.status` SSE event into `useAgentRunStore`
 * without creating synthetic `phase:*` step rows.
 */
export function applyAgentSSEToRunStore(
  evt: AgentStreamEventDTO,
  isStatusEvent = false,
): void {
  const sid = evt.session_id
  if (!sid) return
  const store = useAgentRunStore.getState()
  const meta = (evt.metadata ?? {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  const agentName = evt.agent_name || evt.agent_slug
  const known = store.runsBySession[sid]
  const ends = evt.kind === 'done' || evt.kind === 'cancelled' || evt.kind === 'error'
  // What comes late about a run that has ended does not start it again. Only its status can say that it goes on.
  if (!isStatusEvent && evt.kind !== 'status' && !ends && evt.run_id && evt.run_id === known?.runId && isAgentRunTerminal(known.phase)) return
  const phaseMeta = { runId: evt.run_id, goal: evt.goal, agentId: evt.agent_id, agentName }

  const ensureFreshRun = (phase: AgentRunPhase) => {
    const cur = store.runsBySession[sid]
    if (
      cur &&
      isAgentRunTerminal(cur.phase) &&
      (!evt.run_id || evt.run_id !== cur.runId)
    ) {
      store.startRun({
        sessionId: sid,
        runId: evt.run_id,
        goal: evt.goal || '',
        agentId: evt.agent_id,
        agentName,
        phase,
      })
    }
  }

  const pushArtifacts = () => {
    const list: AgentRunArtifact[] = [
      ...(evt.artifact ? [evt.artifact] : []),
      ...(Array.isArray(evt.artifacts) ? evt.artifacts : []),
      ...(meta.artifact && typeof meta.artifact === 'object'
        ? [meta.artifact as AgentRunArtifact]
        : []),
      ...(Array.isArray(meta.artifacts) ? (meta.artifacts as AgentRunArtifact[]) : []),
    ]
    for (const art of list) {
      if (art?.id) store.addArtifact(sid, art)
    }
  }

  const applyPhase = (raw?: string, keepIfRunning = false) => {
    const phase = normalizeAgentRunPhase(raw)
    if (phase === 'done' || phase === 'error' || phase === 'cancelled') {
      pushArtifacts()
      store.finishRun(sid, phase, { runId: evt.run_id, error: evt.error })
      return
    }
    if (phase === 'idle') return
    ensureFreshRun(phase)
    const cur = useAgentRunStore.getState().runsBySession[sid]
    const resolved = keepIfRunning && cur && isAgentRunRunning(cur.phase) ? cur.phase : phase
    store.updatePhase(sid, resolved, phaseMeta)
  }

  const upsertFromEvent = (stepKind: 'tool' | 'step', status: AgentRunStepStatus) => {
    const tool =
      stepKind === 'tool'
        ? evt.tool_name || evt.step_label || evt.content || 'tool'
        : undefined
    const id = evt.step_id || (tool ? `tool:${tool}` : evt.step_label || 'step')
    store.upsertStep(sid, {
      id,
      kind: stepKind,
      tool,
      label: evt.step_label || evt.content || evt.delta || tool,
      status,
      argsSummary: evt.args_summary ?? str(meta.args_summary),
      durationMs: evt.duration_ms ?? num(meta.duration_ms),
      resultPreview:
        evt.result_preview ?? str(meta.result_preview) ?? str(meta.output_preview),
    })
  }

  if (isStatusEvent || evt.kind === 'status') {
    applyPhase(evt.phase || evt.status, !evt.phase)
    pushArtifacts()
    return
  }

  const kind = evt.kind
  if (kind === 'done' || kind === 'cancelled' || kind === 'error') {
    if (kind === 'done') pushArtifacts()
    store.finishRun(sid, kind, {
      runId: evt.run_id,
      error: kind === 'error' ? evt.error || evt.content || evt.delta : undefined,
    })
  } else if (kind === 'phase') {
    applyPhase(evt.phase || evt.status || evt.content, false)
  } else if (kind === 'tool_start') {
    applyPhase('tools')
    upsertFromEvent('tool', 'running')
  } else if (kind === 'tool' || kind === 'tool_result') {
    upsertFromEvent(
      'tool',
      parseStepStatus(evt.step_status ?? evt.status ?? str(meta.status), 'ok'),
    )
    pushArtifacts()
  } else if (kind === 'step') {
    const status = parseStepStatus(
      evt.step_status ?? evt.status ?? str(meta.status),
      'running',
    )
    if (status === 'running') {
      ensureFreshRun(evt.phase ? normalizeAgentRunPhase(evt.phase) : 'thinking')
    }
    if (evt.phase) applyPhase(evt.phase)
    upsertFromEvent('step', status)
    pushArtifacts()
  } else if (kind === 'artifact') {
    pushArtifacts()
  } else if ((kind === 'text' || !kind) && (evt.delta || evt.content)) {
    const cur = store.runsBySession[sid]
    if (cur && isAgentRunRunning(cur.phase) && cur.phase !== 'synthesizing') {
      store.updatePhase(sid, 'synthesizing', { runId: evt.run_id })
    }
  }
}
