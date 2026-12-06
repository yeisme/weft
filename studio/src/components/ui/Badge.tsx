import type { ReactNode } from 'react'

export type BadgeTone = 'neutral' | 'emerald' | 'amber' | 'danger' | 'info'

interface BadgeProps {
  tone?: BadgeTone
  children: ReactNode
  className?: string
  title?: string
}

const TONE_STYLES: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
  emerald: 'bg-[var(--emerald-bg)] text-[var(--emerald)]',
  amber: 'bg-[var(--amber-bg)] text-[var(--amber)]',
  danger: 'bg-[var(--danger-bg)] text-[var(--danger)]',
  info: 'bg-[var(--info-bg)] text-[var(--info)]',
}

export function Badge({ tone = 'neutral', children, className = '', title }: BadgeProps) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium leading-tight tabular-nums ${TONE_STYLES[tone]} ${className}`}
    >
      {children}
    </span>
  )
}
