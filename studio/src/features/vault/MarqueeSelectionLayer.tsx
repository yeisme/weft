import { useEffect, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useGalleryCraftT } from '../../i18n/galleryCraftCopy'
import type { MarqueeCursor, MarqueeMode, MarqueeRect, MarqueeSettlePayload } from './useMarqueeSelection'

export interface MarqueeSelectionLayerProps {
  active: boolean
  rect: MarqueeRect | null
  cursor: MarqueeCursor | null
  mode: MarqueeMode
  liveCount: number
  settle: MarqueeSettlePayload | null
  reducedMotion?: boolean
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val))
}

function resolveDockTarget(): { x: number; y: number } {
  if (typeof document !== 'undefined') {
    const dock = document.querySelector<HTMLElement>('[data-testid="library-batch-dock"]')
    if (dock) {
      const box = dock.getBoundingClientRect()
      if (box.width > 0 && box.height > 0) {
        return { x: box.left + box.width / 2 - 42, y: box.top + box.height / 2 - 14 }
      }
    }
  }
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  return { x: vw / 2 - 42, y: vh - 96 }
}

function SettlingCursorPill({
  settle,
  label,
  vw,
  vh,
}: {
  settle: MarqueeSettlePayload
  label: string
  vw: number
  vh: number
}) {
  const [targetPos, setTargetPos] = useState<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setTargetPos(resolveDockTarget())
    })
    return () => cancelAnimationFrame(raf)
  }, [])

  const startX = clamp(settle.x + 14, 12, Math.max(12, vw - 144))
  const startY = clamp(settle.y + 16, 12, Math.max(12, vh - 44))
  const dest = targetPos ?? { x: startX, y: startY }
  const morphing = targetPos !== null
  const pillStyle: CSSProperties = {
    transform: `translate3d(${dest.x}px, ${dest.y}px, 0) scale(${morphing ? 0.86 : 1})`,
    opacity: morphing ? 0 : 1,
    transition: 'transform var(--dur-drawer) var(--ease-spring), opacity var(--dur-popover) var(--ease-spring)',
  }

  return (
    <div
      data-testid="marquee-cursor-pill"
      data-phase="settling"
      style={pillStyle}
      className="pointer-events-none fixed left-0 top-0 z-[62] flex items-center gap-1.5 rounded-full border border-[var(--signal-border)] bg-[var(--bg-glass-strong)] px-2.5 py-1 text-[12px] font-semibold tabular-nums text-[var(--ink)] shadow-[var(--shadow-float)] backdrop-blur-md"
    >
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-[var(--signal)]" />
      <span>{label}</span>
    </div>
  )
}

/**
 * Renders the Editorial Atelier selection marquee rectangle inside the scroll canvas
 * plus a viewport-portaled floating cursor pill that morphs down into LibraryBatchDock on release.
 */
export function MarqueeSelectionLayer({
  active,
  rect,
  cursor,
  mode,
  liveCount,
  settle,
  reducedMotion = false,
}: MarqueeSelectionLayerProps) {
  const gc = useGalleryCraftT()
  const formatCount = (count: number) =>
    count === 1 ? gc('marquee.countOne') : gc('marquee.countMany', { count })

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800

  let pillNode: React.ReactNode = null
  if (active && cursor) {
    const px = clamp(cursor.x + 14, 12, Math.max(12, vw - 144))
    const py = clamp(cursor.y + 16, 12, Math.max(12, vh - 44))
    pillNode = (
      <div
        data-testid="marquee-cursor-pill"
        data-phase="dragging"
        data-mode={mode}
        style={{ transform: `translate3d(${px}px, ${py}px, 0)` }}
        className="pointer-events-none fixed left-0 top-0 z-[62] flex items-center gap-1.5 rounded-full border border-[var(--signal-border)] bg-[var(--bg-glass-strong)] px-2.5 py-1 text-[12px] font-semibold tabular-nums text-[var(--ink)] shadow-[var(--shadow-float)] backdrop-blur-md"
      >
        <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-[var(--signal)]" />
        <span>{formatCount(liveCount)}</span>
        {mode !== 'replace' && (
          <span className="rounded-full bg-[var(--signal-bg)] px-1.5 py-0.2 text-[12px] font-medium text-[var(--signal)]">
            {mode === 'add' ? `+ ${gc('marquee.modeAdd')}` : `− ${gc('marquee.modeSubtract')}`}
          </span>
        )}
      </div>
    )
  } else if (!active && settle && !reducedMotion) {
    pillNode = (
      <SettlingCursorPill
        key={settle.nonce}
        settle={settle}
        label={formatCount(settle.count)}
        vw={vw}
        vh={vh}
      />
    )
  }

  return (
    <>
      {active && rect && (
        <div
          role="presentation"
          aria-label={gc('marquee.regionAria')}
          data-testid="marquee-selection-rect"
          data-mode={mode}
          style={{
            transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
          }}
          className="pointer-events-none absolute left-0 top-0 z-[25] rounded-[var(--radius-control-sm,8px)] border border-[var(--signal)] bg-[var(--signal-bg)] shadow-[0_0_0_1px_var(--focus-halo)]"
        />
      )}
      {pillNode && typeof document !== 'undefined' ? createPortal(pillNode, document.body) : pillNode}
      <span className="sr-only" role="status" aria-live="polite">
        {active ? gc('marquee.liveSelected', { count: liveCount }) : ''}
      </span>
    </>
  )
}
