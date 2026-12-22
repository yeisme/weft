import type { ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'

export type DisclosureVariant = 'ghost' | 'card'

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
  if (variant === 'card') {
    return (
      <details
        open={defaultOpen || undefined}
        data-testid={dataTestId}
        className={`at-paper group weft-disclosure rounded-[var(--radius-control,10px)] border border-[var(--line)] bg-[var(--bg-canvas)] transition-colors duration-[var(--dur-micro)] open:border-[var(--line-strong)] ${className}`.trim()}
      >
        <summary
          className={`flex cursor-pointer select-none items-center justify-between gap-2 rounded-[var(--radius-control,10px)] px-3 py-2 text-xs font-medium text-[var(--ink-2)] transition-colors duration-[var(--dur-micro)] hover:text-[var(--ink)] ${summaryClassName}`.trim()}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {icon && <span className="flex shrink-0 items-center text-[var(--ink-3)]">{icon}</span>}
            <span className="at-kicker truncate">{label}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {badge}
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)] transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] group-open:rotate-180 motion-reduce:transition-none" />
          </span>
        </summary>
        <div className={`px-3 pb-3 pt-2.5 ${contentClassName}`.trim()}>
          <div className="at-rule mb-2.5" aria-hidden="true" />
          {children}
        </div>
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
        className={`inline-flex w-fit cursor-pointer select-none items-center gap-1.5 rounded-[var(--radius-control-sm,8px)] border border-transparent px-2 py-1 text-xs font-medium text-[var(--ink-2)] transition-[background-color,border-color,color] duration-[var(--dur-micro)] hover:border-[var(--line)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] group-open:border-[var(--line)] group-open:bg-[var(--bg-well)] group-open:text-[var(--ink)] ${summaryClassName}`.trim()}
      >
        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)] transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] group-open:rotate-90 motion-reduce:transition-none" />
        {icon && <span className="flex shrink-0 items-center text-[var(--ink-3)]">{icon}</span>}
        <span className="at-kicker">{label}</span>
        {badge}
      </summary>
      <div className={`mt-3 ${contentClassName}`.trim()}>{children}</div>
    </details>
  )
}
