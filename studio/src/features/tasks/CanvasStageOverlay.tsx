import { LayoutDashboard, Loader2 } from 'lucide-react'
import { EmptyState } from '../../components/ui/EmptyState'

export interface CanvasStageOverlayProps {
  isHydrating: boolean
  showEmpty: boolean
  hydratingLabel: string
  emptyTitle: string
  emptyHint: string
}

/** Non-interactive stage chrome: the hydrating pill and the first-run EmptyState. */
export function CanvasStageOverlay({
  isHydrating,
  showEmpty,
  hydratingLabel,
  emptyTitle,
  emptyHint,
}: CanvasStageOverlayProps) {
  return (
    <>
      {isHydrating && (
        <div
          data-testid="canvas-hydrating-indicator"
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute top-3.5 left-1/2 z-[76] flex -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] shadow-[var(--shadow-float)]"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--signal)]" />
          <span>{hydratingLabel}</span>
        </div>
      )}

      {showEmpty && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <EmptyState
            testId="canvas-empty-state"
            icon={<LayoutDashboard className="h-5 w-5" />}
            title={emptyTitle}
            body={emptyHint}
          />
        </div>
      )}
    </>
  )
}
