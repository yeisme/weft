import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import type { CanvasNodeActs } from './canvasActs'

const SIDES = ['right', 'left', 'bottom', 'top'] as const

/** Where a line can be drawn from. The right one comes with the pointer, all four with the card that is chosen. */
export function CanvasConnectPorts({ node, height, onStartConnect }: { node: CanvasNodeDTO; height: number } & Pick<CanvasNodeActs, 'onStartConnect'>) {
  const { st } = useM13SpatialT()
  const w = node.w || 260
  const at = { right: [w, height / 2], left: [0, height / 2], bottom: [w / 2, height], top: [w / 2, 0] } as const
  return SIDES.map((side) => (
    <button key={side} type="button" tabIndex={-1} className="weft-port" data-side={side} title={st('canvas.connectHint')} aria-label={st('canvas.connectHint')} data-testid={`canvas-port-${node.id}-${side}`}
      style={{ left: at[side][0], top: at[side][1] }} onPointerDown={(e) => onStartConnect(node, node.x + at[side][0], node.y + at[side][1], e)} onClick={(e) => e.stopPropagation()} />
  ))
}
