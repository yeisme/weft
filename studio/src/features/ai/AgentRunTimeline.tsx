import { useContext, useEffect, useState } from 'react'
import { UNSAFE_NavigationContext } from 'react-router-dom'
import { AlertCircle, BookOpen, CheckSquare, ChevronDown, FileText, Folder, Image as ImageIcon, Layers, RotateCcw, Sparkles, Square } from 'lucide-react'
import { formatActionError } from '../../api/errorMessage'
import { useI18n, type StudioLocale } from '../../i18n'
import { agentCopy } from '../../i18n/m15AgentCopy'
import {
  isAgentRunRunning, type ActiveAgentRun, type AgentRunArtifact,
  type AgentRunPhase, type AgentRunStep, type AgentRunStepStatus,
} from '../../state/agentRunStore'
import { useUIStore } from '../../state/ui'
import { AgentRunCaption } from './AgentExecutionCaption'
import { agentTimeoutLabel } from './agentLabels'
import { agentPromptLabel } from './agentPromptLabel'
import { AgentStepLine, StepDetails, stepTime, type StepSign } from './AgentStepLine'
import { sayStep } from './agentStepWords'
import './agentWork.css'

export interface AgentRunTimelineProps {
  run: ActiveAgentRun
  inThread?: boolean
  daemonReadonly?: boolean
  cancelling?: boolean
  retrying?: boolean
  onCancel?: () => void
  onRetry?: () => void
  onNavigateArtifact?: (artifact: AgentRunArtifact, href: string) => void
}

const PHASE_WORDS: Record<AgentRunPhase, { zh: string; en: string }> = {
  idle: { zh: '还没开始', en: 'Waiting' },
  context: { zh: '在看内容', en: 'Reading' },
  thinking: { zh: '在想', en: 'Thinking' },
  tools: { zh: '在做', en: 'Working' },
  synthesizing: { zh: '在写回答', en: 'Writing' },
  done: { zh: '做完了', en: 'Done' },
  cancelled: { zh: '停下了', en: 'Stopped' },
  error: { zh: '没做成', en: 'Failed' },
}

const SIGN_OF: Record<AgentRunStepStatus, StepSign> = { running: 'running', ok: 'done', error: 'failed', approval_required: 'waiting', denied: 'refused', cancelled: 'stopped' }

export function formatRunPhaseLabel(phase: AgentRunPhase, locale: StudioLocale): string {
  const entry = PHASE_WORDS[phase] ?? PHASE_WORDS.idle
  return locale === 'zh-CN' ? entry.zh : entry.en
}

export function resolveArtifactHref(artifact: AgentRunArtifact): string {
  if (artifact.href?.trim()) return artifact.href.trim()
  const enc = encodeURIComponent(artifact.id)
  if (artifact.kind === 'asset') return `/library?asset=${enc}`
  if (artifact.kind === 'project' || artifact.kind === 'document' || artifact.kind === 'doc') return `/build/${enc}`
  if (artifact.kind === 'task') return `/tasks?task=${enc}`
  if (artifact.kind === 'prototype') return `/prototypes/${enc}`
  if (artifact.kind === 'folder' || artifact.kind === 'collection') return `/library?folder=${enc}`
  if (artifact.kind === 'topic') return `/topics?topic=${enc}`
  if (artifact.kind === 'canvas') return `/tasks?board=${enc}`
  return '/library'
}

function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1) return '<1ms'
  if (ms < 100) return `${Math.round(ms)}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`
  const sec = Math.floor(ms / 1000)
  return `${Math.floor(sec / 60)}m ${sec % 60}s`
}

const ARTIFACT_ICONS: Partial<Record<string, typeof FileText>> = {
  asset: ImageIcon, project: FileText, document: FileText, doc: FileText, task: CheckSquare, prototype: Layers, folder: Folder, collection: Folder, topic: BookOpen,
}

function StepRow({ step, locale }: { step: AgentRunStep; locale: StudioLocale }) {
  // What the daemon sends with a refusal is an internal note, so a refused row says it in our own words.
  const refused = step.status === 'denied'
  const said = sayStep(step.label, step.tool, locale === 'zh-CN')
  const args = step.argsSummary || said.args
  const preview = refused ? undefined : step.resultPreview
  return (
    <AgentStepLine sign={SIGN_OF[step.status] ?? 'stopped'} words={said.words} time={stepTime(step.durationMs)}
      testId={`agent-run-step-${step.id}`} detailsTestId={`agent-run-step-details-${step.id}`}
      state={{ 'data-status': step.status, 'data-state': step.status === 'ok' ? 'done' : step.status }}>
      {(refused || args || preview) && <StepDetails note={refused ? agentCopy(locale, 'refusedNote') : undefined} tool={said.tool} args={args} result={preview} />}
    </AgentStepLine>
  )
}

