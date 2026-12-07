import type { ReactNode } from 'react'

export type BadgeTone = 'neutral' | 'ok' | 'star' | 'danger' | 'signal'

interface BadgeProps {
  tone?: BadgeTone
  children: ReactNode
  className?: string
  title?: string
}

const TONE_STYLES: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--bg-well)] text-[var(--ink-2)] border-[var(--line)]',
  ok: 'bg-[var(--ok-bg)] text-[var(--ok)] border-[var(--ok-border)]',
  star: 'bg-[var(--star-bg)] text-[var(--star)] border-[var(--star-border)]',
  danger: 'bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger-border)]',
  signal: 'bg-[var(--signal-bg)] text-[var(--signal)] border-[var(--signal-border)]',
}

export function Badge({ tone = 'neutral', children, className = '', title }: BadgeProps) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[11px] font-medium leading-tight tabular-nums ${TONE_STYLES[tone]} ${className}`}
    >
      {children}
    </span>
  )
}
