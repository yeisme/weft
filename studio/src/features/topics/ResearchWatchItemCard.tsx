import { Globe, Loader2, Pause, Pencil, Play } from 'lucide-react'
import type {
  ResearchSchedule,
  ResearchWatchDTO,
  ResearchWatchStatus,
} from '../../api/endpoints/research'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { shortAddress } from '../vault/look/pageWords'

function scheduleLabelKey(schedule: ResearchSchedule) {
  switch (schedule) {
    case '6h':
      return 'research.schedule6h' as const
    case 'daily':
      return 'research.scheduleDaily' as const
    case 'weekly':
      return 'research.scheduleWeekly' as const
    default:
      return 'research.scheduleManual' as const
  }
}

function statusMeta(status: ResearchWatchStatus): {
  key: 'research.statusIdle' | 'research.statusRunning' | 'research.statusSucceeded' | 'research.statusFailed'
  tone: BadgeTone
} {
  switch (status) {
    case 'running':
      return { key: 'research.statusRunning', tone: 'signal' }
    case 'succeeded':
      return { key: 'research.statusSucceeded', tone: 'ok' }
    case 'failed':
      return { key: 'research.statusFailed', tone: 'danger' }
    default:
      return { key: 'research.statusIdle', tone: 'neutral' }
  }
}

export interface ResearchWatchItemCardProps {
  watch: ResearchWatchDTO
  isRunning: boolean
  readOnly: boolean
  onRunNow: (watch: ResearchWatchDTO) => void
  onToggleEnabled: (watch: ResearchWatchDTO) => void
  onEdit: (watch: ResearchWatchDTO) => void
}

export function ResearchWatchItemCard({
  watch,
  isRunning,
  readOnly,
  onRunNow,
  onToggleEnabled,
  onEdit,
}: ResearchWatchItemCardProps) {
  const { st } = useM13SpatialT()
  const stMeta = statusMeta(watch.last_status)

  return (
    <div
      data-testid={`research-watch-card-${watch.id}`}
      className="at-card at-card-sm flex flex-col justify-between gap-2.5 p-3"
    >
      <div className="space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold text-[var(--ink)]">{watch.name}</div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <Badge tone={stMeta.tone} className="text-[9.5px]">
                {st(stMeta.key)}
              </Badge>
              <Badge tone="neutral" className="text-[9.5px]">
                {st(scheduleLabelKey(watch.schedule))}
              </Badge>
              {watch.unread_count > 0 && (
                <Badge tone="signal" className="text-[9.5px]">
                  {st('research.unreadCount', { count: watch.unread_count })}
                </Badge>
              )}
            </div>
          </div>

          {!readOnly && (
            <div className="flex shrink-0 items-center gap-1">
              <Button
                size="xs"
                variant="primary"
                disabled={isRunning}
                data-testid={`research-run-watch-${watch.id}`}
                onClick={() => onRunNow(watch)}
              >
                {isRunning ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
                <span>{isRunning ? st('research.running') : st('research.runNow')}</span>
              </Button>
              <button
                type="button"
                title={watch.enabled ? st('research.pauseWatch') : st('research.resumeWatch')}
                aria-label={watch.enabled ? st('research.pauseWatch') : st('research.resumeWatch')}
                onClick={() => onToggleEnabled(watch)}
                className="flex h-6 w-6 items-center justify-center rounded-[var(--radius-chip)] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer max-md:min-h-11 max-md:min-w-11"
              >
                <Pause className="h-3 w-3" />
              </button>
              <button
                type="button"
                data-testid={`research-edit-watch-${watch.id}`}
                title={st('research.editWatch')}
                aria-label={st('research.editWatch')}
                onClick={() => onEdit(watch)}
                className="flex h-6 w-6 items-center justify-center rounded-[var(--radius-chip)] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer max-md:min-h-11 max-md:min-w-11"
              >
                <Pencil className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>

        {watch.urls.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--ink-3)]">
            <Globe className="h-3 w-3 shrink-0" />
            <span className="truncate" title={watch.urls[0]}>{shortAddress(watch.urls[0])}</span>
            {watch.urls.length > 1 && <span>+{watch.urls.length - 1}</span>}
          </div>
        )}
        {watch.last_status === 'failed' && watch.last_error && !isRunning && (
          <p className="text-[11px] leading-relaxed text-[var(--ink-2)]" data-testid={`research-why-${watch.id}`}>
            {watch.last_error === 'interrupted' ? st('research.interrupted') : watch.last_error}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2 text-[10px] text-[var(--ink-3)]">
        <div className="flex flex-wrap gap-1">
          {watch.keywords.slice(0, 4).map((kw) => (
            <span
              key={kw}
              className="rounded-full bg-[var(--bg-well)] px-2 py-0.5 text-[10px] text-[var(--ink-2)]"
            >
              {kw}
            </span>
          ))}
        </div>
        <span className="font-mono">
          {watch.last_run_at
            ? `${st('research.lastRun')}: ${watch.last_run_at.slice(0, 16).replace('T', ' ')}`
            : st('research.neverRun')}
        </span>
      </div>
    </div>
  )
}