/** What a run did, a line for each step. In a thread it is folded under the answer until asked for. */
export function AgentRunTimeline({
  run, inThread = false, daemonReadonly = false, cancelling = false, retrying = false, onCancel, onRetry, onNavigateArtifact,
}: AgentRunTimelineProps) {
  const { locale } = useI18n()
  const navCtx = useContext(UNSAFE_NavigationContext)
  const isZh = locale === 'zh-CN'
  const goal = agentPromptLabel(run.goal)
  const running = isAgentRunRunning(run.phase)
  const stateKey = `${run.runId}:${running ? 'live' : run.phase}`
  const [override, setOverride] = useState<{ key: string; open: boolean } | null>(null)
  const stepsOpen = override?.key === stateKey ? override.open : !inThread && (running || run.phase === 'error')
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!running || (inThread && !stepsOpen)) return
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [running, run.runId, inThread, stepsOpen])

  const elapsedMs = (run.finishedAt ?? (running ? Math.max(now, run.updatedAt) : run.updatedAt)) - run.startedAt
  const canRetry = (run.phase === 'error' || run.phase === 'cancelled') && Boolean(onRetry)
  const errorDetail = run.phase === 'error' && run.error
    ? agentTimeoutLabel(run.error, locale) ?? formatActionError(run.error, isZh ? '执行失败' : 'Execution failed', locale).description
    : undefined

  const handleArtifactClick = (artifact: AgentRunArtifact) => {
    const href = resolveArtifactHref(artifact)
    if (artifact.kind === 'asset') useUIStore.getState().setSelectedAssetId(artifact.id)
    if (onNavigateArtifact) onNavigateArtifact(artifact, href)
    else navCtx?.navigator?.push(href)
  }

  const stepsToggle = (words: string) => (
    <button type="button" data-testid="agent-run-steps-toggle" aria-expanded={stepsOpen}
      onClick={() => setOverride({ key: stateKey, open: !stepsOpen })} className="weft-run-toggle">
      <ChevronDown size={12} aria-hidden="true" className={stepsOpen ? '' : '-rotate-90'} />
      <span>{words}</span>
    </button>
  )
  const counted = `${agentCopy(locale, 'steps')} · ${run.steps.length}`

  return (
    <section
      data-testid="agent-run-timeline"
      data-phase={run.phase}
      data-running={running ? 'true' : 'false'}
      aria-label={isZh ? 'Agent 在做什么' : 'What the Agent is doing'}
      className={inThread ? 'weft-run-details weft-trace-run' : 'weft-trace-run'}
    >
      <div className="weft-trace-head">
        {inThread && stepsToggle(run.steps.length ? counted : isZh ? '执行详情' : 'Run details')}
        {!(inThread && running) && (
          <span data-testid="agent-run-phase-pill" className="weft-trace-phase" data-tone={run.phase === 'error' ? 'bad' : undefined} hidden={inThread && run.phase === 'done'}>
            {formatRunPhaseLabel(run.phase, locale)}
          </span>
        )}
        <span hidden={inThread && !stepsOpen} data-testid="agent-run-elapsed" className="weft-trace-time">{formatElapsed(elapsedMs)}</span>
        {!inThread && <AgentRunCaption run={run} />}
        {!inThread && running && onCancel && (
          <button type="button" className="weft-tool weft-trace-act" data-testid="agent-run-stop-btn" disabled={daemonReadonly || cancelling} onClick={onCancel}>
            <Square size={11} aria-hidden="true" /><span>{isZh ? '停止' : 'Stop'}</span>
          </button>
        )}
        {canRetry && (
          <button type="button" className="weft-tool weft-trace-act" data-testid="agent-run-retry-btn" disabled={daemonReadonly || retrying} onClick={onRetry}>
            <RotateCcw size={13} aria-hidden="true" /><span>{isZh ? '重试' : 'Retry'}</span>
          </button>
        )}
      </div>
      {!inThread && goal && <p data-testid="agent-run-goal" title={goal} className="weft-trace-goal">{goal}</p>}

      {run.phase === 'error' && (errorDetail || run.error) && (
        <p role="alert" data-testid="agent-run-error" className="weft-trace-error">
          <AlertCircle size={13} aria-hidden="true" /><span>{errorDetail || run.error}</span>
        </p>
      )}

      {/* In a thread the question stands right above, so it is not said again. */}
      {inThread && <div hidden={!stepsOpen} className="weft-trace-who"><AgentRunCaption run={run} /></div>}
      {run.steps.length > 0 && !inThread && stepsToggle(counted)}
      {run.steps.length > 0 && stepsOpen && (
        <ol data-testid="agent-run-steps-list" className="weft-trace">
          {run.steps.map((step) => <StepRow key={step.id} step={step} locale={locale} />)}
        </ol>
      )}

      {run.artifacts.length > 0 && (
        <div data-testid="agent-run-artifacts" className="weft-trace-made">
          <span>{isZh ? '做出来的' : 'Made'}</span>
          {run.artifacts.map((art) => {
            const Icon = ARTIFACT_ICONS[art.kind] ?? Sparkles
            return (
              <button key={`${art.kind}:${art.id}`} type="button" data-testid={`agent-run-artifact-${art.kind}-${art.id}`} onClick={() => handleArtifactClick(art)}>
                <Icon size={14} strokeWidth={1.8} aria-hidden="true" /><span>{art.title || art.id}</span>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
