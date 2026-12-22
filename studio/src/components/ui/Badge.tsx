import type { ReactNode } from 'react'

export type BadgeTone = 'neutral' | 'ok' | 'star' | 'danger' | 'signal'

interface BadgeProps {
  tone?: BadgeTone
  dot?: boolean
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

export function Badge({
  tone = 'neutral',
  dot = false,
  children,
  className = '',
  title,
}: BadgeProps) {
  return (
    <span
      title={title}
      className={`at-paper inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-tight tabular-nums ${TONE_STYLES[tone]} ${className}`}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
            tone === 'neutral' ? 'bg-[var(--ink-3)]' : 'bg-current'
          }`}
        />
      )}
      {children}
    </span>
  )
}
