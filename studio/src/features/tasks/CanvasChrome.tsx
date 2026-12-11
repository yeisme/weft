import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import type { CanvasViewport } from './canvasHelpers'
import { CanvasBatchBar, type CanvasBatchBarProps } from './CanvasBatchBar'
import { CanvasToolbar, type CanvasToolbarProps } from './CanvasToolbar'
import { CanvasZoomIsland } from './CanvasZoomIsland'

export interface CanvasChromeProps {
  zoom: number
  viewport: CanvasViewport
  nodes: readonly CanvasNodeDTO[]
  selectedIds: ReadonlySet<string>
  selectedEdgeId: string | null
  readOnly: boolean
  stageWidth: number
  stageHeight: number
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomReset: () => void
  onFitView: () => void
  onPanToWorld: (worldX: number, worldY: number) => void
  toolbar: Omit<CanvasToolbarProps, 'onFitView'>
  batchBar?: Omit<CanvasBatchBarProps, 'selectedCount' | 'readOnly'>
}

/**
 * Floating chrome over the stage: the bottom-centre pill and the bottom-right glass island.
 * When a connector is selected, a hairline hint bar appears above the pill so the Delete key
 * is discoverable without a mouse.
 */
export function CanvasChrome({
  zoom,
  viewport,
  nodes,
  selectedIds,
  selectedEdgeId,
  readOnly,
  stageWidth,
  stageHeight,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onFitView,
  onPanToWorld,
  toolbar,
  batchBar,
}: CanvasChromeProps) {
  const spt = useM18SpacesT()
  return (
    <>
      {!readOnly && selectedEdgeId && (
        <div
          data-testid="canvas-edge-selected-hint"
          role="status"
          className="pointer-events-none absolute top-14 left-1/2 z-[25] -translate-x-1/2 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-1 text-[11px] text-[var(--ink-2)] shadow-2xs"
        >
          {spt('edgeSelectedHint')}
        </div>
      )}
      <CanvasToolbar {...toolbar} />
      {batchBar && (
        <CanvasBatchBar
          selectedCount={selectedIds.size}
          readOnly={readOnly}
          {...batchBar}
        />
      )}
      <CanvasZoomIsland
        zoom={zoom}
        nodes={nodes}
        selectedIds={selectedIds}
        viewport={viewport}
        stageWidth={stageWidth}
        stageHeight={stageHeight}
        onZoomIn={onZoomIn}
        onZoomOut={onZoomOut}
        onZoomReset={onZoomReset}
        onFitView={onFitView}
        onPanToWorld={onPanToWorld}
      >
        <span className="mx-0.5 h-4 w-px shrink-0 bg-[var(--line)]" />
      </CanvasZoomIsland>
    </>
  )
}
