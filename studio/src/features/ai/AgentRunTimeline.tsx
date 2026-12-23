import { AgentRunCaption } from './AgentExecutionCaption'
import { useContext, useEffect, useState } from 'react'
import { agentTimeoutLabel } from './agentLabels'
import { agentPromptLabel } from './agentPromptLabel'
import { UNSAFE_NavigationContext } from 'react-router-dom'
import {
  AlertCircle, Ban, BookOpen, Check, CheckSquare, ChevronDown, FileText, Folder,
  Image as ImageIcon, Layers, Loader2, RotateCcw, ShieldAlert, Sparkles, Square, Wrench, XCircle,
} from 'lucide-react'
import { formatActionError } from '../../api/errorMessage'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useI18n, type StudioLocale } from '../../i18n'
import { agentCopy } from '../../i18n/m15AgentCopy'
import {
  isAgentRunRunning, type ActiveAgentRun, type AgentRunArtifact,
  type AgentRunPhase, type AgentRunStep, type AgentRunStepStatus,
} from '../../state/agentRunStore'
import { useUIStore } from '../../state/ui'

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

const PHASE_META: Record<AgentRunPhase, { zh: string; en: string; tone: BadgeTone }> = {
  idle: { zh: '等待中', en: 'Idle', tone: 'neutral' },
  context: { zh: '整理上下文', en: 'Context', tone: 'signal' },
  thinking: { zh: '思考规划', en: 'Thinking', tone: 'signal' },
  tools: { zh: '执行工具', en: 'Running tools', tone: 'signal' },
  synthesizing: { zh: '生成结果', en: 'Synthesizing', tone: 'signal' },
  done: { zh: '已完成', en: 'Completed', tone: 'ok' },
  cancelled: { zh: '已取消', en: 'Cancelled', tone: 'neutral' },
  error: { zh: '执行失败', en: 'Failed', tone: 'danger' },
}

export function formatRunPhaseLabel(phase: AgentRunPhase, locale: StudioLocale): string {
  const entry = PHASE_META[phase] ?? PHASE_META.idle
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
  const clamped = ms
  if (clamped < 60_000) return `${(clamped / 1000).toFixed(1)}s`
  const sec = Math.floor(clamped / 1000)
  return `${Math.floor(sec / 60)}m ${sec % 60}s`
}

