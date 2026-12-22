import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react'
import { useShellT } from '../../i18n/m18ShellCopy'
import { clearAllToastTimers, useUIStore, type ToastItem, type ToastTone } from '../../state/ui'
import { useDockStack } from './useDockStack'
import { useToastDeck } from './useToastDeck'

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

const TONE_STUB: Record<ToastTone, string> = {
  info: 'bg-[var(--signal)]',
  success: 'bg-[var(--ok)]',
  warning: 'bg-[var(--star)]',
  error: 'bg-[var(--danger)]',
}

interface ToastCardProps {
  toast: ToastItem
  indexFromFront: number
  expanded: boolean
  dismissLabel: string
  onDismiss: (id: string) => void
}

function ToastCard({ toast, indexFromFront, expanded, dismissLabel, onDismiss }: ToastCardProps) {
  const Icon = TONE_ICON[toast.tone]
  const startX = useRef<number | null>(null)
  const startTime = useRef(0)
  const [dragX, setDragX] = useState(0)

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    startX.current = e.clientX
    startTime.current = e.timeStamp || Date.now()
  }
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (startX.current === null) return
    setDragX(Math.max(0, e.clientX - startX.current))
  }
  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (startX.current === null) return
    const dx = Math.max(0, e.clientX - startX.current)
    const elapsed = Math.max(1, (e.timeStamp || Date.now()) - startTime.current)
    const width = e.currentTarget.getBoundingClientRect().width || 356
    startX.current = null
    setDragX(0)
    if (dx > width * 0.45 || dx / elapsed > 0.5) {
      onDismiss(toast.id)
    }
  }

  const stackScale = expanded ? 1 : Math.max(0.85, 1 - 0.05 * indexFromFront)
  const stackY = expanded ? 0 : -10 * indexFromFront
  const stackOpacity = expanded ? 1 : Math.max(0.76, 1 - 0.08 * indexFromFront)

  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      style={{
        transform: `translate3d(${dragX}px, ${stackY}px, 0) scale(${stackScale})`,
        opacity: stackOpacity,
        zIndex: 85 - indexFromFront,
      }}
      className={`weft-glass-float at-paper relative pointer-events-auto z-[85] flex items-start gap-2.5 rounded-[var(--radius-card,14px)] border border-[var(--line-strong)] px-3.5 py-2.5 shadow-[var(--shadow-float)] transition-[transform,opacity] duration-[var(--dur-drawer)] ease-[var(--ease-spring)] motion-reduce:transition-none ${
        !expanded && indexFromFront > 0 ? 'absolute inset-x-0 bottom-0' : 'relative'
      }`}
    >
      <span aria-hidden="true" className={`absolute inset-y-2 left-0 w-0.5 rounded-full ${TONE_STUB[toast.tone]}`} />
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
        onClick={() => onDismiss(toast.id)}
        aria-label={dismissLabel}
        className="-mr-1 -mt-1 flex h-11 w-11 md:mr-0 md:mt-0 md:h-6 md:w-6 shrink-0 items-center justify-center rounded-[var(--radius-micro,4px)] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
      >
        <X className="h-3.5 w-3.5 md:h-3 md:w-3" />
      </button>
    </div>
  )
}

export function ToastViewport() {
  const toasts = useUIStore((s) => s.toasts)
  const dismissToast = useUIStore((s) => s.dismissToast)
  const dockStack = useDockStack()
  const st = useShellT()
  const { visibleToasts, expanded, setExpanded } = useToastDeck(toasts, dismissToast)

  useEffect(() => {
    return () => {
      clearAllToastTimers()
    }
  }, [])

  if (visibleToasts.length === 0) return null

  const ordered = [...visibleToasts].reverse()

  return (
    <div
      data-testid="toast-viewport"
      role="region"
      aria-label={st('toastRegionLabel')}
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      onFocus={() => setExpanded(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setExpanded(false)
        }
      }}
      className={`pointer-events-none fixed flex flex-col gap-2 md:w-[356px] ${dockStack.toastViewport.className}`}
    >
      {ordered.map((toast, idx) => (
        <ToastCard
          key={toast.id}
          toast={toast}
          indexFromFront={idx}
          expanded={expanded}
          dismissLabel={st('toastDismiss')}
          onDismiss={dismissToast}
        />
      ))}
    </div>
  )
}
