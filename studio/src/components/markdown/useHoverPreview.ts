import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

/**
 * #29 shared hover/focus preview driver for inline reference chips.
 * Opens after `delayMs` (200ms by default — long enough that a cursor passing through a line of
 * chips does not flicker popovers), closes immediately on leave/blur/`Esc`, and cancels the
 * pending open when the pointer leaves before the delay elapses. Keyboard focus opens at once.
 */
export const HOVER_PREVIEW_DELAY_MS = 200

export interface HoverPreviewPlacement {
  top: number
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
  const aboveTop = rect.top - estimatedHeight - 8
  const top = aboveTop >= 12 ? aboveTop : Math.min(rect.bottom + 8, Math.max(12, window.innerHeight - estimatedHeight - 12))
  return { top: Math.max(12, top), left, width }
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
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const focusedRef = useRef(false)
  const hoveringRef = useRef(false)
  const insidePreviewRef = useRef(false)

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const scheduleOpen = useCallback(
    (delay: number) => {
      clearTimer()
      if (delay <= 0) {
        setPlacement(computePlacement(anchorRef.current?.getBoundingClientRect() ?? null, width, estimatedHeight))
        return
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null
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
    setPlacement(null)
  }, [clearTimer])

  const closeAll = useCallback(() => {
    hoveringRef.current = false
    focusedRef.current = false
    insidePreviewRef.current = false
    setInsidePreview(false)
    clearTimer()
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
      placement: null,
      insidePreview: false,
      anchorProps: { onMouseEnter: () => {}, onMouseLeave: () => {}, onFocus: () => {}, onBlur: () => {} },
      previewProps: { onMouseEnter: () => {}, onMouseLeave: () => {} },
      close: () => {},
    }
  }

  return {
    open: placement !== null,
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
