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
  neutral: 'text-[var(--ink-3)]',
  ok: 'text-[var(--ok)]',
  star: 'text-[var(--star)]',
  danger: 'text-[var(--danger)]',
  signal: 'text-[var(--signal)]',
}

/** A state or a kind, said in one word in its colour. It has no ground of its own: a page of pills says nothing any more. */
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
      className={`inline-flex shrink-0 items-center gap-1.5 text-[12px] leading-[18px] font-medium whitespace-nowrap tabular-nums ${TONE_STYLES[tone]} ${className}`}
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
