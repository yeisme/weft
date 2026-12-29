import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useCanvasCopyT } from './canvasCopy'
import { effectiveNodeHeight, type CanvasViewport } from './canvasHelpers'

export interface CanvasMinimapProps {
  nodes: readonly CanvasNodeDTO[]
  selectedIds: ReadonlySet<string>
  viewport: CanvasViewport
  stageWidth: number
  stageHeight: number
  onPanToWorld: (worldX: number, worldY: number) => void
}

const WIDE = 152
const HIGH = 98
const AIR = 10
const WAYS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

/** The whole board made small, and in it the part that is seen. Pressing somewhere goes there. */
export function CanvasMinimap({ nodes, selectedIds, viewport, stageWidth, stageHeight, onPanToWorld }: CanvasMinimapProps) {
  const { st } = useM13SpatialT()
  const ct = useCanvasCopyT()
  const map = useRef<SVGSVGElement>(null)
  const held = useRef(false)

  const view = { x: -viewport.x / viewport.zoom, y: -viewport.y / viewport.zoom, w: Math.max(320, stageWidth || 960) / viewport.zoom, h: Math.max(240, stageHeight || 600) / viewport.zoom }
  const boxes = [view, ...nodes.map((node) => ({ x: node.x, y: node.y, w: node.w || 260, h: effectiveNodeHeight(node) }))]
  const left = Math.min(...boxes.map((box) => box.x))
  const top = Math.min(...boxes.map((box) => box.y))
  const w = Math.max(600, Math.max(...boxes.map((box) => box.x + box.w)) - left)
  const h = Math.max(400, Math.max(...boxes.map((box) => box.y + box.h)) - top)
  const scale = Math.min((WIDE - AIR * 2) / w, (HIGH - AIR * 2) / h)
  const dx = (WIDE - w * scale) / 2
  const dy = (HIGH - h * scale) / 2
  const place = (box: { x: number; y: number; w: number; h: number }, least: number) => ({
    x: dx + (box.x - left) * scale, y: dy + (box.y - top) * scale, width: Math.max(least, box.w * scale), height: Math.max(least, box.h * scale),
  })

  const go = (e: PointerEvent<SVGSVGElement>) => {
    const box = map.current?.getBoundingClientRect()
    if (box) onPanToWorld(left + (e.clientX - box.left - dx) / scale, top + (e.clientY - box.top - dy) / scale)
  }
  const letGo = () => { held.current = false }
  const keys = (e: KeyboardEvent) => {
    const way = WAYS[e.key]
    if (!way) return
    e.preventDefault()
    e.stopPropagation()
    onPanToWorld(view.x + view.w * (0.5 + way[0] / 4), view.y + view.h * (0.5 + way[1] / 4))
  }

  return (
    <div role="group" aria-label={st('canvas.minimapAria')} data-testid="canvas-minimap" onDoubleClick={(e) => e.stopPropagation()}>
      <svg ref={map} className="weft-canvas-map" width={WIDE} height={HIGH} tabIndex={0} role="application" aria-label={ct('minimapHint')} onKeyDown={keys}
        onPointerDown={(e) => { e.stopPropagation(); held.current = true; e.currentTarget.setPointerCapture?.(e.pointerId); go(e) }}
        onPointerMove={(e) => { if (held.current) { e.stopPropagation(); go(e) } }} onPointerUp={letGo} onPointerCancel={letGo}>
        {nodes.map((node, i) => <rect key={node.id} rx={1.5} {...place(boxes[i + 1], 3)} data-group={node.kind === 'frame' || undefined} data-selected={selectedIds.has(node.id) || undefined} />)}
        <rect data-view="" rx={2} {...place(view, 8)} />
      </svg>
    </div>
  )
}
