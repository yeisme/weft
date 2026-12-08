import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { computeBezierBetweenNodes } from './canvasHelpers'

export interface DraftConnectionState {
  sourceId: string
  startX: number
  startY: number
  currentX: number
  currentY: number
}

export interface CanvasEdgesLayerProps {
  edges: readonly CanvasEdgeDTO[]
  nodesById: Map<string, CanvasNodeDTO>
  draftConnection: DraftConnectionState | null
  readOnly: boolean
  onDeleteEdge: (edge: CanvasEdgeDTO) => void
}

export function CanvasEdgesLayer({
  edges,
  nodesById,
  draftConnection,
  readOnly,
  onDeleteEdge,
}: CanvasEdgesLayerProps) {
  const { st } = useM13SpatialT()

  return (
    <svg
      data-testid="canvas-edges-layer"
      className="pointer-events-none absolute left-0 top-0 overflow-visible"
      width="1"
      height="1"
    >
      <defs>
        <marker
          id="weft-canvas-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--ink-3)" />
        </marker>
        <marker
          id="weft-canvas-arrow-active"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="var(--signal)" />
        </marker>
      </defs>

      {edges.map((edge) => {
        const source = nodesById.get(edge.source_node_id)
        const target = nodesById.get(edge.target_node_id)
        if (!source || !target) return null
        const { path, midX, midY } = computeBezierBetweenNodes(source, target)
        const strokeColor = edge.color || 'var(--line-strong)'

        return (
          <g key={edge.id} className="group/edge pointer-events-auto">
            {/* Wide invisible hit target for easy click-to-delete */}
            <path
              d={path}
              fill="none"
              stroke="transparent"
              strokeWidth={14}
              data-testid={`canvas-edge-${edge.id}`}
              className={readOnly ? 'cursor-default' : 'cursor-pointer'}
              onClick={(e) => {
                e.stopPropagation()
                if (!readOnly) onDeleteEdge(edge)
              }}
            >
              <title>{readOnly ? edge.label || '' : st('canvas.deleteEdge')}</title>
            </path>
            <path
              d={path}
              fill="none"
              stroke={strokeColor}
              strokeWidth={1.75}
              strokeDasharray={edge.style === 'dashed' ? '5 4' : undefined}
              markerEnd="url(#weft-canvas-arrow)"
              className="pointer-events-none transition-colors group-hover/edge:stroke-[var(--danger)]"
            />
            {edge.label && (
              <g transform={`translate(${midX}, ${midY})`} className="pointer-events-none">
                <rect
                  x={-Math.max(28, edge.label.length * 4.5 + 10)}
                  y={-10}
                  width={Math.max(56, edge.label.length * 9 + 20)}
                  height={20}
                  rx={10}
                  fill="var(--bg-surface)"
                  stroke="var(--line-strong)"
                  strokeWidth={1}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="var(--ink-2)"
                  fontSize="10"
                  fontWeight="500"
                >
                  {edge.label}
                </text>
              </g>
            )}
          </g>
        )
      })}

      {draftConnection && (() => {
        const { startX, startY, currentX, currentY } = draftConnection
        const dx = currentX - startX
        const curve = Math.max(40, Math.min(160, Math.abs(dx) * 0.45))
        const dir = dx >= 0 ? 1 : -1
        const d = `M ${startX} ${startY} C ${startX + dir * curve} ${startY}, ${currentX - dir * curve} ${currentY}, ${currentX} ${currentY}`
        return (
          <path
            d={d}
            fill="none"
            stroke="var(--signal)"
            strokeWidth={2}
            strokeDasharray="6 4"
            markerEnd="url(#weft-canvas-arrow-active)"
            className="pointer-events-none"
          />
        )
      })()}
    </svg>
  )
}
