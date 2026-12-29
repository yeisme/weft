import { Loader2 } from 'lucide-react'
import { BoardIcon } from '../../components/icons/places'
import { EmptyState } from '../../components/ui/EmptyState'

/** What stands on a board while it is being filled, and while nothing lies on it. */
export function CanvasStageOverlay({ isHydrating, showEmpty, hydratingLabel, emptyTitle, emptyHint }: { isHydrating: boolean; showEmpty: boolean; hydratingLabel: string; emptyTitle: string; emptyHint: string }) {
  return (
    <>
      {isHydrating && <div role="status" aria-live="polite" data-testid="canvas-hydrating-indicator" className="weft-canvas-say weft-popover pointer-events-none"><Loader2 size={14} className="animate-spin text-[var(--ink-3)]" aria-hidden="true" />{hydratingLabel}</div>}
      {showEmpty && <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 pb-32"><EmptyState testId="canvas-empty-state" icon={<BoardIcon size={30} />} title={emptyTitle} body={emptyHint} /></div>}
    </>
  )
}
