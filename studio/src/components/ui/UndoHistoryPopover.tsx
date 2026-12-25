import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, History, Redo2, Undo2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { getVaultFacets } from '../../api/endpoints/vault'
import { useIsMobile } from '../../app/useIsMobile'
import { useI18n } from '../../i18n'
import { ago } from '../../i18n/ago'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { useUndoStore, type UndoEntry } from '../../state/undoStore'
import { undoTrouble } from '../../state/undoTrouble'
import { TrashGlyph } from '../icons/places'
import { Popover } from './Popover'
import { ServerChanges } from './ServerChanges'
import { Tooltip } from './Tooltip'
import './history.css'

type Way = 'past' | 'future'

/** Undo, redo, and the list behind them: one press goes back to that point. */
export function UndoHistoryPopover() {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)
  const { past, future, busy, undo, redo, jumpToPast, jumpToFuture, clear } = useUndoStore()
  const anchorRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const { data: facets } = useQuery({ queryKey: queryKeys.vaultFacets, queryFn: ({ signal }) => getVaultFacets(signal), staleTime: 15_000, enabled: open })

  /** Runs one step and says what came of it. */
  const step = async (run: () => Promise<UndoEntry | null>, way: Way): Promise<boolean> => {
    if (readOnly || busy) return false
    try {
      const entry = await run()
      if (entry) pushToast({ tone: 'success', title: t(way === 'past' ? 'undo.undidToast' : 'undo.redidToast', { label: entry.label }) })
      return true
    } catch (err) {
      pushToast(undoTrouble(err, t('common.actionFailed')))
      return false
    }
  }
  const jump = async (way: Way, index: number) => { if (await step(() => (way === 'past' ? jumpToPast(index) : jumpToFuture(index)), way)) setOpen(false) }

  const list = (way: Way, entries: UndoEntry[]) => entries.length > 0 && (
    <section>
      <h4 className="px-2 pt-2 pb-1 text-[12px] leading-[18px] font-medium text-[var(--ink-3)]">{t(way === 'past' ? 'undo.pastSection' : 'undo.futureSection')}</h4>
      {entries.map((entry, index) => (
        <button key={entry.id} type="button" disabled={readOnly || busy} data-testid={`undo-${way}-item-${index}`} data-way={way} className="weft-history-row" onClick={() => void jump(way, index)}>
          <span className="min-w-0 flex-1"><b>{entry.label}</b><small>{ago(entry.timestamp, zh)}</small></span>
          {way === 'past' ? <Undo2 size={14} /> : <Redo2 size={14} />}
        </button>
      ))}
    </section>
  )
  const seen = new Set([...past, ...future].flatMap((entry) => (entry.serverChangeId ? [entry.serverChangeId] : [])))

  return (
    <div className="weft-history-anchor relative flex shrink-0 items-center">
      {!isMobile && past.length + future.length > 0 && (
        <>
          <Tooltip label={t('undo.undo')} keys={['⌘', 'Z']} side="bottom">
            <button type="button" data-testid="top-undo-btn" disabled={readOnly || busy || !past.length} aria-label={t('undo.undo')} onClick={() => void step(undo, 'past')} className="weft-icon-btn"><Undo2 size={16} strokeWidth={1.75} /></button>
          </Tooltip>
          <Tooltip label={t('undo.redo')} keys={['⇧', '⌘', 'Z']} side="bottom">
            <button type="button" data-testid="top-redo-btn" disabled={readOnly || busy || !future.length} aria-label={t('undo.redo')} onClick={() => void step(redo, 'future')} className="weft-icon-btn"><Redo2 size={16} strokeWidth={1.75} /></button>
          </Tooltip>
        </>
      )}
      <Tooltip label={t('undo.historyTooltip')} side="bottom" disabled={open}>
        <button ref={anchorRef} type="button" data-testid="undo-history-trigger" aria-expanded={open} aria-label={t('undo.historyTitle')} onClick={() => setOpen((was) => !was)} className="weft-icon-btn">
          <History size={isMobile ? 20 : 16} strokeWidth={1.75} />
        </button>
      </Tooltip>
      <Popover open={open} anchorRef={anchorRef} onClose={() => setOpen(false)} name="history" label={t('undo.historyTitle')} width={320} testId="undo-history-popover" className="p-0">
        <header className="flex items-center justify-between px-4 pt-3 pb-1">
          <h3 className="text-[14px] leading-5 font-semibold text-[var(--ink)]">{t('undo.historyTitle')}</h3>
          {past.length + future.length > 0 && <button type="button" data-testid="undo-history-clear" className="weft-tool" onClick={() => { clear(); setOpen(false) }}>{t('undo.clearHistory')}</button>}
        </header>
        <div className="max-h-[min(420px,56vh)] overflow-y-auto px-2 pb-2">
          {!past.length && !future.length && <p className="px-2 py-2 text-[13px] leading-5 text-[var(--ink-3)]">{t('undo.empty')}</p>}
          {list('future', [...future].reverse())}
          {list('past', [...past].reverse())}
          <ServerChanges readOnly={readOnly} hiddenIds={seen} />
        </div>
        <button type="button" data-testid="history-open-trash" className="weft-history-trash" onClick={() => { setOpen(false); navigate('/trash') }}>
          <TrashGlyph state={facets?.trash_count ? 'full' : 'empty'} />
          <span className="flex-1">{zh ? '回收站' : 'Trash'}</span>
          {Boolean(facets?.trash_count) && <small>{facets!.trash_count!.toLocaleString()}</small>}
          <ChevronRight size={14} />
        </button>
      </Popover>
    </div>
  )
}
