import { useEffect, useRef, useState } from 'react'
import { History, Redo2, RotateCcw, Trash2, Undo2 } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000))
  if (diffSec < 60) return `${diffSec}s`
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m`
  return `${Math.floor(diffMin / 60)}h`
}

export function UndoHistoryPopover() {
  const { t } = useI18n()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const past = useUndoStore((s) => s.past)
  const future = useUndoStore((s) => s.future)
  const busy = useUndoStore((s) => s.busy)
  const undo = useUndoStore((s) => s.undo)
  const redo = useUndoStore((s) => s.redo)
  const clear = useUndoStore((s) => s.clear)

  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const handleUndo = async () => {
    if (daemonReadonly || busy || past.length === 0) return
    try {
      const undone = await undo()
      if (undone) {
        pushToast({ tone: 'success', title: t('undo.undidToast', { label: undone.label }) })
      }
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const handleRedo = async () => {
    if (daemonReadonly || busy || future.length === 0) return
    try {
      const redone = await redo()
      if (redone) {
        pushToast({ tone: 'success', title: t('undo.redidToast', { label: redone.label }) })
      }
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const undoStepsTo = async (indexFromTop: number) => {
    if (daemonReadonly || busy) return
    try {
      let lastLabel = ''
      for (let i = 0; i <= indexFromTop; i += 1) {
        const entry = await undo()
        if (!entry) break
        lastLabel = entry.label
      }
      if (lastLabel) {
        pushToast({ tone: 'success', title: t('undo.undidToast', { label: lastLabel }) })
      }
      setOpen(false)
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const redoStepsTo = async (indexFromTop: number) => {
    if (daemonReadonly || busy) return
    try {
      let lastLabel = ''
      for (let i = 0; i <= indexFromTop; i += 1) {
        const entry = await redo()
        if (!entry) break
        lastLabel = entry.label
      }
      if (lastLabel) {
        pushToast({ tone: 'success', title: t('undo.redidToast', { label: lastLabel }) })
      }
      setOpen(false)
    } catch (err) {
      pushToast({ tone: 'error', title: err instanceof Error ? err.message : String(err) })
    }
  }

  const totalCount = past.length + future.length
  const pastReversed = [...past].reverse()
  const futureReversed = [...future].reverse()

  return (
    <div ref={containerRef} className="relative flex shrink-0 items-center">
      <div className="inline-flex h-7 items-center rounded-[9px] border border-[var(--line)] bg-[var(--bg-surface)]/80 p-0.5">
        <button
          type="button"
          data-testid="top-undo-btn"
          disabled={daemonReadonly || busy || past.length === 0}
          title={`${t('undo.undo')} (⌘Z)`}
          aria-label={t('undo.undo')}
          onClick={() => void handleUndo()}
          className="flex h-5.5 w-5.5 items-center justify-center rounded-[6px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
        >
          <Undo2 className="h-3 w-3" />
        </button>
        <button
          type="button"
          data-testid="top-redo-btn"
          disabled={daemonReadonly || busy || future.length === 0}
          title={`${t('undo.redo')} (⇧⌘Z)`}
          aria-label={t('undo.redo')}
          onClick={() => void handleRedo()}
          className="flex h-5.5 w-5.5 items-center justify-center rounded-[6px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
        >
          <Redo2 className="h-3 w-3" />
        </button>
        <button
          type="button"
          data-testid="undo-history-trigger"
          aria-expanded={open}
          title={t('undo.historyTooltip')}
          aria-label={t('undo.historyTitle')}
          onClick={() => setOpen((v) => !v)}
          className={`flex h-5.5 items-center gap-0.5 rounded-[6px] px-1 text-[10px] transition-colors cursor-pointer ${
            open
              ? 'bg-[var(--bg-active)] text-[var(--ink)]'
              : 'text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
          }`}
        >
          <History className="h-3 w-3" />
          {totalCount > 0 && <span className="font-mono tabular-nums">{past.length}</span>}
        </button>
      </div>

      {open && (
        <div
          data-testid="undo-history-popover"
          data-popover-open="true"
          className="absolute right-0 top-full z-[75] mt-2 w-72 rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-2.5 text-xs shadow-[var(--shadow-float)]"
        >
          <div className="mb-2 flex items-center justify-between border-b border-[var(--line)] pb-1.5">
            <span className="text-[11px] font-semibold text-[var(--ink)]">
              {t('undo.historyTitle')}
            </span>
            {totalCount > 0 && (
              <button
                type="button"
                data-testid="undo-history-clear"
                onClick={() => {
                  clear()
                  setOpen(false)
                }}
                className="inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[10px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
              >
                <Trash2 className="h-2.5 w-2.5" />
                <span>{t('undo.clearHistory')}</span>
              </button>
            )}
          </div>

          {totalCount === 0 ? (
            <div className="py-5 text-center text-[11px] text-[var(--ink-3)]">
              {t('undo.empty')}
            </div>
          ) : (
            <div className="max-h-72 space-y-2.5 overflow-y-auto pr-0.5">
              {pastReversed.length > 0 && (
                <div>
                  <div className="mb-1 px-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
                    {t('undo.pastSection')} ({pastReversed.length})
                  </div>
                  <div className="space-y-0.5">
                    {pastReversed.map((entry, idx) => (
                      <button
                        key={entry.id}
                        type="button"
                        disabled={daemonReadonly || busy}
                        data-testid={`undo-past-item-${idx}`}
                        onClick={() => void undoStepsTo(idx)}
                        className="flex w-full items-center justify-between gap-2 rounded-[8px] px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <RotateCcw className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
                          <span className="truncate text-[11px] text-[var(--ink)]">
                            {entry.label}
                          </span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-[var(--ink-3)]">
                          {formatRelativeTime(entry.timestamp)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {futureReversed.length > 0 && (
                <div>
                  <div className="mb-1 px-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
                    {t('undo.futureSection')} ({futureReversed.length})
                  </div>
                  <div className="space-y-0.5">
                    {futureReversed.map((entry, idx) => (
                      <button
                        key={entry.id}
                        type="button"
                        disabled={daemonReadonly || busy}
                        data-testid={`undo-future-item-${idx}`}
                        onClick={() => void redoStepsTo(idx)}
                        className="flex w-full items-center justify-between gap-2 rounded-[8px] px-2 py-1.5 text-left text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-40 cursor-pointer"
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <Redo2 className="h-3 w-3 shrink-0 text-[var(--signal)]" />
                          <span className="truncate text-[11px]">{entry.label}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-[var(--ink-3)]">
                          {formatRelativeTime(entry.timestamp)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
