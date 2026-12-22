import type { MouseEvent as ReactMouseEvent } from 'react'
import { ArrowRight, CheckSquare, Layers, LayoutDashboard, Pencil, Radar } from 'lucide-react'
import type { TopicDTO } from '../../api/endpoints/topics'
import { Spotlight } from '../../components/ui/Spotlight'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import {
  computeTopicProgress,
  countTopicLinkedAssets,
  topicStatusLabelKey,
  topicStatusTone,
  type TopicWatchCadence,
} from './topicHelpers'
import {
  TopicMoodboardCover,
  type MoodboardAspect,
  type TopicWatchStatus,
} from './TopicMoodboardCover'

export interface TopicBentoCardProps {
  topic: TopicDTO
  openTaskCount: number
  totalTaskCount: number
  readOnly: boolean
  onOpen: () => void
  onOpenCanvas?: () => void
  onEdit: () => void
  onOpenResearch?: () => void
  onContextMenu?: (e: ReactMouseEvent) => void
  /** Pre-resolved module asset thumbnails for the moodboard collage. */
  thumbnails?: string[]
  watchStatus?: TopicWatchStatus | null
  aspectMode?: MoodboardAspect
  watchCadence?: TopicWatchCadence
  onChangeCadence?: (cadence: TopicWatchCadence) => void
}

