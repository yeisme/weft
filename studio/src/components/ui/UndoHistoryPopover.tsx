import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { History, Redo2, RotateCcw, Trash2, Undo2 } from 'lucide-react'
import { useIsMobile } from '../../app/useIsMobile'
import { trashQuery } from '../../api/endpoints/changes'
import { useI18n, type TranslationKey } from '../../i18n'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { useUIStore } from '../../state/ui'
import { useUndoStore, type UndoEntry, type UndoScope } from '../../state/undoStore'
import { SegmentedPill } from './SegmentedPill'
import { Tooltip } from './Tooltip'
import { ServerChangesList, TrashRestoreTab } from './TrashRestoreTab'

type HistoryTab = 'ops' | 'trash'

const SCOPE_LABEL: Record<UndoScope, TranslationKey> = {
  vault: 'undo.scopeVault',
  markdown: 'undo.scopeMarkdown',
  canvas: 'undo.scopeCanvas',
  audio: 'undo.scopeAudio',
  tasks: 'undo.scopeTasks',
  system: 'undo.scopeSystem',
}

const BADGE_CLASS =
  'shrink-0 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-px text-[9px] font-medium text-[var(--ink-2)]'

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000))
  if (diffSec < 60) return `${diffSec}s`
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m`
  return `${Math.floor(diffMin / 60)}h`
}

function formatClockTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

function SessionRow({
  entry,
  kind,
  index,
  disabled,
  onJump,
}: {
  entry: UndoEntry
  kind: 'past' | 'future'
  index: number
  disabled: boolean
  onJump: (kind: 'past' | 'future', index: number) => void
}) {
  const { t } = useI18n()
  const isPast = kind === 'past'
  return (
    <button
      type="button"
      disabled={disabled}
      data-testid={`undo-${kind}-item-${index}`}
      onClick={() => onJump(kind, index)}
      className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer ${
        isPast ? '' : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
      }`}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {isPast ? (
          <RotateCcw className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
        ) : (
          <Redo2 className="h-3 w-3 shrink-0 text-[var(--signal)]" />
        )}
        <span className={`truncate text-[11px] ${isPast ? 'text-[var(--ink)]' : ''}`}>
          {entry.label}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1">
        <span data-testid={`undo-scope-${entry.scope}`} data-scope={entry.scope} className={BADGE_CLASS}>
          {t(SCOPE_LABEL[entry.scope])}
        </span>
        {entry.serverChangeId && <span className={BADGE_CLASS}>{t('undo.syncedBadge')}</span>}
        <span className="font-mono text-[10px] text-[var(--ink-3)]" title={formatClockTime(entry.timestamp)}>
          {formatClockTime(entry.timestamp)} · {formatRelativeTime(entry.timestamp)}
        </span>
      </span>
    </button>
  )
}

function SessionSection({
  title,
  kind,
  entries,
  disabled,
  onJump,
}: {
  title: string
  kind: 'past' | 'future'
  entries: UndoEntry[]
  disabled: boolean
  onJump: (kind: 'past' | 'future', index: number) => void
}) {
  if (entries.length === 0) return null
  return (
    <div>
      <div className="mb-1 px-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
        {title} ({entries.length})
      </div>
      <div className="space-y-0.5">
        {entries.map((entry, idx) => (
          <SessionRow key={entry.id} entry={entry} kind={kind} index={idx} disabled={disabled} onJump={onJump} />
        ))}
      </div>
    </div>
  )
}

function HistoryPanel({
  readOnly,
  busy,
  onJump,
  onClear,
  onUndo,
  onRedo,
}: {
  readOnly: boolean
  busy: boolean
  onJump: (kind: 'past' | 'future', index: number) => void
  onClear: () => void
  onUndo: () => void
  onRedo: () => void
}) {
  const { t } = useI18n()
  const tM20 = useM20ShellAiT()
  const past = useUndoStore((s) => s.past)
  const future = useUndoStore((s) => s.future)
  const [tab, setTab] = useState<HistoryTab>('ops')
  const trash = useQuery(trashQuery)
  const trashCount = trash.data?.total ?? trash.data?.items?.length ?? 0
  const totalCount = past.length + future.length
  const pastReversed = [...past].reverse()
  const futureReversed = [...future].reverse()
  const syncedIds = new Set(
    [...past, ...future].flatMap((entry) => (entry.serverChangeId ? [entry.serverChangeId] : [])),
  )

  return (
    <>
      <div className="mb-2 flex items-center justify-between border-b border-[var(--line)] pb-1.5">
        <span className="text-[11px] font-semibold text-[var(--ink)]">{tM20('historyRecentTitle')}</span>
        <div className="flex items-center gap-1">
          {tab === 'ops' && (
            <>
              <button
                type="button"
                data-testid="history-quick-undo"
                disabled={readOnly || busy || past.length === 0}
                onClick={onUndo}
                className="inline-flex items-center gap-0.5 rounded-[6px] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
              >
                <Undo2 className="h-2.5 w-2.5" />
                <span>{tM20('historyUndoOne')}</span>
              </button>
              <button
                type="button"
                data-testid="history-quick-redo"
                disabled={readOnly || busy || future.length === 0}
                onClick={onRedo}
                className="inline-flex items-center gap-0.5 rounded-[6px] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
              >
                <Redo2 className="h-2.5 w-2.5" />
                <span>{tM20('historyRedoOne')}</span>
              </button>
            </>
          )}
          {tab === 'ops' && totalCount > 0 && (
            <button
              type="button"
              data-testid="undo-history-clear"
              onClick={onClear}
              className="inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[10px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
            >
              <Trash2 className="h-2.5 w-2.5" />
              <span>{t('undo.clearHistory')}</span>
            </button>
          )}
        </div>
      </div>

      <SegmentedPill
        size="xs"
        value={tab}
        onChange={setTab}
        ariaLabel={t('undo.tabsAria')}
        className="mb-2 w-full [&>button]:flex-1"
        options={[
          { value: 'ops', label: t('undo.tabOps'), testId: 'undo-tab-ops' },
          { value: 'trash', label: t('trash.tab', { count: trashCount }), testId: 'undo-tab-trash' },
        ]}
      />

      {tab === 'trash' ? (
        <TrashRestoreTab readOnly={readOnly} />
      ) : (
        <div className="max-h-80 space-y-2.5 overflow-y-auto pr-0.5">
          {totalCount === 0 ? (
            <div className="py-3 text-center text-[11px] text-[var(--ink-3)]">{t('undo.empty')}</div>
          ) : (
            <>
              <SessionSection title={t('undo.pastSection')} kind="past" entries={pastReversed} disabled={readOnly || busy} onJump={onJump} />
              <SessionSection title={t('undo.futureSection')} kind="future" entries={futureReversed} disabled={readOnly || busy} onJump={onJump} />
            </>
          )}
          <ServerChangesList readOnly={readOnly} hiddenIds={syncedIds} />
        </div>
      )}
    </>
  )
}

