import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { useI18n } from '../../i18n'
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

/** What lies over the board: the zoom at the bottom right, and what can be done with what is selected. */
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
  const zh = useI18n().locale === 'zh-CN'
  const spt = useM18SpacesT()
  return (
    <>
      {!readOnly && selectedEdgeId && (
        <div
          data-testid="canvas-edge-selected-hint"
          role="status"
          className="pointer-events-none absolute top-14 left-1/2 z-[25] -translate-x-1/2 weft-popover rounded-full px-3 py-1 text-[11px] text-[var(--ink-2)]"
        >
          {spt('edgeSelectedHint')}
        </div>
      )}
      <CanvasToolbar {...toolbar} />
      <p data-testid="canvas-interaction-hint" data-empty={nodes.length === 0 || undefined} className="weft-canvas-hint">
        {zh ? '双指滚动移动，⌘ 滚动缩放，双击空白新建' : 'Scroll to move, ⌘ scroll to zoom, double-click to add'}
      </p>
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
