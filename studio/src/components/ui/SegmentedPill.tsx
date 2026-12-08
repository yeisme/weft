import type { ReactNode } from 'react'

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
  className?: string
  ariaLabel?: string
}

const SIZE_CLASSES: Record<'xs' | 'sm', string> = {
  xs: 'h-6 px-2 text-[11px] gap-1',
  sm: 'h-7 px-2.5 text-xs gap-1.5',
}

export function SegmentedPill<T extends string>({
  value,
  onChange,
  options,
  size = 'sm',
  className = '',
  ariaLabel,
}: SegmentedPillProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-0.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-0.5 ${className}`}
    >
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={opt.value}
            type="button"
            data-testid={opt.testId}
            aria-pressed={active}
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
            className={`inline-flex items-center justify-center whitespace-nowrap rounded-[8px] border font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 cursor-pointer ${SIZE_CLASSES[size]} ${
              active
                ? 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink)] shadow-xs'
                : 'border-transparent text-[var(--ink-2)] hover:text-[var(--ink)]'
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
    </div>
  )
}