export function TopicBentoCard({
  topic,
  openTaskCount,
  totalTaskCount,
  readOnly,
  onOpen,
  onOpenCanvas,
  onEdit,
  onOpenResearch,
  onContextMenu,
  thumbnails,
  watchStatus,
  aspectMode = 'auto',
  watchCadence = 'daily',
  onChangeCadence,
}: TopicBentoCardProps) {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const { m20t } = useM20CanvasT()
  const { doneModules, totalModules, pct } = computeTopicProgress(topic)
  const linkedAssetsCount = countTopicLinkedAssets(topic)
  const tags = topic.tags ?? []
  const visibleTags = tags.slice(0, 3)
  const extraTags = Math.max(0, tags.length - visibleTags.length)

  return (
    <article
      data-testid={`topic-card-${topic.id}`}
      onContextMenu={onContextMenu}
      onClick={(e) => {
        // The whole card is a click target; nested controls keep their own behaviour.
        if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return
        onOpen()
      }}
      className="at-topic-folder at-paper at-press weft-card-interactive group flex cursor-pointer flex-col overflow-hidden rounded-[16px] bg-[var(--bg-surface)]"
    >
      <Spotlight />
      {/* #35 Seamless moodboard collage cover + research-watch status dot */}
      <button
        type="button"
        onClick={onOpen}
        className="block w-full cursor-pointer text-left"
        aria-label={topic.name}
      >
        <TopicMoodboardCover
          topic={topic}
          thumbnails={thumbnails}
          watchStatus={watchStatus}
          aspectMode={aspectMode}
        />
      </button>

      <div className="flex flex-1 flex-col justify-between gap-3.5 p-4">
        <div className="space-y-2.5">
          {/* Header: Dot + Title + Status + Edit */}
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              onClick={onOpen}
              className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
            >
              <span
                className="weft-depth h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: topic.color || 'var(--signal)' }}
              />
              <h2 className="truncate text-[14px] font-semibold tracking-tight text-[var(--ink)]">
                {topic.name}
              </h2>
            </button>

            <div className="flex shrink-0 items-center gap-1">
              <Badge tone={topicStatusTone(topic.status)} className="text-[10px]">
                {t(topicStatusLabelKey(topic.status))}
              </Badge>
              {onOpenCanvas && (
                <button
                  type="button"
                  data-testid={`topic-canvas-btn-${topic.id}`}
                  aria-label={st('ctx.openTopicCanvas')}
                  title={st('ctx.openTopicCanvas')}
                  onClick={(e) => {
                    e.stopPropagation()
                    onOpenCanvas()
                  }}
                  className="flex h-6 w-6 items-center justify-center rounded-[7px] text-[var(--ink-3)] opacity-0 transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:bg-[var(--signal-bg)] hover:text-[var(--signal)] group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer max-md:min-h-11 max-md:min-w-11"
                >
                  <LayoutDashboard className="h-3 w-3" />
                </button>
              )}
              {!readOnly && onOpenResearch && (
                <button
                  type="button"
                  data-testid={`topic-research-btn-${topic.id}`}
                  aria-label={st('ctx.topicWatch')}
                  title={st('ctx.topicWatch')}
                  onClick={(e) => {
                    e.stopPropagation()
                    onOpenResearch()
                  }}
                  className="flex h-6 w-6 items-center justify-center rounded-[7px] text-[var(--ink-3)] opacity-0 transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:bg-[var(--signal-bg)] hover:text-[var(--signal)] group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer max-md:min-h-11 max-md:min-w-11"
                >
                  <Radar className="h-3 w-3" />
                </button>
              )}
              {!readOnly && (
                <button
                  type="button"
                  data-testid={`topic-edit-btn-${topic.id}`}
                  aria-label={t('topics.editTopic')}
                  title={t('topics.editTopic')}
                  onClick={(e) => {
                    e.stopPropagation()
                    onEdit()
                  }}
                  className="flex h-6 w-6 items-center justify-center rounded-[7px] text-[var(--ink-3)] opacity-0 transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer max-md:min-h-11 max-md:min-w-11"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>

          {topic.description && (
            <p className="line-clamp-2 text-xs leading-relaxed text-[var(--ink-2)]">
              {topic.description}
            </p>
          )}

          {/* Module Completion Progress Bar */}
          <div className="space-y-1.5 pt-0.5">
            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ink-2)]">
              <span className="inline-flex items-center gap-1">
                <Layers className="h-3 w-3 text-[var(--ink-3)]" />
                <span>{t('topics.modulesProgress', { done: doneModules, total: totalModules })}</span>
              </span>
              <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">{pct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-well)]">
              <div
                className="h-full origin-left rounded-full transition-transform duration-[var(--dur-drawer)] ease-[var(--ease-spring)]"
                style={{
                  transform: `scaleX(${pct / 100})`,
                  backgroundColor: pct === 100 ? 'var(--ok)' : topic.color || 'var(--signal)',
                }}
              />
            </div>
          </div>
        </div>

        {/* Footer: Task Ratio + Tags + Enter Workspace */}
        <div className="space-y-2.5 border-t border-[var(--line)] pt-3">
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--ink-2)]">
            <span className="inline-flex items-center gap-1 font-mono text-[10.5px] tabular-nums">
              <CheckSquare className="h-3 w-3 text-[var(--ink-3)]" />
              <span>{t('topics.tasksRatio', { open: openTaskCount, total: totalTaskCount })}</span>
            </span>
            <button
              type="button"
              data-testid={`topic-open-btn-${topic.id}`}
              onClick={onOpen}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--signal)] hover:underline cursor-pointer max-md:min-h-11"
            >
              <span>{t('common.open')}</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span
              data-testid={`topic-linked-summary-${topic.id}`}
              className="rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] tabular-nums text-[var(--ink-3)]"
            >
              {m20t('topics.linkedSummary', { assets: linkedAssetsCount, tasks: totalTaskCount })}
            </span>
            {onChangeCadence && (
              <button
                type="button"
                disabled={readOnly}
                data-testid={`topic-cadence-pill-${topic.id}`}
                title={m20t('topics.watchCadenceAria')}
                onClick={(e) => {
                  e.stopPropagation()
                  const order: TopicWatchCadence[] = ['realtime', 'daily', 'weekly']
                  const next = order[(order.indexOf(watchCadence) + 1) % order.length]
                  onChangeCadence(next)
                }}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] disabled:opacity-50 cursor-pointer"
              >
                <Radar className="h-2.5 w-2.5 text-[var(--signal)]" />
                <span>
                  {watchCadence === 'realtime'
                    ? m20t('topics.cadenceRealtime')
                    : watchCadence === 'daily'
                      ? m20t('topics.cadenceDaily')
                      : m20t('topics.cadenceWeekly')}
                </span>
              </button>
            )}
          </div>

          {visibleTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {visibleTags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-2)]"
                >
                  #{tag}
                </span>
              ))}
              {extraTags > 0 && (
                <span className="font-mono text-[10px] text-[var(--ink-3)]">+{extraTags}</span>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  )
}
