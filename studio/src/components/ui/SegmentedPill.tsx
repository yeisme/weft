import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'

export interface SegmentedPillOption<T extends string> {
  value: T
  label: ReactNode
  icon?: ReactNode
  count?: number
  testId?: string
  disabled?: boolean
}

export interface SegmentedPillProps<T extends string> {
  value: T
  onChange: (val: T) => void
  options: readonly SegmentedPillOption<T>[]
  size?: 'xs' | 'sm'
  fullWidth?: boolean
  className?: string
  ariaLabel?: string
}

const SIZE_CLASSES: Record<'xs' | 'sm', string> = {
  xs: 'h-11 md:h-6 px-2 text-[11px] gap-1',
  sm: 'h-11 md:h-7 px-2.5 text-xs gap-1.5',
}

export function SegmentedPill<T extends string>({
  value,
  onChange,
  options,
  size = 'sm',
  fullWidth = false,
  className = '',
  ariaLabel,
}: SegmentedPillProps<T>) {
  const trackRef = useRef<HTMLDivElement | null>(null)
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const [indicator, setIndicator] = useState<{ left: number; width: number }>({ left: 0, width: 0 })
  const [ready, setReady] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  const updateScrollCue = useCallback(() => {
    const track = trackRef.current
    setCanScrollRight(Boolean(track && track.scrollLeft + track.clientWidth < track.scrollWidth - 1))
  }, [])

  const measure = useCallback(() => {
    const activeBtn = buttonRefs.current[value]
    if (!activeBtn) {
      setIndicator((prev) => (prev.width === 0 ? prev : { left: 0, width: 0 }))
      updateScrollCue()
      return
    }
    const left = activeBtn.offsetLeft
    const width = activeBtn.offsetWidth
    setIndicator((prev) => (prev.left === left && prev.width === width ? prev : { left, width }))
    updateScrollCue()
  }, [updateScrollCue, value])

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      measure()
      setReady(true)
    })
    const track = trackRef.current
    if (!track || typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(raf)
    }
    const observer = new ResizeObserver(() => measure())
    observer.observe(track)
    track.addEventListener('scroll', updateScrollCue, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
      track.removeEventListener('scroll', updateScrollCue)
    }
  }, [measure, options, updateScrollCue])

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const enabledIndices = options
      .map((opt, idx) => (!opt.disabled ? idx : -1))
      .filter((idx) => idx >= 0)
    if (enabledIndices.length === 0) return

    let targetIdx: number | null = null
    if (event.key === 'ArrowRight') {
      const pos = enabledIndices.indexOf(index)
      targetIdx = enabledIndices[(pos + 1) % enabledIndices.length]
    } else if (event.key === 'ArrowLeft') {
      const pos = enabledIndices.indexOf(index)
      targetIdx = enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length]
    } else if (event.key === 'Home') {
      targetIdx = enabledIndices[0]
    } else if (event.key === 'End') {
      targetIdx = enabledIndices[enabledIndices.length - 1]
    }
    if (targetIdx === null) return

    event.preventDefault()
    const targetOpt = options[targetIdx]
    if (targetOpt) {
      buttonRefs.current[targetOpt.value]?.focus()
      onChange(targetOpt.value)
    }
  }

  return (
    <div
      ref={trackRef}
      role="group"
      aria-label={ariaLabel}
      data-ready={ready ? 'true' : undefined}
      className={`at-well relative ${fullWidth ? 'flex w-full' : 'inline-flex max-w-full'} items-center gap-0.5 overflow-x-auto rounded-[var(--radius-control,10px)] border border-[var(--line)] p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
    >
      {indicator.width > 0 && (
        <span
          aria-hidden="true"
          style={{
            transform: `translateX(${indicator.left}px)`,
            width: `${indicator.width}px`,
          }}
          className={`pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded-[var(--radius-control-sm,8px)] at-paper border border-[var(--line)] bg-[var(--bg-elevated)] shadow-[var(--specular-top),var(--shadow-card)] motion-reduce:transition-none ${
            ready
              ? 'transition-transform duration-[var(--dur-popover)] ease-[var(--ease-spring)]'
              : ''
          }`}
        />
      )}
      {options.map((opt, index) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            ref={(el) => {
              buttonRefs.current[opt.value] = el
            }}
            type="button"
            data-testid={opt.testId}
            aria-pressed={active}
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
            onKeyDown={(e) => onKeyDown(e, index)}
            className={`at-press relative z-[1] inline-flex ${fullWidth ? 'min-w-0 flex-1' : 'shrink-0'} items-center justify-center whitespace-nowrap rounded-[var(--radius-control-sm,8px)] border border-transparent font-medium transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] focus-visible:shadow-[0_0_0_4px_var(--focus-halo)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 cursor-pointer ${SIZE_CLASSES[size]} ${
              active
                ? 'text-[var(--ink)]'
                : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
            }`}
          >
            {opt.icon && <span className="flex shrink-0 items-center">{opt.icon}</span>}
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={`ml-0.5 rounded-full px-1.5 py-px font-mono text-[10px] leading-tight tabular-nums ${
                  active
                    ? 'bg-[var(--bg-well)] text-[var(--ink-2)]'
                    : 'text-[var(--ink-3)]'
                }`}
              >
                {opt.count}
              </span>
            )}
          </button>
        )
      })}
      {canScrollRight && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 z-[2] w-6 rounded-r-[var(--radius-control,10px)] bg-[var(--bg-well)]"
          style={{ maskImage: 'linear-gradient(to right, transparent, var(--ink))' }}
        />
      )}
    </div>
  )
}
