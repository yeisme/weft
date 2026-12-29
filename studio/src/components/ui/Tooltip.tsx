import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactElement,
} from 'react'
import { createPortal } from 'react-dom'

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right'

export interface TooltipProps {
  label: string
  keys?: string[]
  side?: TooltipSide
  disabled?: boolean
  children: ReactElement<HTMLAttributes<HTMLElement>>
}

const COLD_DELAY_MS = 500
const WARM_WINDOW_MS = 800
let lastTooltipClosedAt = 0

export function resetTooltipWarmState(): void {
  lastTooltipClosedAt = 0
}

export function Tooltip({
  label,
  keys,
  side = 'top',
  disabled = false,
  children,
}: TooltipProps) {
  const tooltipId = useId()
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState<{ top: number; left: number; actualSide: TooltipSide }>({
    top: 0,
    left: 0,
    actualSide: side,
  })
  const [clampedLeft, setClampedLeft] = useState<number | null>(null)

  useLayoutEffect(() => {
    if (!open || !tooltipRef.current || typeof window === 'undefined') {
      setClampedLeft(null)
      return
    }
    const width = tooltipRef.current.getBoundingClientRect().width
    if (width <= 0) return
    const pad = 12
    const vw = window.innerWidth
    let nextLeft: number
    if (coords.actualSide === 'top' || coords.actualSide === 'bottom') {
      const half = width / 2
      nextLeft = Math.max(pad + half, Math.min(coords.left, vw - pad - half))
    } else if (coords.actualSide === 'left') {
      nextLeft = Math.max(pad + width, Math.min(coords.left, vw - pad))
    } else {
      nextLeft = Math.max(pad, Math.min(coords.left, vw - pad - width))
    }
    setClampedLeft(nextLeft)
  }, [coords.actualSide, coords.left, open, label])

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const updatePosition = useCallback(
    (el: HTMLElement | null) => {
      if (!el || typeof el.getBoundingClientRect !== 'function') return
      const rect = el.getBoundingClientRect()
      const gap = 8
      let actualSide = side
      if (side === 'top' && rect.top < 44) actualSide = 'bottom'
      if (
        side === 'bottom' &&
        typeof window !== 'undefined' &&
        window.innerHeight - rect.bottom < 44
      ) {
        actualSide = 'top'
      }

      let top = rect.top - gap
      let left = rect.left + rect.width / 2
      if (actualSide === 'bottom') top = rect.bottom + gap
      if (actualSide === 'left') {
        top = rect.top + rect.height / 2
        left = rect.left - gap
      }
      if (actualSide === 'right') {
        top = rect.top + rect.height / 2
        left = rect.right + gap
      }
      setCoords({ top, left, actualSide })
    },
    [side],
  )

  const showNow = useCallback(
    (el: HTMLElement | null) => {
      if (disabled) return
      clearTimer()
      updatePosition(el)
      setOpen(true)
    },
    [clearTimer, disabled, updatePosition],
  )

  const hideNow = useCallback(() => {
    clearTimer()
    setOpen((prev) => {
      if (prev) lastTooltipClosedAt = Date.now()
      return false
    })
  }, [clearTimer])

  const handlePointerEnter = useCallback(
    (el: HTMLElement | null) => {
      if (disabled) return
      clearTimer()
      const isWarm = Date.now() - lastTooltipClosedAt <= WARM_WINDOW_MS
      if (isWarm) {
        showNow(el)
        return
      }
      timerRef.current = setTimeout(() => showNow(el), COLD_DELAY_MS)
    },
    [clearTimer, disabled, showNow],
  )

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hideNow()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [hideNow, open])

  useEffect(() => () => clearTimer(), [clearTimer])

  const childProps = isValidElement(children) ? children.props : {}
  const trigger = isValidElement(children)
    ? // eslint-disable-next-line react-hooks/refs
      cloneElement(children, {
        'aria-describedby': open ? tooltipId : childProps['aria-describedby'],
        onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
          handlePointerEnter(e.currentTarget)
          childProps.onPointerEnter?.(e)
        },
        onPointerLeave: (e: React.PointerEvent<HTMLElement>) => {
          hideNow()
          childProps.onPointerLeave?.(e)
        },
        // Whoever presses the button knows what it is.
        onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
          hideNow()
          childProps.onPointerDown?.(e)
        },
        onFocus: (e: React.FocusEvent<HTMLElement>) => {
          showNow(e.currentTarget)
          childProps.onFocus?.(e)
        },
        onBlur: (e: React.FocusEvent<HTMLElement>) => {
          hideNow()
          childProps.onBlur?.(e)
        },
      })
    : children

  const transformBySide: Record<TooltipSide, string> = {
    top: 'translate(-50%, -100%)',
    bottom: 'translate(-50%, 0)',
    left: 'translate(-100%, -50%)',
    right: 'translate(0, -50%)',
  }

  return (
    <>
      {trigger}
      {open && !disabled && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={tooltipRef}
              id={tooltipId}
              role="tooltip"
              style={{
                position: 'fixed',
                top: coords.top,
                left: clampedLeft ?? coords.left,
                transform: transformBySide[coords.actualSide],
                zIndex: 'var(--z-tooltip)',
              }}
              className="weft-backdrop-enter pointer-events-none flex max-w-[calc(100vw-24px)] items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control-sm)] bg-[var(--ink)] px-2.5 py-1.5 text-xs text-[var(--bg-surface)] shadow-[var(--shadow-popover)]"
            >
              <span className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">{label}</span>
              {keys && keys.length > 0 && (
                <span className="inline-flex items-center gap-0.5">
                  {keys.map((k, idx) => (
                    <kbd
                      key={`${k}-${idx}`}
                      className="weft-kbd border-[color-mix(in_srgb,var(--bg-surface)_22%,transparent)] bg-[color-mix(in_srgb,var(--bg-surface)_16%,transparent)] text-current"
                    >
                      {k}
                    </kbd>
                  ))}
                </span>
              )}
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
