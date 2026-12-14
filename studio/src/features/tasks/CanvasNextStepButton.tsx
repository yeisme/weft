import { ArrowUpRight, Loader2 } from 'lucide-react'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useCanvasCopyT } from './canvasCopy'

export interface CanvasNextStepButtonProps {
  busy: boolean
  disabled: boolean
  compact: boolean
  onExport: () => void
}

/**
 * The one prominent next-step control of the Spatial Canvas (#8): Canvas → Build export.
 * It is the ONLY filled `--accent` control on the screen; every other canvas affordance stays a
 * quiet glass / hairline pill so the eye lands here first.
 */
export function CanvasNextStepButton({ busy, disabled, compact, onExport }: CanvasNextStepButtonProps) {
  const { st } = useM13SpatialT()
  const ct = useCanvasCopyT()

  return (
    <button
      type="button"
      data-testid="canvas-next-step-btn"
      title={ct('nextStepHint')}
      aria-label={ct('nextStepAria')}
      aria-busy={busy}
      disabled={disabled || busy}
      onClick={onExport}
      className="inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--accent)] px-3 text-[11px] font-semibold text-[var(--accent-fg)] shadow-[var(--shadow-card)] transition-colors duration-[var(--dur-micro)] hover:bg-[var(--accent)]/90 disabled:pointer-events-none disabled:opacity-45 md:h-7 cursor-pointer"
    >
      {busy ? (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
      ) : (
        <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{busy ? ct('nextStepBusy') : compact ? ct('nextStepShort') : ct('nextStep')}</span>
      <span className="sr-only">{st('canvas.exportProjectHint')}</span>
    </button>
  )
}
