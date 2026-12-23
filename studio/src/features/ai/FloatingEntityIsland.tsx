import { useEffect, useState, type ReactNode } from 'react'
import { agentPromptLabel } from './agentPromptLabel'
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Sparkles,
  Square,
  Wrench,
  X,
} from 'lucide-react'
import { useI18n, type StudioLocale } from '../../i18n'
import { agentCopy } from '../../i18n/m15AgentCopy'
import {
  isAgentRunRunning,
  type ActiveAgentRun,
  type AgentRunPhase,
} from '../../state/agentRunStore'
import { entityKey, isEntityMentionedInline, type AttachedEntity } from './agentEntities'
import { COMPOSER_CHIP_CLASS } from './ComposerControls'
import { EntityPill } from './RichMentionComposer'

export interface FloatingEntityIslandProps {
  entities: AttachedEntity[]
  inlineText?: string
  onRemoveEntity: (index: number) => void
  selectedSkillSlug: string | null
  onClearSkill: () => void
  contextChip?: ReactNode
  hasContextChip?: boolean
  testIdPrefix: 'floating' | 'drawer'
}

/**
 * Unified hovering context, `/skill`, and `@` entity island docked cleanly above both
 * the FloatingAgentBar and Right Agent Drawer capsule composers.
 * Entities already written inline as `@Title` in `inlineText` stay inline-only to avoid duplicates.
 * The wrapper is only a line to lie on: it never paints and never takes the pointer, its chips do.
 */
export function FloatingEntityIsland({
  entities,
  inlineText = '',
  onRemoveEntity,
  selectedSkillSlug,
  onClearSkill,
  contextChip,
  hasContextChip = false,
  testIdPrefix,
}: FloatingEntityIslandProps) {
  const { t } = useI18n()
  const visibleItems = entities
    .map((entity, idx) => ({ entity, idx }))
    .filter(({ entity }) => !isEntityMentionedInline(inlineText, entity))

  const hasContext = Boolean(contextChip && hasContextChip)
  if (!hasContext && visibleItems.length === 0 && !selectedSkillSlug) return null

  return (
    <div
      data-testid={`${testIdPrefix}-entity-island`}
      className="pointer-events-none absolute bottom-[calc(100%+4px)] left-1 right-1 flex flex-nowrap items-center gap-1.5 overflow-x-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {hasContext && contextChip}
      {selectedSkillSlug && (
        <span
          data-testid={`${testIdPrefix}-selected-skill`}
          className={`${COMPOSER_CHIP_CLASS} pl-2 pr-1 font-mono`}
        >
          <span className="text-[var(--signal)]">/{selectedSkillSlug}</span>
          <button
            type="button"
            aria-label={t('common.remove')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClearSkill}
            className="cursor-pointer rounded-full p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
          >
            <X className="h-2.5 w-2.5" />
          </button>
        </span>
      )}
      {visibleItems.map(({ entity, idx }) => (
        <EntityPill
          key={`${testIdPrefix}-island-${entityKey(entity)}`}
          entity={entity}
          onRemove={() => onRemoveEntity(idx)}
        />
      ))}
    </div>
  )
}

export function shouldShowRunStripFor(run: ActiveAgentRun | null): boolean {
  if (!run) return false
  return (
    isAgentRunRunning(run.phase) ||
    run.phase === 'error' ||
    (run.phase === 'done' && run.artifacts.length > 0)
  )
}

function formatRunPhaseLabel(phase: AgentRunPhase, locale: StudioLocale): string {
  const isZh = locale === 'zh-CN'
  switch (phase) {
    case 'context':
      return isZh ? '整理上下文' : 'Context'
    case 'thinking':
      return isZh ? '思考规划' : 'Thinking'
    case 'tools':
      return isZh ? '执行工具' : 'Tools'
    case 'synthesizing':
      return isZh ? '生成结果' : 'Synthesizing'
    case 'done':
      return isZh ? '已完成' : 'Completed'
    case 'error':
      return isZh ? '执行失败' : 'Run failed'
    case 'cancelled':
      return isZh ? '已取消' : 'Cancelled'
    default:
      return isZh ? '进行中' : 'Running'
  }
}

function formatElapsed(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000))
  if (sec < 60) return `${sec}s`
  return `${Math.floor(sec / 60)}m ${sec % 60}s`
}

export interface LiveAgentRunStripProps {
  run: ActiveAgentRun | null
  fallbackSessionId: string | null
  fallbackRunning: boolean
  queuedCount: number
  daemonReadonly: boolean
  onOpenDetails: (sessionId: string) => void
  onStop: (sessionId: string) => void | Promise<void>
  onDismiss: (runId: string) => void
}

