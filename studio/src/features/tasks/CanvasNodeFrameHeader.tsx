import { ChevronDown, ChevronRight } from 'lucide-react'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'

export interface CanvasNodeFrameHeaderProps {
  title: string
  /** Identity dot color (a `swatches.ts` hex, or `--ink-3`). */
  dot: string
  containedCount: number
  collapsed: boolean
  fallbackLabel: string
  collapseAria: string
  bodyMd?: string
  onToggleCollapse: () => void
}

/**
 * Group-frame header: identity chip + contained-card count + collapse toggle. Frames keep their
 * own shell so the frame and note branches stay readable, and their touch target is 44px on
 * phones (#9).
 */
export function CanvasNodeFrameHeader({
  title,
  dot,
  containedCount,
  collapsed,
  fallbackLabel,
  collapseAria,
  bodyMd,
  onToggleCollapse,
}: CanvasNodeFrameHeaderProps) {
  const spt = useM18SpacesT()

  return (
    <div className="relative z-10 flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <div className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ink)] shadow-2xs">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: dot }} />
          <span className="truncate">{title || fallbackLabel}</span>
          {containedCount > 0 && (
            <span className="rounded-full bg-[var(--bg-well)] px-1.5 font-mono text-[9.5px] tabular-nums text-[var(--ink-2)]">
              {spt('frameChildCount', { count: containedCount })}
            </span>
          )}
        </div>
        <button
          type="button"
          aria-label={collapseAria}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onToggleCollapse()
          }}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--bg-surface)]/90 text-[var(--ink-3)] transition-colors duration-[var(--dur-micro)] hover:text-[var(--ink)] md:h-5 md:w-5 cursor-pointer"
        >
          {collapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </button>
      </div>
      {!collapsed && bodyMd && <p className="px-3.5 text-[11px] text-[var(--ink-3)]">{bodyMd}</p>}
    </div>
  )
}
