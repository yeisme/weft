import type { PointerEvent as ReactPointerEvent } from 'react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'

export interface CanvasConnectPortsProps {
  node: CanvasNodeDTO
  height: number
  onStartConnect: (
    node: CanvasNodeDTO,
    portWorldX: number,
    portWorldY: number,
    e: ReactPointerEvent<HTMLButtonElement>,
  ) => void
}

const PORT_CLASS =
  'absolute z-30 h-3 w-3 rounded-full border-2 border-[var(--bg-surface)] bg-[var(--signal)] opacity-0 shadow-xs transition-opacity group-hover/node:opacity-100 hover:scale-125 cursor-crosshair'

/** Four hover-reveal connection ports (#34 family): right / left / bottom / top. */
export function CanvasConnectPorts({ node, height, onStartConnect }: CanvasConnectPortsProps) {
  const { st } = useM13SpatialT()
  const w = node.w || 260
  const cx = node.x + w / 2
  const cy = node.y + height / 2
  const ports: Array<{
    side: 'right' | 'left' | 'bottom' | 'top'
    x: number
    y: number
    className: string
  }> = [
    { side: 'right', x: node.x + w, y: cy, className: '-right-1.5 top-1/2 -translate-y-1/2' },
    { side: 'left', x: node.x, y: cy, className: '-left-1.5 top-1/2 -translate-y-1/2' },
    { side: 'bottom', x: cx, y: node.y + height, className: '-bottom-1.5 left-1/2 -translate-x-1/2' },
    { side: 'top', x: cx, y: node.y, className: '-top-1.5 left-1/2 -translate-x-1/2' },
  ]
  return (
    <>
      {ports.map((p) => (
        <button
          key={p.side}
          type="button"
          title={st('canvas.connectHint')}
          aria-label={st('canvas.connectHint')}
          data-testid={`canvas-port-${node.id}-${p.side}`}
          onPointerDown={(e) => onStartConnect(node, p.x, p.y, e)}
          className={`${PORT_CLASS} ${p.className}`}
        />
      ))}
    </>
  )
}