export function LiveAgentRunStrip({
  run,
  fallbackSessionId,
  fallbackRunning,
  queuedCount,
  daemonReadonly,
  onOpenDetails,
  onStop,
  onDismiss,
}: LiveAgentRunStripProps) {
  const { locale } = useI18n()
  const isZh = locale === 'zh-CN'
  const [stopping, setStopping] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [mountTime] = useState(() => Date.now())

  const showStoreRun = shouldShowRunStripFor(run)
  const showFallback = !showStoreRun && fallbackRunning && Boolean(fallbackSessionId)
  const visible = showStoreRun || showFallback
  const isRunning = showStoreRun ? isAgentRunRunning(run!.phase) : showFallback
  const sessionId = showStoreRun ? run!.sessionId : fallbackSessionId
  const startedAt = showStoreRun ? run!.startedAt : mountTime

  useEffect(() => {
    if (!visible || !isRunning) return
    const timer = setInterval(() => setNowMs(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [visible, isRunning, startedAt])

  if (!visible || !sessionId) return null

  const phase: AgentRunPhase = showStoreRun ? run!.phase : 'thinking'
  const phaseLabel = formatRunPhaseLabel(phase, locale)
  const elapsedMs =
    showStoreRun && run!.finishedAt
      ? run!.finishedAt - startedAt
      : Math.max(0, nowMs - startedAt)

  const activeStep = showStoreRun
    ? [...run!.steps].reverse().find((s) => s.status === 'running') ?? run!.steps.at(-1)
    : undefined
  const activeStepText = activeStep
    ? activeStep.label || activeStep.tool || ''
    : showStoreRun && run!.goal
      ? run!.goal
      : ''

  // The run can finish fine after a refused step; its name must not read as done beside the run's check.
  const refused = activeStep?.status === 'denied'

  const artifactBadge =
    showStoreRun && run!.artifacts.length > 0
      ? isZh
        ? `产出 ${run!.artifacts.length} 项`
        : `${run!.artifacts.length} ${run!.artifacts.length === 1 ? 'artifact' : 'artifacts'}`
      : null
  const stepSummaryBadge =
    showStoreRun && run!.steps.length > 0
      ? isZh
        ? `${run!.steps.length} 步`
        : `${run!.steps.length} ${run!.steps.length === 1 ? 'step' : 'steps'}`
      : null

  const handleStop = async () => {
    if (stopping || daemonReadonly) return
    setStopping(true)
    try {
      await onStop(sessionId)
    } finally {
      setStopping(false)
    }
  }

  return (
    <div
      role="status"
      data-testid="floating-live-run-strip"
      data-phase={phase}
      className="pointer-events-auto flex w-full max-w-[580px] items-center justify-between gap-2 weft-popover rounded-full px-3 py-1.5 text-[11px] text-[var(--ink)] shadow-[var(--shadow-float)]"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {isRunning ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 text-[var(--signal)] motion-safe:animate-spin" />
        ) : phase === 'error' ? (
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]" />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--ok)]" />
        )}

        <span
          data-testid="live-run-phase-label"
          className={`shrink-0 font-medium ${
            phase === 'error'
              ? 'text-[var(--danger)]'
              : phase === 'done'
                ? 'text-[var(--ok)]'
                : 'text-[var(--ink)]'
          }`}
        >
          {phaseLabel}
        </span>

        {activeStepText && (
          <span
            data-testid="live-run-step-badge"
            className="inline-flex min-w-0 max-w-[200px] items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] text-[var(--ink-2)]"
          >
            {refused ? (
              <Ban className="h-2.5 w-2.5 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />
            ) : activeStep?.kind === 'tool' ? (
              <Wrench className="h-2.5 w-2.5 shrink-0 text-[var(--signal)]" />
            ) : (
              <Sparkles className="h-2.5 w-2.5 shrink-0 text-[var(--ink-3)]" />
            )}
            <span className="truncate">{agentPromptLabel(activeStepText)}</span>
            {refused && <span className="shrink-0 font-medium">{agentCopy(locale, 'refused')}</span>}
          </span>
        )}

        {phase === 'error' && run?.error && (
          <span className="min-w-0 truncate text-[10.5px] text-[var(--danger)]">{run.error}</span>
        )}

        {artifactBadge && (
          <span
            data-testid="live-run-artifact-badge"
            className="shrink-0 rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--signal)]"
          >
            {artifactBadge}
          </span>
        )}

        {!artifactBadge && stepSummaryBadge && (
          <span className="hidden shrink-0 font-mono text-[10px] text-[var(--ink-3)] sm:inline">
            {stepSummaryBadge}
          </span>
        )}

        {queuedCount > 0 && (
          <span className="shrink-0 rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)]">
            {agentCopy(locale, 'queued', { count: queuedCount })}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <span
          data-testid="live-run-elapsed"
          className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]"
        >
          {formatElapsed(elapsedMs)}
        </span>

        <button
          type="button"
          data-testid="live-run-open-details"
          aria-label={isZh ? '查看详情' : agentCopy(locale, 'live')}
          onClick={() => onOpenDetails(sessionId)}
          className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2 text-[10.5px] font-medium text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)]"
        >
          <span>{isZh ? '查看详情' : 'View details'}</span>
          <ExternalLink className="h-2.5 w-2.5" />
        </button>

        {isRunning ? (
          <button
            type="button"
            data-testid="live-run-stop"
            disabled={daemonReadonly || stopping}
            aria-label={agentCopy(locale, 'stop')}
            onClick={() => void handleStop()}
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border border-[var(--danger)]/30 bg-[var(--danger-bg)] px-2 text-[10.5px] font-medium text-[var(--danger)] transition-colors hover:border-[var(--danger)] disabled:pointer-events-none disabled:opacity-45"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            <span>{isZh ? '停止' : 'Stop'}</span>
          </button>
        ) : (
          run && (
            <button
              type="button"
              data-testid="live-run-dismiss"
              aria-label={isZh ? '关闭进度条' : 'Dismiss status'}
              onClick={() => onDismiss(run.runId)}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
            >
              <X className="h-3 w-3" />
            </button>
          )
        )}
      </div>
    </div>
  )
}
