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

interface ToastCardProps {
  toast: ToastItem
  indexFromFront: number
  expanded: boolean
  from: 'top' | 'bottom'
  dismissLabel: string
  onDismiss: (id: string) => void
}

function ToastCard({ toast, indexFromFront, expanded, from, dismissLabel, onDismiss }: ToastCardProps) {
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

  // Older ones lie behind the newest with only an edge showing, until somebody points at the stack.
  const behind = !expanded && indexFromFront > 0
  const stackScale = behind ? 1 - 0.05 * indexFromFront : 1
  const stackY = behind ? (from === 'top' ? 10 : -10) * indexFromFront : 0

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
        transformOrigin: from,
        zIndex: 85 - indexFromFront,
      }}
      data-from={from}
      data-behind={behind || undefined}
      className={`weft-glass-float weft-toast pointer-events-auto z-[var(--z-toast)] flex items-start gap-2.5 rounded-[var(--radius-card,14px)] px-3.5 py-2 transition-transform duration-[var(--dur-drawer)] ease-[var(--ease-spring)] motion-reduce:transition-none ${
        behind ? 'absolute inset-0 overflow-hidden' : 'relative'
      }`}
    >
      {/* Every part stands in a first line of 28 pixels, so that sign, words and buttons share one middle. */}
      <span className={`grid h-7 shrink-0 place-items-center ${TONE_COLOR[toast.tone]}`}><Icon size={16} /></span>
      <div className="min-w-0 flex-1 py-1 text-[13px] leading-5">
        <div className="font-medium break-words text-[var(--ink)]">{toast.title}</div>
        {toast.description && <div className="text-[12px] leading-[18px] text-[var(--ink-2)]">{toast.description}</div>}
      </div>
      {toast.action && (
        <button type="button" className="weft-tool !h-7 !px-2.5 !text-[var(--signal)] max-md:-my-2 max-md:!h-11" onPointerDown={(e) => e.stopPropagation()} onClick={() => { toast.action!.run(); onDismiss(toast.id) }}>{toast.action.label}</button>
      )}
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label={dismissLabel}
        className="-my-2 -mr-2.5 flex h-11 w-11 md:my-0 md:-mr-1 md:h-7 md:w-7 shrink-0 items-center justify-center rounded-[var(--radius-micro,4px)] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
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

  // The newest lies in front. Fanned out, it stays where it came in and the older ones go on from there.
  const { className, from } = dockStack.toastViewport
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
      className={`pointer-events-none fixed flex ${from === 'top' ? 'flex-col' : 'flex-col-reverse'} gap-2 md:w-[356px] ${className}`}
    >
      {ordered.map((toast, idx) => (
        <ToastCard
          key={toast.id}
          toast={toast}
          indexFromFront={idx}
          expanded={expanded}
          from={from}
          dismissLabel={st('toastDismiss')}
          onDismiss={dismissToast}
        />
      ))}
    </div>
  )
}
