import type { ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'

/** `line` folds in a part of a form between two hairlines; `ghost` is a word to press. */
export type DisclosureVariant = 'ghost' | 'line'

export interface DisclosureProps {
  label: ReactNode
  icon?: ReactNode
  badge?: ReactNode
  defaultOpen?: boolean
  variant?: DisclosureVariant
  className?: string
  summaryClassName?: string
  contentClassName?: string
  dataTestId?: string
  children: ReactNode
}

export function Disclosure({
  label,
  icon,
  badge,
  defaultOpen = false,
  variant = 'ghost',
  className = '',
  summaryClassName = '',
  contentClassName = '',
  dataTestId,
  children,
}: DisclosureProps) {
  if (variant === 'line') {
    return (
      <details open={defaultOpen || undefined} data-testid={dataTestId} className={`group weft-disclosure border-y border-[var(--line)] ${className}`.trim()}>
        <summary className={`flex min-h-11 cursor-pointer select-none items-center justify-between gap-2 text-[13px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] ${summaryClassName}`.trim()}>
          <span className="flex min-w-0 items-center gap-2">
            {icon && <span className="flex shrink-0 items-center text-[var(--ink-3)]">{icon}</span>}
            <span className="truncate">{label}</span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            {badge}
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)] transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] group-open:rotate-180 motion-reduce:transition-none" />
          </span>
        </summary>
        <div className={`pb-4 ${contentClassName}`.trim()}>{children}</div>
      </details>
    )
  }

  return (
    <details
      open={defaultOpen || undefined}
      data-testid={dataTestId}
      className={`group weft-disclosure ${className}`.trim()}
    >
      <summary
        className={`-ml-2 inline-flex w-fit cursor-pointer select-none items-center gap-1.5 rounded-[var(--radius-control-sm,8px)] px-2 py-1 text-[13px] leading-5 font-medium text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] ${summaryClassName}`.trim()}
      >
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)] transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] group-open:rotate-90 motion-reduce:transition-none" />
        {icon && <span className="flex shrink-0 items-center text-[var(--ink-3)]">{icon}</span>}
        <span>{label}</span>
        {badge}
      </summary>
      <div className={`mt-3 ${contentClassName}`.trim()}>{children}</div>
    </details>
  )
}
