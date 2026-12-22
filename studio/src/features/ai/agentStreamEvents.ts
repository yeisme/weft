import type { AgentStreamEventDTO } from '../../api/endpoints/agents'
import {
  isAgentRunRunning, normalizeAgentRunPhase, useAgentRunStore,
  type AgentRunArtifact, type AgentRunPhase, type AgentRunStepStatus,
} from '../../state/agentRunStore'

function parseStepStatus(raw?: string, fallback: AgentRunStepStatus = 'running'): AgentRunStepStatus {
  const v = (raw ?? '').trim().toLowerCase()
  if (v === 'ok' || v === 'done' || v === 'completed' || v === 'success') return 'ok'
  if (v === 'error' || v === 'failed') return 'error'
  if (v === 'approval_required' || v === 'awaiting_approval' || v === 'pending_approval') return 'approval_required'
  if (v === 'cancelled' || v === 'canceled') return 'cancelled'
  return v === 'running' ? 'running' : fallback
}

export function applyAgentStreamEventToStore(evt: AgentStreamEventDTO, isStatusEvent = false): void {
  const sid = evt.session_id
  if (!sid) return
  const store = useAgentRunStore.getState()
  const meta = (evt.metadata ?? {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  const agentName = evt.agent_name || evt.agent_slug
  const phaseMeta = { runId: evt.run_id, goal: evt.goal, agentId: evt.agent_id, agentName }
  const ensureFreshRun = (phase: AgentRunPhase) => {
    const cur = store.runsBySession[sid]
    if (cur && (cur.phase === 'done' || cur.phase === 'error' || cur.phase === 'cancelled') && (!evt.run_id || evt.run_id !== cur.runId)) {
      store.startRun({ sessionId: sid, runId: evt.run_id, goal: evt.goal || '', agentId: evt.agent_id, agentName, phase })
    }
  }
  const pushArtifacts = () => {
    const list: AgentRunArtifact[] = [
      ...(evt.artifact ? [evt.artifact] : []), ...(Array.isArray(evt.artifacts) ? evt.artifacts : []),
      ...(meta.artifact && typeof meta.artifact === 'object' ? [meta.artifact as AgentRunArtifact] : []),
      ...(Array.isArray(meta.artifacts) ? (meta.artifacts as AgentRunArtifact[]) : []),
    ]
    for (const art of list) if (art?.id) store.addArtifact(sid, art)
  }
  const applyPhase = (raw?: string, keepIfRunning = false) => {
    const phase = normalizeAgentRunPhase(raw)
    if (phase === 'done' || phase === 'error' || phase === 'cancelled') { pushArtifacts(); store.finishRun(sid, phase, { runId: evt.run_id, error: evt.error }); return }
    if (phase === 'idle') return
    ensureFreshRun(phase)
    const cur = store.runsBySession[sid]
    store.updatePhase(sid, keepIfRunning && cur && isAgentRunRunning(cur.phase) ? cur.phase : phase, phaseMeta)
  }
  const upsertFromEvent = (stepKind: 'tool' | 'step', status: AgentRunStepStatus) => {
    const tool = stepKind === 'tool' ? (evt.tool_name || evt.step_label || evt.content || 'tool') : undefined
    const id = evt.step_id || (tool ? `tool:${tool}` : evt.step_label || 'step')
    store.upsertStep(sid, {
      id, kind: stepKind, tool, label: evt.step_label || evt.content || evt.delta || tool, status,
      argsSummary: evt.args_summary ?? str(meta.args_summary), durationMs: evt.duration_ms ?? num(meta.duration_ms),
      resultPreview: evt.result_preview ?? str(meta.result_preview) ?? str(meta.output_preview),
    })
  }
  if (isStatusEvent || evt.kind === 'status') { applyPhase(evt.phase || evt.status, !evt.phase); pushArtifacts(); return }
  const kind = evt.kind
  if (kind === 'done' || kind === 'cancelled' || kind === 'error') {
    if (kind === 'done') pushArtifacts()
    store.finishRun(sid, kind, { runId: evt.run_id, error: kind === 'error' ? (evt.error || evt.content || evt.delta) : undefined })
  } else if (kind === 'phase') applyPhase(evt.phase || evt.status || evt.content, false)
  else if (kind === 'tool_start') { applyPhase('tools'); upsertFromEvent('tool', 'running') }
  else if (kind === 'tool' || kind === 'tool_result') { upsertFromEvent('tool', parseStepStatus(evt.step_status ?? evt.status ?? str(meta.status), 'ok')); pushArtifacts() }
  else if (kind === 'step') {
    const status = parseStepStatus(evt.step_status ?? evt.status ?? str(meta.status), 'running')
    if (status === 'running') ensureFreshRun(evt.phase ? normalizeAgentRunPhase(evt.phase) : 'thinking')
    if (evt.phase) applyPhase(evt.phase)
    upsertFromEvent('step', status); pushArtifacts()
  } else if (kind === 'artifact') pushArtifacts()
  else if ((kind === 'text' || !kind) && (evt.delta || evt.content)) {
    const cur = store.runsBySession[sid]
    if (cur && isAgentRunRunning(cur.phase) && cur.phase !== 'synthesizing') store.updatePhase(sid, 'synthesizing', { runId: evt.run_id })
  }
}

