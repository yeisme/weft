import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useSwipeDismiss } from './useSwipeDismiss'
import { takeModalEscape, useModalLayer } from './useModalLayer'

interface MobileBottomSheetProps {
  open: boolean
  onClose: () => void
  title?: ReactNode
  /** Accessible name; falls back to `title` when that is a plain string. */
  ariaLabel?: string
  closeLabel?: string
  children: ReactNode
  testId?: string
  className?: string
}

/**
 * Touch-first bottom sheet: backdrop tap, Escape and a drag-down grabber all dismiss it.
 * Sheets sit below dialogs and notifications.
 */
export function MobileBottomSheet({
  open,
  onClose,
  title,
  ariaLabel,
  closeLabel = 'Close',
  children,
  testId,
  className = '',
}: MobileBottomSheetProps) {
  const sheetRef = useRef<HTMLElement>(null)
  useModalLayer(sheetRef, open)

  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  const { handlers, style, offsetY } = useSwipeDismiss({
    onDismiss: () => onCloseRef.current(),
    enabled: open,
    scrollRef: sheetRef,
  })

  useEffect(() => {
    if (!open) return
    const previouslyFocused = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    sheetRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (takeModalEscape(event, sheetRef.current)) onCloseRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
      previouslyFocused?.focus?.()
    }
  }, [open])

  if (!open) return null

  const backdropAlpha = Math.max(0, 0.35 * (1 - Math.max(0, offsetY) / 360))

  return (
    <div
      data-testid={testId ? `${testId}-backdrop` : undefined}
      style={{ backgroundColor: `rgba(0, 0, 0, ${backdropAlpha.toFixed(3)})` }}
      className="fixed inset-0 z-[var(--z-sheet)] transition-colors duration-[var(--dur-micro)]"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel ?? (typeof title === 'string' ? title : undefined)}
        tabIndex={-1}
        data-testid={testId}
        style={style}
        className={`music-sheet-enter absolute inset-x-0 bottom-0 max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-[28px] border border-b-0 border-[var(--line)] bg-[var(--bg-surface)] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-[var(--shadow-float)] outline-none ${className}`}
      >
        <div
          data-testid="sheet-grabber"
          className="relative flex min-h-[44px] touch-none cursor-grab items-center justify-center py-3"
          {...handlers}
        >
          <div className="h-1 w-9 rounded-full bg-[var(--line-strong)]" />
          {!title && (
            <button type="button" aria-label={closeLabel} onClick={onClose} className="absolute -right-2 top-0 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-[var(--ink-2)]">
              <X size={18} strokeWidth={1.9} aria-hidden="true" />
            </button>
          )}
        </div>
        {title && (
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="min-w-0 truncate text-sm font-semibold text-[var(--ink)]">{title}</h2>
            <button
              type="button"
              aria-label={closeLabel}
              onClick={onClose}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        {children}
      </section>
    </div>
  )
}
