import { useEffect } from 'react'
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react'
import { clearAllToastTimers, useUIStore, type ToastTone } from '../../state/ui'

const TONE_ICON: Record<ToastTone, typeof Info> = {
  info: Info,
  success: CheckCircle2,
  warning: TriangleAlert,
  error: AlertCircle,
}

const TONE_COLOR: Record<ToastTone, string> = {
  info: 'text-[var(--signal)]',
  success: 'text-[var(--ok)]',
  warning: 'text-[var(--star)]',
  error: 'text-[var(--danger)]',
}

export function ToastViewport() {
  const toasts = useUIStore((s) => s.toasts)
  const dismissToast = useUIStore((s) => s.dismissToast)

  useEffect(() => {
    return () => {
      clearAllToastTimers()
    }
  }, [])

  if (toasts.length === 0) return null

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-[85] flex w-full max-w-xs flex-col gap-1.5"
    >
      {toasts.map((toast) => {
        const Icon = TONE_ICON[toast.tone]
        return (
          <div
            key={toast.id}
            className="weft-popover pointer-events-auto flex items-start gap-2.5 rounded-[8px] border border-[var(--line-strong)] px-3 py-2.5"
          >
            <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${TONE_COLOR[toast.tone]}`} />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-[var(--ink)]">{toast.title}</div>
              {toast.description && (
                <div className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-2)]">
                  {toast.description}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="rounded-[4px] p-0.5 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
