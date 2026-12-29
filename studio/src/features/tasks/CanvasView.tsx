import { useState } from 'react'
import { Map as MapIcon, Maximize, Minus, Plus } from 'lucide-react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { Tooltip } from '../../components/ui/Tooltip'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { useCanvasCopyT } from './canvasCopy'
import type { CanvasViewport } from './canvasHelpers'
import { CanvasMinimap } from './CanvasMinimap'

const MAP_KEY = 'weft-canvas-map'
const wanted = () => { try { return localStorage.getItem(MAP_KEY) !== 'off' } catch { return true } }

export interface CanvasViewProps {
  nodes: readonly CanvasNodeDTO[]
  selectedIds: ReadonlySet<string>
  viewport: CanvasViewport
  stageWidth: number
  stageHeight: number
  onZoom: (way: 1 | -1) => void
  onZoomOne: () => void
  onFitView: () => void
  onPanToWorld: (worldX: number, worldY: number) => void
}

/** How near one stands to the board, and what lies around the part that is seen. */
export function CanvasView({ nodes, selectedIds, viewport, stageWidth, stageHeight, onZoom, onZoomOne, onFitView, onPanToWorld }: CanvasViewProps) {
  const ct = useCanvasCopyT()
  const spt = useM18SpacesT()
  const [map, setMap] = useState(wanted)
  const turn = () => setMap((was) => { try { localStorage.setItem(MAP_KEY, was ? 'off' : 'on') } catch { /* it is only remembered for now */ } return !was })
  const button = (testId: string, label: string, Icon: typeof Plus, onClick: () => void, pressed?: boolean) => (
    <Tooltip label={label}><button type="button" className="weft-icon-btn" data-size="sm" data-testid={testId} aria-label={label} aria-pressed={pressed} onClick={onClick}><Icon size={15} strokeWidth={1.8} /></button></Tooltip>
  )
  return (
    <div className="weft-canvas-view" data-testid="canvas-zoom-island" onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {map && nodes.length > 0 && <CanvasMinimap nodes={nodes} selectedIds={selectedIds} viewport={viewport} stageWidth={stageWidth} stageHeight={stageHeight} onPanToWorld={onPanToWorld} />}
      <div className="weft-canvas-zoom" role="toolbar" aria-label={spt('zoomIslandAria')}>
        {button('canvas-zoom-out', ct('zoomOut'), Minus, () => onZoom(-1))}
        <Tooltip label={ct('zoomOne')}><button type="button" className="weft-canvas-percent" data-testid="canvas-zoom-pct" aria-label={`${Math.round(viewport.zoom * 100)}% · ${ct('zoomOne')}`} onClick={onZoomOne}>{Math.round(viewport.zoom * 100)}%</button></Tooltip>
        {button('canvas-zoom-in', ct('zoomIn'), Plus, () => onZoom(1))}
        {button('canvas-fit-btn', ct('zoomWhole'), Maximize, onFitView)}
        {nodes.length > 0 && <span className="max-md:hidden">{button('canvas-minimap-toggle', ct('map'), MapIcon, turn, map)}</span>}
      </div>
    </div>
  )
}