export function UndoHistoryPopover() {
  const { t } = useI18n()
  const isMobile = useIsMobile()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const pushToast = useUIStore((s) => s.pushToast)

  const pastCount = useUndoStore((s) => s.past.length)
  const futureCount = useUndoStore((s) => s.future.length)
  const busy = useUndoStore((s) => s.busy)
  const undo = useUndoStore((s) => s.undo)
  const redo = useUndoStore((s) => s.redo)
  const jumpToPast = useUndoStore((s) => s.jumpToPast)
  const jumpToFuture = useUndoStore((s) => s.jumpToFuture)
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

  /** Runs one store step and toasts the outcome; resolves false when it failed. */
  const step = async (
    run: () => Promise<UndoEntry | null>,
    toastKey: 'undo.undidToast' | 'undo.redidToast',
  ): Promise<boolean> => {
    if (daemonReadonly || busy) return false
    try {
      const entry = await run()
      if (entry) pushToast({ tone: 'success', title: t(toastKey, { label: entry.label }) })
      return true
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
      return false
    }
  }

  const jump = async (kind: 'past' | 'future', index: number) => {
    const ok = await step(
      () => (kind === 'past' ? jumpToPast(index) : jumpToFuture(index)),
      kind === 'past' ? 'undo.undidToast' : 'undo.redidToast',
    )
    if (ok) setOpen(false)
  }

  const buttonClass =
    'flex h-5.5 w-5.5 items-center justify-center rounded-[6px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer'

  return (
    <div ref={containerRef} className="weft-history-anchor relative flex shrink-0 items-center">
      {isMobile ? (
        <button
          type="button"
          data-testid="undo-history-trigger"
          aria-expanded={open}
          title={t('undo.historyTooltip')}
          aria-label={t('undo.historyTitle')}
          onClick={() => setOpen((v) => !v)}
          className={`flex h-11 w-11 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--bg-surface)]/80 transition-colors cursor-pointer ${
            open
              ? 'border-[var(--line-strong)] bg-[var(--bg-active)] text-[var(--ink)]'
              : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
          }`}
        >
          <History className="h-4 w-4" />
        </button>
      ) : (
        <div className="inline-flex h-7 items-center gap-0.5">
          <Tooltip label={t('undo.undo')} keys={['⌘', 'Z']} side="bottom">
            <button
              type="button"
              data-testid="top-undo-btn"
              disabled={daemonReadonly || busy || pastCount === 0}
              aria-label={t('undo.undo')}
              onClick={() => void step(undo, 'undo.undidToast')}
              className={buttonClass}
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={t('undo.redo')} keys={['⇧', '⌘', 'Z']} side="bottom">
            <button
              type="button"
              data-testid="top-redo-btn"
              disabled={daemonReadonly || busy || futureCount === 0}
              aria-label={t('undo.redo')}
              onClick={() => void step(redo, 'undo.redidToast')}
              className={buttonClass}
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </Tooltip>
          <Tooltip label={t('undo.historyTooltip')} side="bottom" disabled={open}>
            <button
              type="button"
              data-testid="undo-history-trigger"
              aria-expanded={open}
              aria-label={t('undo.historyTitle')}
              onClick={() => setOpen((v) => !v)}
              className={`flex h-6 items-center gap-0.5 rounded-[var(--radius-control-sm,8px)] px-1.5 text-[10px] transition-colors cursor-pointer ${
                open
                  ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                  : 'text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              {pastCount + futureCount > 0 && (
                <span className="font-mono tabular-nums">{pastCount}</span>
              )}
            </button>
          </Tooltip>
        </div>
      )}

      {open && (
        <div
          data-testid="undo-history-popover"
          data-popover-open="true"
          className="absolute right-0 top-full z-[80] mt-2 w-80 rounded-[var(--radius-card,14px)] border border-[var(--line-strong)] bg-[var(--bg-elevated)] p-2.5 text-xs shadow-[var(--shadow-popover)]"
        >
          <HistoryPanel
            readOnly={daemonReadonly}
            busy={busy}
            onJump={(kind, index) => void jump(kind, index)}
            onUndo={() => void step(undo, 'undo.undidToast')}
            onRedo={() => void step(redo, 'undo.redidToast')}
            onClear={() => {
              clear()
              setOpen(false)
            }}
          />
        </div>
      )}
    </div>
  )
}
