import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Bell, Trash2 } from 'lucide-react'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { useUIStore, type ToastTone } from '../../state/ui'
import { Tooltip } from './Tooltip'

const TONE_DOT: Record<ToastTone, string> = {
  info: 'bg-[var(--signal)]',
  success: 'bg-[var(--ok)]',
  warning: 'bg-[var(--star)]',
  error: 'bg-[var(--danger)]',
}

function formatClockTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

export function ToastInboxPopover() {
  const t = useM20ShellAiT()
  const history = useUIStore((s) => s.toastHistory)
  const unread = useUIStore((s) => s.unreadToastCount)
  const markRead = useUIStore((s) => s.markToastHistoryRead)
  const clearAll = useUIStore((s) => s.clearToastHistory)

  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 44, left: 12 })
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || typeof window === 'undefined') return
    const update = () => {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (!rect) return
      const width = 300
      const left = Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12))
      setPos({ top: rect.bottom + 8, left })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const handleToggle = () => {
    const next = !open
    setOpen(next)
    if (next) markRead()
  }

  return (
    <div className="relative">
      <Tooltip
        disabled={open}
        label={
          unread > 0
            ? `${t('inboxButtonLabel')} · ${t('inboxUnreadCount', { count: unread })}`
            : t('inboxButtonLabel')
        }
        side="bottom"
      >
        <button
          ref={triggerRef}
          type="button"
          data-testid="toast-inbox-btn"
          aria-label={t('inboxButtonLabel')}
          aria-expanded={open}
          onClick={handleToggle}
          className="relative flex h-11 w-11 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer md:h-7 md:w-7 md:rounded-[var(--radius-control-sm,8px)]"
        >
          <Bell className="h-3.5 w-3.5" />
          {unread > 0 && (
            <span
              data-testid="toast-inbox-unread-dot"
              className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[var(--signal)]"
            />
          )}
        </button>
      </Tooltip>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={t('inboxTitle')}
            data-testid="toast-inbox-popover"
            style={{ position: 'fixed', top: pos.top, left: pos.left, zIndex: 80 }}
            className="weft-glass-float w-[300px] max-w-[calc(100vw-24px)] rounded-[var(--radius-card,14px)] border border-[var(--line-strong)] p-2.5 shadow-[var(--shadow-float)]"
          >
            <div className="mb-2 flex items-center justify-between border-b border-[var(--line)] pb-1.5">
              <span className="text-[11px] font-semibold text-[var(--ink)]">{t('inboxTitle')}</span>
              {history.length > 0 && (
                <button
                  type="button"
                  data-testid="toast-inbox-clear"
                  onClick={clearAll}
                  className="inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[10px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                  <span>{t('inboxClearAll')}</span>
                </button>
              )}
            </div>

            {history.length === 0 ? (
              <p
                data-testid="toast-inbox-empty"
                className="py-6 text-center text-xs text-[var(--ink-3)]"
              >
                {t('inboxEmpty')}
              </p>
            ) : (
              <div className="max-h-64 space-y-1 overflow-y-auto pr-0.5">
                {history.map((item) => (
                  <div
                    key={item.id}
                    data-testid="toast-inbox-item"
                    className="flex items-start gap-2 rounded-[8px] px-2 py-1.5 hover:bg-[var(--bg-hover)]"
                  >
                    <span
                      className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${TONE_DOT[item.tone]}`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[11px] font-medium text-[var(--ink)]">
                          {item.title}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-[var(--ink-3)]">
                          {formatClockTime(item.createdAt)}
                        </span>
                      </div>
                      {item.description && (
                        <p className="mt-0.5 line-clamp-2 text-[10px] text-[var(--ink-2)]">
                          {item.description}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  )
}
