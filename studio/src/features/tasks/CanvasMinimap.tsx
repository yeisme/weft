import { useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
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

const MAP_W = 152
const MAP_H = 98
const PAD = 9

export function CanvasMinimap({
  nodes,
  selectedIds,
  viewport,
  stageWidth,
  stageHeight,
  onPanToWorld,
}: CanvasMinimapProps) {
  const { st } = useM13SpatialT()
  const ct = useCanvasCopyT()
  const svgRef = useRef<SVGSVGElement>(null)
  const draggingRef = useRef(false)

  const safeW = Math.max(320, stageWidth || 960)
  const safeH = Math.max(240, stageHeight || 600)
  const viewWorldX = -viewport.x / viewport.zoom
  const viewWorldY = -viewport.y / viewport.zoom
  const viewWorldW = safeW / viewport.zoom
  const viewWorldH = safeH / viewport.zoom

  let minX = viewWorldX
  let minY = viewWorldY
  let maxX = viewWorldX + viewWorldW
  let maxY = viewWorldY + viewWorldH

  for (const n of nodes) {
    minX = Math.min(minX, n.x)
    minY = Math.min(minY, n.y)
    maxX = Math.max(maxX, n.x + (n.w || 260))
    maxY = Math.max(maxY, n.y + effectiveNodeHeight(n))
  }

  const spanX = Math.max(600, maxX - minX + 160)
  const spanY = Math.max(400, maxY - minY + 160)
  const originX = minX - 80
  const originY = minY - 80

  const scale = Math.min((MAP_W - PAD * 2) / spanX, (MAP_H - PAD * 2) / spanY)
  const offsetX = PAD + ((MAP_W - PAD * 2) - spanX * scale) / 2
  const offsetY = PAD + ((MAP_H - PAD * 2) - spanY * scale) / 2

  const toMapX = (wx: number) => offsetX + (wx - originX) * scale
  const toMapY = (wy: number) => offsetY + (wy - originY) * scale

  const handleMapPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect()
    if (!rect) return
    const mx = e.clientX - rect.left
    const my = e.clientY - rect.top
    const wx = originX + (mx - offsetX) / scale
    const wy = originY + (my - offsetY) / scale
    onPanToWorld(wx, wy)
  }

  /** Keyboard parity (#9): arrows pan the board a quarter viewport at a time. */
  const handleMapKeyDown = (e: ReactKeyboardEvent<SVGSVGElement>) => {
    const stepX = viewWorldW / 4
    const stepY = viewWorldH / 4
    const centerX = viewWorldX + viewWorldW / 2
    const centerY = viewWorldY + viewWorldH / 2
    const deltas: Record<string, [number, number]> = {
      ArrowLeft: [-stepX, 0],
      ArrowRight: [stepX, 0],
      ArrowUp: [0, -stepY],
      ArrowDown: [0, stepY],
    }
    const delta = deltas[e.key]
    if (!delta) return
    e.preventDefault()
    e.stopPropagation()
    onPanToWorld(centerX + delta[0], centerY + delta[1])
  }

  return (
    <div
      data-testid="canvas-minimap"
      role="group"
      aria-label={st('canvas.minimapAria')}
      onDoubleClick={(e) => e.stopPropagation()}
      className="relative overflow-hidden rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-1 shadow-2xs"
    >
      <svg
        ref={svgRef}
        width={MAP_W}
        height={MAP_H}
        tabIndex={0}
        role="application"
        aria-label={ct('minimapHint')}
        onKeyDown={handleMapKeyDown}
        onPointerDown={(e) => {
          e.stopPropagation()
          draggingRef.current = true
          e.currentTarget.setPointerCapture?.(e.pointerId)
          handleMapPointer(e)
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return
          e.stopPropagation()
          handleMapPointer(e)
        }}
        onPointerUp={(e) => {
          draggingRef.current = false
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId)
          }
        }}
        onPointerCancel={(e) => {
          draggingRef.current = false
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId)
          }
        }}
        className="block rounded-[9px] bg-[var(--bg-canvas)] cursor-crosshair"
      >
        {nodes.map((node) => {
          const isFrame = node.kind === 'frame'
          const isSelected = selectedIds.has(node.id)
          return (
            <rect
              key={node.id}
              x={toMapX(node.x)}
              y={toMapY(node.y)}
              width={Math.max(4, (node.w || 260) * scale)}
              height={Math.max(3, effectiveNodeHeight(node) * scale)}
              rx={isFrame ? 2 : 1.5}
              fill={
                isSelected
                  ? 'var(--signal)'
                  : isFrame
                    ? 'var(--bg-well)'
                    : 'var(--ink-3)'
              }
              fillOpacity={isFrame ? 0.5 : isSelected ? 0.85 : 0.45}
              stroke={isFrame ? 'var(--line-strong)' : 'none'}
              strokeWidth={0.75}
            />
          )
        })}

        <rect
          x={toMapX(viewWorldX)}
          y={toMapY(viewWorldY)}
          width={Math.max(10, viewWorldW * scale)}
          height={Math.max(8, viewWorldH * scale)}
          rx={2.5}
          fill="var(--signal)"
          fillOpacity={0.12}
          stroke="var(--signal)"
          strokeWidth={1.25}
        />
      </svg>
    </div>
  )
}
