import type { MouseEvent, ReactNode } from 'react'

/**
 * The shared Craft-grade card chrome of every rich embed (SVG, generative UI, HTML preview, video):
 * a hairline card, a quiet rail header with a mono badge, and a right-aligned action cluster.
 * Clicks stop here so a Live-editor block never starts editing underneath a card control.
 */
export function EmbedFrame({
  testId,
  label,
  icon,
  badge,
  caption,
  actions,
  footer,
  children,
}: {
  testId: string
  /** Accessible name of the whole card. */
  label: string
  icon: ReactNode
  badge: string
  caption?: ReactNode
  actions?: ReactNode
  footer?: ReactNode
  children: ReactNode
}) {
  return (
    <div
      data-testid={testId}
      role="group"
      aria-label={label}
      className="my-2.5 max-w-full overflow-hidden rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--bg-surface)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-[var(--line)] bg-[var(--bg-rail)] px-2.5 py-1">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
          <span className="shrink-0 text-[var(--ink-2)]">{icon}</span>
          <span className="shrink-0 rounded-[var(--radius-micro)] border border-[var(--line)] bg-[var(--bg-surface)] px-1 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--ink-2)]">
            {badge}
          </span>
          {caption && <span className="min-w-0 truncate">{caption}</span>}
        </span>
        {actions && <div className="flex shrink-0 items-center gap-0.5">{actions}</div>}
      </div>
      {children}
      {footer}
    </div>
  )
}

export function EmbedAction({
  label,
  icon,
  onClick,
  testId,
  pressed,
  disabled,
  withLabel = false,
}: {
  label: string
  icon: ReactNode
  onClick: (e: MouseEvent<HTMLButtonElement>) => void
  testId: string
  /** Toggle state (`aria-pressed`); leave undefined for plain actions. */
  pressed?: boolean
  disabled?: boolean
  /** Show the text next to the icon (primary actions); otherwise it is the tooltip / accessible name. */
  withLabel?: boolean
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation()
        onClick(e)
      }}
      className={`inline-flex min-h-8 items-center gap-1 rounded-[var(--radius-chip)] px-1.5 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-default disabled:opacity-60 md:min-h-6 cursor-pointer ${
        pressed
          ? 'bg-[var(--bg-active)] text-[var(--ink)]'
          : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
      }`}
    >
      {icon}
      {withLabel && <span>{label}</span>}
    </button>
  )
}

/**
 * Muted one-line status under a card (sanitizer notes, "still being written…"). A `div`, not a `p`:
 * cards render inside `.weft-prose`, whose unlayered `p { margin }` would beat these utilities.
 */
export function EmbedNote({ children, tone = 'muted', testId }: { children: ReactNode; tone?: 'muted' | 'warn'; testId?: string }) {
  return (
    <div
      data-testid={testId}
      role="status"
      className={`border-t border-[var(--line)] px-3 py-1.5 text-[11px] ${tone === 'warn' ? 'bg-[var(--star-bg)] text-[var(--star)]' : 'text-[var(--ink-3)]'}`}
    >
      {children}
    </div>
  )
}

/** The raw fence text, shown when a card cannot (or should not) be drawn. */
export function EmbedSource({ code, testId }: { code: string; testId: string }) {
  return (
    <pre
      data-testid={testId}
      className="max-h-[360px] overflow-auto whitespace-pre-wrap break-all bg-[var(--bg-well)] px-3 py-2 font-mono text-[11px] leading-relaxed text-[var(--ink-2)]"
    >
      {code}
    </pre>
  )
}
