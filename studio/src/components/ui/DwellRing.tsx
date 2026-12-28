import type { CSSProperties } from 'react'

const DWELL_MS = 520
const RING_RADIUS = 8
const RING_CIRC = Number((2 * Math.PI * RING_RADIUS).toFixed(2))

/** Turns while the picture or page of a preview is on its way. */
export function PreviewLoadingOrbit({
  label,
  compact = false,
  className = '',
  testId = 'preview-loading-orbit',
}: {
  label?: string
  compact?: boolean
  className?: string
  testId?: string
}) {
  return (
    <div
      data-testid={testId}
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center gap-2 ${compact ? '' : 'weft-preview-shimmer h-full w-full'} ${className}`}
    >
      <div className="relative flex h-9 w-9 items-center justify-center">
        <svg viewBox="0 0 36 36" className="weft-preview-orbit-outer absolute inset-0 h-full w-full" aria-hidden="true">
          <circle cx="18" cy="18" r="14" fill="none" stroke="var(--line-strong)" strokeWidth="1.5" opacity="0.5" />
          <circle cx="18" cy="18" r="14" fill="none" stroke="var(--signal)" strokeWidth="2" strokeLinecap="round" strokeDasharray="24 64" />
        </svg>
        <svg viewBox="0 0 36 36" className="weft-preview-orbit-inner absolute inset-1.5 h-6 w-6" aria-hidden="true">
          <circle cx="18" cy="18" r="12" fill="none" stroke="var(--ink-2)" strokeWidth="1.75" strokeLinecap="round" strokeDasharray="16 60" opacity="0.65" />
        </svg>
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--signal)]" />
      </div>
      {label ? <span className="relative z-10 text-[12px] font-medium text-[var(--ink-3)]">{label}</span> : null}
    </div>
  )
}

/** Fills up while the pointer rests on something whose preview is about to open. */
export function HoverDwellRing({
  active,
  open = false,
  dwellMs = DWELL_MS,
  size = 20,
  testId,
  className = '',
}: {
  active: boolean
  open?: boolean
  dwellMs?: number
  size?: number
  testId?: string
  className?: string
}) {
  const visible = active || open
  const arcStyle = { '--dwell-circ': String(RING_CIRC), '--dwell-duration': `${dwellMs}ms` } as CSSProperties
  return (
    <span
      data-testid={testId}
      data-dwelling={active ? 'true' : 'false'}
      data-open={open ? 'true' : 'false'}
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full transition-opacity duration-[var(--dur-micro)] ${
        visible ? 'opacity-100' : 'opacity-0 pointer-events-none'
      } ${className}`}
    >
      <svg viewBox="0 0 22 22" width={size} height={size} className="block -rotate-90 overflow-visible">
        <circle cx="11" cy="11" r={RING_RADIUS} fill="var(--bg-surface)" stroke="var(--line-strong)" strokeWidth="2" />
        {active ? (
          <circle
            key="dwell-active"
            cx="11"
            cy="11"
            r={RING_RADIUS}
            fill="none"
            stroke="var(--signal)"
            strokeWidth="2.2"
            strokeLinecap="round"
            style={arcStyle}
            className="weft-dwell-ring-arc"
          />
        ) : open ? (
          <circle cx="11" cy="11" r={RING_RADIUS} fill="none" stroke="var(--signal)" strokeWidth="2.2" />
        ) : null}
        <circle cx="11" cy="11" r="2.2" fill={visible ? 'var(--signal)' : 'var(--ink-3)'} />
      </svg>
    </span>
  )
}
