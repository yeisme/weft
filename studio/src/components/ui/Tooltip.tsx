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

function placeTooltip(trigger: HTMLElement, tip: HTMLElement, side: TooltipSide) {
  const anchor = trigger.getBoundingClientRect()
  const { width, height } = tip.getBoundingClientRect()
  const pad = 12
  const gap = 8
  const space = {
    left: anchor.left,
    right: window.innerWidth - anchor.right,
    top: anchor.top,
    bottom: window.innerHeight - anchor.bottom,
  }
  const horizontal = side === 'left' || side === 'right'
  const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
  const needed = (horizontal ? width : height) + gap + pad
  const flip = space[side] < needed && space[opposite[side]] > space[side]
  const placement = flip ? opposite[side] : side
  let left = anchor.left + (anchor.width - width) / 2
  let top = anchor.top + (anchor.height - height) / 2
  if (placement === 'left') left = anchor.left - width - gap
  if (placement === 'right') left = anchor.right + gap
  if (placement === 'top') top = anchor.top - height - gap
  if (placement === 'bottom') top = anchor.bottom + gap

  // Reduced motion can remove transforms. Keep both coordinates in viewport pixels.
  tip.style.left = `${Math.max(pad, Math.min(left, window.innerWidth - width - pad))}px`
  tip.style.top = `${Math.max(pad, Math.min(top, window.innerHeight - height - pad))}px`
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
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const open = Boolean(anchor && !disabled)

  useLayoutEffect(() => {
    const tip = tooltipRef.current
    if (!open || !anchor || !tip) return
    const place = () => placeTooltip(anchor, tip, side)
    place()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null
    observer?.observe(tip)
    observer?.observe(anchor)
    // An adjacent label or rail can move a fixed-size button after the resize event.
    const row = anchor.parentElement
    if (row) observer?.observe(row)
    row?.addEventListener('transitionend', place)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      observer?.disconnect()
      row?.removeEventListener('transitionend', place)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [anchor, open, side, label, keys])

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const showNow = useCallback(
    (el: HTMLElement) => {
      if (disabled || !el.isConnected || el.closest('[inert]')) return
      clearTimer()
      setAnchor(el)
    },
    [clearTimer, disabled],
  )

  const hideNow = useCallback(() => {
    clearTimer()
    if (open) lastTooltipClosedAt = Date.now()
    setAnchor(null)
  }, [clearTimer, open])

  const handlePointerEnter = useCallback(
    (el: HTMLElement) => {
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

  useEffect(() => clearTimer, [clearTimer, disabled])

  const childProps = isValidElement(children) ? children.props : {}
  const trigger = isValidElement(children)
    ? // eslint-disable-next-line react-hooks/refs
      cloneElement(children, {
        'aria-describedby': open ? tooltipId : childProps['aria-describedby'],
        onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
          if (e.pointerType !== 'touch') handlePointerEnter(e.currentTarget)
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
          // A tap can fire focus after pointerdown has already dismissed the label.
          if (!e.currentTarget.matches(':focus:not(:focus-visible)')) showNow(e.currentTarget)
          childProps.onFocus?.(e)
        },
        onBlur: (e: React.FocusEvent<HTMLElement>) => {
          hideNow()
          childProps.onBlur?.(e)
        },
      })
    : children

  return (
    <>
      {trigger}
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={tooltipRef}
              id={tooltipId}
              role="tooltip"
              style={{ position: 'fixed', zIndex: 'var(--z-tooltip)' }}
              className="weft-backdrop-enter pointer-events-none flex w-max max-w-[min(240px,calc(100vw-24px))] items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control-sm)] bg-[var(--ink)] px-2.5 py-1.5 text-xs text-[var(--bg-surface)] shadow-[var(--shadow-popover)]"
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
