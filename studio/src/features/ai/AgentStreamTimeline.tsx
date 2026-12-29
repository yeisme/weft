import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { agentCopy } from '../../i18n/m15AgentCopy'
import { useI18n } from '../../i18n'
import { parseStepStatus } from '../../state/agentRunStore'
import { AgentStepLine, StepDetails, stepTime, type StepSign } from './AgentStepLine'
import { sayStep } from './agentStepWords'
import type { StreamStep, StreamTurn } from './agentStream'

function StreamRow({ step, turnStatus }: { step: StreamStep; turnStatus: StreamTurn['status'] }) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const running = turnStatus === 'running'
  if (step.kind !== 'tool') {
    const sign: StepSign = step.done || turnStatus === 'completed' ? 'done' : running ? 'running' : 'stopped'
    return <AgentStepLine sign={sign} words={step.label ? sayStep(step.label, undefined, zh).words : agentCopy(locale, step.kind)} state={{ 'data-state': step.done ? 'done' : turnStatus }} />
  }
  // Stream and saved messages carry the daemon's own status text.
  const status = parseStepStatus(step.status, 'ok')
  const sign: StepSign = status === 'error' ? 'failed' : status === 'denied' ? 'refused' : status === 'cancelled' ? 'stopped'
    : status === 'approval_required' ? 'waiting' : status === 'running' && running ? 'running' : 'done'
  const refused = status === 'denied'
  const said = sayStep(step.label || step.toolName, step.toolName, zh)
  const preview = refused ? undefined : step.outputPreview
  return (
    <AgentStepLine testId={`agent-tool-step-${step.toolName || 'tool'}`} sign={sign} words={said.words || agentCopy(locale, 'tool')} time={stepTime(step.durationMs)}
      state={{ 'data-state': sign === 'done' ? 'done' : status }}>
      {/* What the daemon sends with a refusal is an internal note, so it is said in our own words. */}
      {(refused || said.args || preview) && <StepDetails note={refused ? agentCopy(locale, 'refusedNote') : undefined} tool={said.tool} args={said.args} result={preview} />}
    </AgentStepLine>
  )
}

/** The steps of one answer, folded under a word until asked for. */
export function AgentStepTimeline({ turn, inThread = false }: { turn: StreamTurn; inThread?: boolean }) {
  const { locale } = useI18n()
  const [override, setOverride] = useState<boolean | null>(null)
  const toolCount = turn.steps.filter((s) => s.kind === 'tool').length
  const open = override ?? (turn.status === 'running' && !inThread)
  if (!turn.steps.length) return null

  return (
    <div data-testid="agent-step-timeline">
      <button type="button" aria-expanded={open} onClick={() => setOverride(!open)} className="weft-run-toggle">
        <ChevronDown size={12} aria-hidden="true" className={open ? '' : '-rotate-90'} />
        <span>
          {agentCopy(locale, 'steps')} · {turn.steps.length}
          {toolCount > 0 && !inThread ? ` (${toolCount} ${locale === 'zh-CN' ? '工具' : 'tools'})` : ''}
        </span>
      </button>
      {open && (
        <ol className="weft-trace">
          {turn.steps.map((step) => <StreamRow key={step.id} step={step} turnStatus={turn.status} />)}
        </ol>
      )}
    </div>
  )
}

export const AgentStreamTimeline = AgentStepTimeline
