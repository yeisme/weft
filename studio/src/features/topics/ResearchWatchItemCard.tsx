import { Ellipsis, Loader2, Play } from 'lucide-react'
import type { ResearchSchedule, ResearchWatchDTO } from '../../api/endpoints/research'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { shortAddress } from '../vault/look/pageWords'
import { ago } from '../ai/layer/agentNow'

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

/** One thing that is looked up from time to time: what it reads, how often, and how the last time went. */
export function ResearchWatchItemCard({ watch, isRunning, readOnly, onRunNow, onToggleEnabled, onEdit }: {
  watch: ResearchWatchDTO
  isRunning: boolean
  readOnly: boolean
  onRunNow: (watch: ResearchWatchDTO) => void
  onToggleEnabled: (watch: ResearchWatchDTO) => void
  onEdit: (watch: ResearchWatchDTO) => void
}) {
  const zh = useI18n().locale === 'zh-CN'
  const { st } = useM13SpatialT()
  const menu = useContextMenu()
  const failed = watch.last_status === 'failed' && !isRunning
  const facts = [
    watch.enabled ? st(scheduleLabelKey(watch.schedule)) : zh ? '已暂停' : 'Paused',
    watch.last_run_at ? (zh ? `上次 ${ago(watch.last_run_at, true)}` : `last ${ago(watch.last_run_at, false)}`) : st('research.neverRun'),
    watch.urls.length > 0 && `${shortAddress(watch.urls[0])}${watch.urls.length > 1 ? ` +${watch.urls.length - 1}` : ''}`,
  ].filter(Boolean)
  return (
    <div className="weft-line weft-line-flush" data-testid={`research-watch-card-${watch.id}`} onContextMenu={(e) => { if (!readOnly) menu.openMenu(e) }}>
      <div className="min-w-0 flex-1 py-2">
        <p className="truncate text-[14px] leading-[21px] font-medium text-[var(--ink)]">{watch.name}</p>
        <p className="truncate text-[12px] leading-[18px] text-[var(--ink-3)]">{facts.join(' · ')}</p>
        {failed && watch.last_error && <p className="mt-0.5 text-[12px] leading-[18px] text-[var(--danger)]" data-testid={`research-why-${watch.id}`}>{watch.last_error === 'interrupted' ? st('research.interrupted') : watch.last_error}</p>}
      </div>
      {!readOnly && (
        <>
          <button type="button" className="weft-tool" disabled={isRunning} data-testid={`research-run-watch-${watch.id}`} onClick={() => onRunNow(watch)}>
            {isRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}<span>{isRunning ? st('research.running') : st('research.runNow')}</span>
          </button>
          <button type="button" className="weft-icon-btn" data-testid={`research-more-${watch.id}`} aria-haspopup="menu" aria-label={`${zh ? '更多' : 'More'} · ${watch.name}`}
            onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); menu.openAt(box.right - 208, box.bottom + 5) }}><Ellipsis size={16} /></button>
        </>
      )}
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={watch.name} testId="research-watch-menu"
        items={[
          { id: 'edit', label: st('research.editWatch'), onSelect: () => onEdit(watch) },
          { id: 'pause', label: watch.enabled ? st('research.pauseWatch') : st('research.resumeWatch'), onSelect: () => onToggleEnabled(watch) },
        ]} />
    </div>
  )
}
