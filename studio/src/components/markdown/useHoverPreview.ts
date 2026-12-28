import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

/**
 * #29 shared hover/focus preview driver for inline reference chips.
 * Opens after `delayMs` (420ms by default — deliberate dwell that prevents accidental popovers
 * when sweeping across chips), exposes `dwelling` + `dwellProgress` for radial progress ring
 * feedback, closes on leave/blur/`Esc`, and opens immediately on keyboard focus.
 */
export const HOVER_PREVIEW_DELAY_MS = 420

/** Above a word it is held by its foot, so however high it is, it never lies over the word itself. */
export interface HoverPreviewPlacement {
  top?: number
  bottom?: number
  left: number
  width: number
}

export interface UseHoverPreviewOptions {
  /** Anchor element; falls back to a fixed top-left placement when unavailable. */
  anchorRef: RefObject<HTMLElement | null>
  width: number
  estimatedHeight: number
  delayMs?: number
  enabled?: boolean
}

export interface HoverPreviewApi {
  open: boolean
  /** True while pointer is hovering and the dwell delay has not yet completed. */
  dwelling: boolean
  /** Normalized dwell progress in [0, 1] for radial ring feedback. */
  dwellProgress: number
  placement: HoverPreviewPlacement | null
  /** True once the pointer has entered the preview card itself (keeps it mounted). */
  insidePreview: boolean
  anchorProps: {
    onMouseEnter: () => void
    onMouseLeave: () => void
    onFocus: () => void
    onBlur: () => void
  }
  previewProps: {
    onMouseEnter: () => void
    onMouseLeave: () => void
  }
  close: () => void
}

export function computePlacement(
  rect: DOMRect | null,
  width: number,
  estimatedHeight: number,
): HoverPreviewPlacement {
  if (!rect || typeof window === 'undefined') return { top: 12, left: 12, width }
  const centeredLeft = rect.left + rect.width / 2 - width / 2
  const left = Math.max(12, Math.min(centeredLeft, window.innerWidth - width - 12))
  if (rect.top - estimatedHeight - 8 >= 12) return { bottom: window.innerHeight - rect.top + 8, left, width }
  return { top: Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - estimatedHeight - 12)), left, width }
}

export function useHoverPreview({
  anchorRef,
  width,
  estimatedHeight,
  delayMs = HOVER_PREVIEW_DELAY_MS,
  enabled = true,
}: UseHoverPreviewOptions): HoverPreviewApi {
  const [placement, setPlacement] = useState<HoverPreviewPlacement | null>(null)
  const [insidePreview, setInsidePreview] = useState(false)
  const [dwelling, setDwelling] = useState(false)
  const [dwellProgress, setDwellProgress] = useState(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rafRef = useRef<number | null>(null)
  const focusedRef = useRef(false)
  const hoveringRef = useRef(false)
  const insidePreviewRef = useRef(false)

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (rafRef.current !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [])

  const scheduleOpen = useCallback(
    (delay: number) => {
      clearTimer()
      if (delay <= 0) {
        setDwelling(false)
        setDwellProgress(1)
        setPlacement(computePlacement(anchorRef.current?.getBoundingClientRect() ?? null, width, estimatedHeight))
        return
      }
      setDwelling(true)
      setDwellProgress(0)
      const start = Date.now()
      if (typeof requestAnimationFrame !== 'undefined') {
        const tick = () => {
          const ratio = Math.min(1, (Date.now() - start) / delay)
          setDwellProgress(ratio)
          if (ratio < 1 && timerRef.current !== null) {
            rafRef.current = requestAnimationFrame(tick)
          } else {
            rafRef.current = null
          }
        }
        rafRef.current = requestAnimationFrame(tick)
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        if (rafRef.current !== null && typeof cancelAnimationFrame !== 'undefined') {
          cancelAnimationFrame(rafRef.current)
          rafRef.current = null
        }
        setDwelling(false)
        setDwellProgress(1)
        setPlacement(computePlacement(anchorRef.current?.getBoundingClientRect() ?? null, width, estimatedHeight))
      }, delay)
    },
    [anchorRef, clearTimer, estimatedHeight, width],
  )

  const setInside = useCallback((next: boolean) => {
    insidePreviewRef.current = next
    setInsidePreview(next)
  }, [])

  const maybeClose = useCallback(() => {
    if (hoveringRef.current || focusedRef.current || insidePreviewRef.current) return
    clearTimer()
    setDwelling(false)
    setDwellProgress(0)
    setPlacement(null)
  }, [clearTimer])

  const closeAll = useCallback(() => {
    hoveringRef.current = false
    focusedRef.current = false
    insidePreviewRef.current = false
    setInsidePreview(false)
    clearTimer()
    setDwelling(false)
    setDwellProgress(0)
    setPlacement(null)
  }, [clearTimer])

  useEffect(() => () => clearTimer(), [clearTimer])

  useEffect(() => {
    if (!placement) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAll()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeAll, placement])

  if (!enabled) {
    return {
      open: false,
      dwelling: false,
      dwellProgress: 0,
      placement: null,
      insidePreview: false,
      anchorProps: { onMouseEnter: () => {}, onMouseLeave: () => {}, onFocus: () => {}, onBlur: () => {} },
      previewProps: { onMouseEnter: () => {}, onMouseLeave: () => {} },
      close: () => {},
    }
  }

  return {
    open: placement !== null,
    dwelling,
    dwellProgress,
    placement,
    insidePreview,
    anchorProps: {
      onMouseEnter: () => {
        hoveringRef.current = true
        scheduleOpen(delayMs)
      },
      onMouseLeave: () => {
        hoveringRef.current = false
        maybeClose()
      },
      onFocus: () => {
        focusedRef.current = true
        scheduleOpen(0)
      },
      onBlur: () => {
        focusedRef.current = false
        maybeClose()
      },
    },
    previewProps: {
      onMouseEnter: () => setInside(true),
      onMouseLeave: () => {
        setInside(false)
        maybeClose()
      },
    },
    close: closeAll,
  }
}
