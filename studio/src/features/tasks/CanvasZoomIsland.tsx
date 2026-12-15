import { useState, type ReactNode } from 'react'
import { Map, Maximize, Minus, Plus, RotateCcw } from 'lucide-react'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { CanvasViewport } from './canvasHelpers'
import { CanvasMinimap } from './CanvasMinimap'
import './spacesCraft.css'

export interface CanvasZoomIslandProps {
  zoom: number
  nodes: readonly CanvasNodeDTO[]
  selectedIds: ReadonlySet<string>
  viewport: CanvasViewport
  stageWidth: number
  stageHeight: number
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomReset: () => void
  onFitView: () => void
  onPanToWorld: (worldX: number, worldY: number) => void
  /** Optional children rendered in the island's top row (e.g. snap toggle). */
  children?: ReactNode
}

const ZOOM_PCT_ARIA = 'zoomIslandPercent'

/**
 * Unified bottom-right glass island (#33): minimap on top, `− 100% + ⤢ ▣` row below. Every
 * touch target is >= 44px on phones (`h-11 w-11 md:h-8 md:w-8`).
 */
export function CanvasZoomIsland({
  zoom,
  nodes,
  selectedIds,
  viewport,
  stageWidth,
  stageHeight,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onFitView,
  onPanToWorld,
  children,
}: CanvasZoomIslandProps) {
  const { st } = useM13SpatialT()
  const spt = useM18SpacesT()
  const [minimapOpen, setMinimapOpen] = useState(true)
  const pct = Math.round(zoom * 100)

  const iconBtn =
    'flex h-11 w-11 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] active:scale-[0.98] cursor-pointer'

  return (
    <div
      data-testid="canvas-zoom-island"
      className="weft-canvas-island pointer-events-auto absolute right-4 bottom-20 z-30 flex flex-col items-end gap-2 rounded-[16px] border border-[var(--line-strong)] p-1.5"
    >
      {minimapOpen && (
        <CanvasMinimap
          nodes={nodes}
          selectedIds={selectedIds}
          viewport={viewport}
          stageWidth={stageWidth}
          stageHeight={stageHeight}
          onPanToWorld={onPanToWorld}
        />
      )}
      <div
        role="toolbar"
        aria-label={spt('zoomIslandAria')}
        aria-orientation="horizontal"
        className="flex items-center gap-0.5 rounded-full border border-[var(--line)] bg-[var(--bg-surface)]/70 px-0.5 py-0.5"
      >
        {children}
        <button
          type="button"
          data-testid="canvas-zoom-out"
          title={st('canvas.zoomOut')}
          aria-label={st('canvas.zoomOut')}
          onClick={onZoomOut}
          className={iconBtn}
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          data-testid="canvas-zoom-pct"
          title={spt('zoomIslandReset')}
          aria-label={spt('zoomIslandReset')}
          onClick={onZoomReset}
          className="min-w-[44px] md:min-w-[40px] shrink-0 rounded-full py-2 md:py-0 text-center font-mono text-[11px] font-medium tabular-nums text-[var(--ink)] transition-colors duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          {spt(ZOOM_PCT_ARIA, { percent: pct })}
        </button>
        <button
          type="button"
          data-testid="canvas-zoom-in"
          title={st('canvas.zoomIn')}
          aria-label={st('canvas.zoomIn')}
          onClick={onZoomIn}
          className={iconBtn}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--line)]" />
        <button
          type="button"
          data-testid="canvas-fit-btn"
          title={st('canvas.fitView')}
          aria-label={st('canvas.fitView')}
          onClick={onFitView}
          className={iconBtn}
        >
          <Maximize className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          data-testid="canvas-minimap-toggle"
          aria-pressed={minimapOpen}
          title={spt('zoomIslandMinimapToggle')}
          aria-label={spt('zoomIslandMinimapToggle')}
          onClick={() => setMinimapOpen((v) => !v)}
          className={`${iconBtn} ${minimapOpen ? 'bg-[var(--signal-bg)] text-[var(--signal)]' : ''}`}
        >
          <Map className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          data-testid="canvas-zoom-reset"
          title={spt('zoomIslandReset')}
          aria-label={spt('zoomIslandReset')}
          onClick={onZoomReset}
          className={`${iconBtn} hidden md:flex`}
        >
          <RotateCcw className="h-3 w-3" />
        </button>
      </div>
    </div>
  )
}
