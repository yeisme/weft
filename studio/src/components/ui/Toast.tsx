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
  info: 'text-[var(--info)]',
  success: 'text-[var(--emerald)]',
  warning: 'text-[var(--amber)]',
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
      className="pointer-events-none fixed bottom-6 right-6 z-50 flex w-full max-w-sm flex-col gap-2"
    >
      {toasts.map((toast) => {
        const Icon = TONE_ICON[toast.tone]
        return (
          <div
            key={toast.id}
            className="weft-glass weft-float pointer-events-auto flex items-start gap-3 rounded-2xl px-4 py-3"
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${TONE_COLOR[toast.tone]}`} />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-[var(--text-primary)]">{toast.title}</div>
              {toast.description && (
                <div className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  {toast.description}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
