import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'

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

/** Dragging the grabber further than this (px) dismisses the sheet. */
const DISMISS_DISTANCE_PX = 96

/**
 * Touch-first bottom sheet: backdrop tap, Escape and a drag-down grabber all dismiss it.
 * z-[72] keeps it under Modal (75) and ToastViewport (85).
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
  const dragOrigin = useRef<number | null>(null)
  const [dragY, setDragY] = useState(0)
  const [dragging, setDragging] = useState(false)

  // Parents usually pass an inline `onClose`; keep the lifecycle effect independent of its identity.
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  useEffect(() => {
    if (!open) return
    const previouslyFocused = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    sheetRef.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
      previouslyFocused?.focus?.()
    }
  }, [open])

  if (!open) return null

  const onGrabStart = (event: PointerEvent<HTMLDivElement>) => {
    dragOrigin.current = event.clientY
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setDragging(true)
  }
  const onGrabMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragOrigin.current === null) return
    setDragY(Math.max(0, event.clientY - dragOrigin.current))
  }
  const onGrabEnd = () => {
    if (dragOrigin.current === null) return
    dragOrigin.current = null
    setDragging(false)
    if (dragY > DISMISS_DISTANCE_PX) onClose()
    setDragY(0)
  }

  return (
    <div
      data-testid={testId ? `${testId}-backdrop` : undefined}
      className="fixed inset-0 z-[72] bg-black/35"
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
        style={{
          transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
          transition: dragging ? 'none' : undefined,
        }}
        className={`music-sheet-enter absolute inset-x-0 bottom-0 max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-[28px] border border-b-0 border-[var(--line)] bg-[var(--bg-surface)] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-[var(--shadow-float)] outline-none ${className}`}
      >
        <div
          data-testid="sheet-grabber"
          className="touch-none cursor-grab py-3"
          onPointerDown={onGrabStart}
          onPointerMove={onGrabMove}
          onPointerUp={onGrabEnd}
          onPointerCancel={onGrabEnd}
        >
          <div className="mx-auto h-1 w-10 rounded-full bg-[var(--line-strong)]" />
        </div>
        {title && (
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="min-w-0 truncate text-sm font-semibold text-[var(--ink)]">{title}</h2>
            <button
              type="button"
              aria-label={closeLabel}
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--bg-hover)]"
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