function formatStepDuration(ms?: number): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return null
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`
}

/** Neutral on purpose: a refusal is the permission setting at work, not a failure of the agent. */
export function RefusedPill({ locale }: { locale: StudioLocale }) {
  return (
    <span className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 py-px text-[9.5px] font-medium text-[var(--ink-2)]">
      {agentCopy(locale, 'refused')}
    </span>
  )
}

function StepIcon({ status }: { status: AgentRunStepStatus }) {
  if (status === 'running') return <Loader2 className="h-3 w-3 shrink-0 text-[var(--signal)] motion-safe:animate-spin" aria-hidden="true" />
  if (status === 'ok') return <Check className="h-3 w-3 shrink-0 text-[var(--ok)]" aria-hidden="true" />
  if (status === 'error') return <AlertCircle className="h-3 w-3 shrink-0 text-[var(--danger)]" aria-hidden="true" />
  if (status === 'approval_required') return <ShieldAlert className="h-3 w-3 shrink-0 text-[var(--star)]" aria-hidden="true" />
  if (status === 'denied') return <Ban className="h-3 w-3 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />
  return <XCircle className="h-3 w-3 shrink-0 text-[var(--ink-3)]" aria-hidden="true" />
}

function ArtifactIcon({ kind }: { kind: string }) {
  if (kind === 'asset') return <ImageIcon className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
  if (kind === 'project' || kind === 'document' || kind === 'doc') return <FileText className="h-3 w-3 shrink-0 text-[var(--signal)]" />
  if (kind === 'task') return <CheckSquare className="h-3 w-3 shrink-0 text-[var(--ok)]" />
  if (kind === 'prototype') return <Layers className="h-3 w-3 shrink-0 text-[var(--signal)]" />
  if (kind === 'folder' || kind === 'collection') return <Folder className="h-3 w-3 shrink-0 text-[var(--star)]" />
  if (kind === 'topic') return <BookOpen className="h-3 w-3 shrink-0 text-[var(--star)]" />
  return <Sparkles className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
}

function StepRow({ step, locale }: { step: AgentRunStep; locale: StudioLocale }) {
  const [expanded, setExpanded] = useState(false)
  // What the daemon sends with a refusal is an internal note, so a refused row says it in our own words.
  const refused = step.status === 'denied'
  const preview = refused ? undefined : step.resultPreview
  const hasDetails = refused || Boolean(step.argsSummary || preview)
  const duration = formatStepDuration(step.durationMs)
  const isZh = locale === 'zh-CN'
  const dataState = step.status === 'ok' ? 'done' : step.status

  return (
    <li data-testid={`agent-run-step-${step.id}`} data-status={step.status} data-state={dataState} className="overflow-hidden rounded-[var(--radius-control-sm)] border border-transparent bg-[var(--bg-well)]">
      <button
        type="button"
        disabled={!hasDetails}
        aria-expanded={hasDetails ? expanded : undefined}
        onClick={() => hasDetails && setExpanded((v) => !v)}
        className={`flex w-full items-center gap-1.5 px-2 py-1 text-left text-[11px] ${hasDetails ? 'cursor-pointer hover:bg-[var(--bg-hover)]' : 'cursor-default'}`}
      >
        <StepIcon status={step.status} />
        {step.kind === 'tool' && <Wrench className="h-2.5 w-2.5 shrink-0 text-[var(--ink-3)]" aria-hidden="true" />}
        <span className="min-w-0 flex-1 truncate font-medium text-[var(--ink)]">
          {!step.tool ? step.label : (!step.label || step.label === step.tool || step.label.startsWith(step.tool)) ? (
            <span className="font-mono text-[10.5px]">{step.label || step.tool}</span>
          ) : (
            <><span className="font-mono text-[10.5px]">{step.tool}</span><span className="ml-1 font-normal text-[var(--ink-2)]">{step.label}</span></>
          )}
        </span>
        {step.status === 'approval_required' && (
          <span className="shrink-0 rounded-full bg-[var(--star-bg)] px-1.5 py-px text-[9.5px] font-medium text-[var(--star)]">
            {isZh ? '待审批' : 'Approval'}
          </span>
        )}
        {step.status === 'denied' && <RefusedPill locale={locale} />}
        {duration && <span className="shrink-0 font-mono text-[10px] text-[var(--ink-3)] tabular-nums">{duration}</span>}
        {hasDetails && <ChevronDown className={`h-3 w-3 shrink-0 text-[var(--ink-3)] transition-transform duration-[var(--dur-micro)] ${expanded ? 'rotate-180' : ''}`} />}
      </button>
      {expanded && hasDetails && (
        <div data-testid={`agent-run-step-details-${step.id}`} className="space-y-1 border-t border-[var(--line)] px-2 py-1.5 font-mono text-[10px] text-[var(--ink-2)]">
          {step.argsSummary && (
            <div className="break-words"><span className="text-[var(--ink-3)]">{isZh ? '参数：' : 'Args: '}</span><span>{step.argsSummary}</span></div>
          )}
          {refused && <p className="font-sans text-[10.5px] leading-relaxed">{agentCopy(locale, 'refusedNote')}</p>}
          {preview && (
            <pre className="max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-chip)] bg-[var(--bg-surface)] p-1.5 text-[10px] text-[var(--ink-2)]">
              {preview}
            </pre>
          )}
        </div>
      )}
    </li>
  )
}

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
  const phaseMeta = PHASE_META[run.phase] ?? PHASE_META.idle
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

  return (
    <section
      data-testid="agent-run-timeline"
      data-phase={run.phase}
      data-running={running ? 'true' : 'false'}
      aria-label={isZh ? 'Agent 执行状态' : 'Agent execution status'}
      className={inThread ? 'weft-run-details' : 'at-card space-y-2 p-3'}
    >
      <div className="flex items-start justify-between gap-2">
        {inThread && (
          <button type="button" data-testid="agent-run-steps-toggle" aria-expanded={stepsOpen}
            onClick={() => setOverride({ key: stateKey, open: !stepsOpen })} className="weft-run-toggle">
            <ChevronDown size={12} aria-hidden="true" className={stepsOpen ? '' : '-rotate-90'} />
            {run.steps.length ? `${agentCopy(locale, 'steps')} · ${run.steps.length}` : (isZh ? '执行详情' : 'Run details')}
          </button>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {!(inThread && running) && (
              <span data-testid="agent-run-phase-pill" hidden={inThread && run.phase === 'done' && !stepsOpen}>
                <Badge tone={phaseMeta.tone} dot className="text-[10px]">{inThread && !isZh && run.phase === 'cancelled' ? agentCopy(locale, 'cancelled') : formatRunPhaseLabel(run.phase, locale)}</Badge>
              </span>
            )}
            <span hidden={inThread && !stepsOpen} data-testid="agent-run-elapsed" className="font-mono text-[10.5px] text-[var(--ink-3)] tabular-nums">
              {formatElapsed(elapsedMs)}
            </span>
            {!inThread && <AgentRunCaption run={run} />}
          </div>
          {!inThread && goal && (
            <p data-testid="agent-run-goal" title={goal} className="truncate text-[11.5px] font-medium text-[var(--ink)]">{goal}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {!inThread && running && onCancel && (
            <Button size="xs" variant="danger" data-testid="agent-run-stop-btn" disabled={daemonReadonly || cancelling} onClick={onCancel}>
              <Square className="h-2.5 w-2.5 fill-current" />
              <span>{isZh ? '停止' : 'Stop'}</span>
            </Button>
          )}
          {canRetry && (
            <Button size="xs" variant="secondary" data-testid="agent-run-retry-btn" disabled={daemonReadonly || retrying} onClick={onRetry}>
              <RotateCcw className="h-2.5 w-2.5" />
              <span>{isZh ? '重试' : 'Retry'}</span>
            </Button>
          )}
        </div>
      </div>

      {run.phase === 'error' && (errorDetail || run.error) && (
        <p role="alert" data-testid="agent-run-error" className="rounded-[var(--radius-control-sm)] bg-[var(--danger-bg)] px-2 py-1 text-[10.5px] text-[var(--danger)]">
          {errorDetail || run.error}
        </p>
      )}

      {inThread && (
        <div hidden={!stepsOpen} className="weft-execution-note">
          <AgentRunCaption run={run} />
          {goal && <span data-testid="agent-run-goal">{goal}</span>}
        </div>
      )}
      {run.steps.length > 0 && (
        <div className="space-y-1.5">
          {!inThread && (<button
            type="button"
            data-testid="agent-run-steps-toggle"
            aria-expanded={stepsOpen}
            onClick={() => setOverride({ key: stateKey, open: !stepsOpen })}
            className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
          >
            <ChevronDown className={`h-3 w-3 transition-transform duration-[var(--dur-micro)] ${stepsOpen ? '' : '-rotate-90'}`} />
            <span>{agentCopy(locale, 'steps')} · {run.steps.length}</span>
          </button>)}
          {stepsOpen && (
            <ol data-testid="agent-run-steps-list" className="space-y-1 border-l border-[var(--line)] pl-2.5">
              {run.steps.map((step) => <StepRow key={step.id} step={step} locale={locale} />)}
            </ol>
          )}
        </div>
      )}

      {run.artifacts.length > 0 && (
        <div data-testid="agent-run-artifacts" className="flex flex-wrap items-center gap-1.5 border-t border-[var(--line)] pt-2">
          <span className="text-[10px] font-medium text-[var(--ink-3)]">{isZh ? '产出' : 'Artifacts'}</span>
          {run.artifacts.map((art) => (
            <button
              key={`${art.kind}:${art.id}`}
              type="button"
              data-testid={`agent-run-artifact-${art.kind}-${art.id}`}
              onClick={() => handleArtifactClick(art)}
              className="inline-flex h-6 max-w-[200px] items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[10.5px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--line-strong)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <ArtifactIcon kind={art.kind} />
              <span className="truncate">{art.title || art.id}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
