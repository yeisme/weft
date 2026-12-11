import {
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'

export interface UseSwipeDismissOptions {
  onDismiss: () => void
  enabled?: boolean
  thresholdPx?: number
  velocityThreshold?: number
  scrollRef?: RefObject<HTMLElement | null>
}

export interface UseSwipeDismissResult {
  handlers: {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void
    onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void
  }
  style: CSSProperties
  dragging: boolean
  offsetY: number
}

const UPWARD_DAMPING = 0.2

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function useSwipeDismiss({
  onDismiss,
  enabled = true,
  thresholdPx = 90,
  velocityThreshold = 0.5,
  scrollRef,
}: UseSwipeDismissOptions): UseSwipeDismissResult {
  const [dragging, setDragging] = useState(false)
  const [offsetY, setOffsetY] = useState(0)

  const activePointerId = useRef<number | null>(null)
  const hasCaptured = useRef(false)
  const startY = useRef(0)
  const startTime = useRef(0)
  const rawDeltaY = useRef(0)

  const reset = useCallback(() => {
    activePointerId.current = null
    hasCaptured.current = false
    rawDeltaY.current = 0
    setDragging(false)
    setOffsetY(0)
  }, [])

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled) return
      const target = e.target as HTMLElement | null
      if (
        target?.closest(
          'button, a, input, textarea, select, [role="button"], [role="slider"], [data-no-swipe]',
        )
      ) {
        return
      }
      if (scrollRef?.current && scrollRef.current.scrollTop > 0) return
      activePointerId.current = e.pointerId
      hasCaptured.current = false
      startY.current = e.clientY
      startTime.current = e.timeStamp || Date.now()
      rawDeltaY.current = 0
    },
    [enabled, scrollRef],
  )

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || activePointerId.current !== e.pointerId) return
      const dy = e.clientY - startY.current
      if (!hasCaptured.current) {
        if (Math.abs(dy) <= 6) return
        hasCaptured.current = true
        setDragging(true)
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId)
        } catch {
          // Synthetic test events without active pointer id may throw.
        }
      }
      rawDeltaY.current = dy
      const damped = dy < 0 ? dy * UPWARD_DAMPING : dy
      setOffsetY(damped)
    },
    [enabled],
  )

  const finishGesture = useCallback(
    (e: ReactPointerEvent<HTMLElement>, allowDismiss: boolean) => {
      if (activePointerId.current !== e.pointerId) return
      const dy = rawDeltaY.current
      const now = e.timeStamp || Date.now()
      const elapsed = Math.max(1, now - startTime.current)
      const velocity = dy / elapsed
      const shouldDismiss = allowDismiss && (dy > thresholdPx || velocity > velocityThreshold)
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture?.(e.pointerId)
        }
      } catch {
        // Ignore synthetic release errors.
      }
      reset()
      if (shouldDismiss) onDismiss()
    },
    [onDismiss, reset, thresholdPx, velocityThreshold],
  )

  const onPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => finishGesture(e, true),
    [finishGesture],
  )

  const onPointerCancel = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => finishGesture(e, false),
    [finishGesture],
  )

  const reduced = prefersReducedMotion()
  const style: CSSProperties = reduced
    ? { transition: 'none' }
    : {
        transform: offsetY !== 0 ? `translateY(${offsetY}px)` : undefined,
        transition: dragging ? 'none' : 'transform var(--dur-sheet) var(--ease-sheet)',
      }

  return {
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    },
    style,
    dragging,
    offsetY,
  }
}
