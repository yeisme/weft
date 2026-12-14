import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { useCanvasCopyT } from './canvasCopy'
import {
  computeBezierBetweenNodes,
  computeOrthogonalBetweenNodes,
  type CanvasEdgeRouting,
} from './canvasHelpers'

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
  layer?: 'all' | 'lines' | 'labels'
  edgeRouting?: CanvasEdgeRouting
  selectedEdgeId?: string | null
  onSelectEdge?: (edge: CanvasEdgeDTO | null) => void
  onDeleteEdge: (edge: CanvasEdgeDTO) => void
}

function estimateLabelWidth(label: string): number {
  let px = 0
  for (const ch of label) {
    px += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 10.5 : 6.2
  }
  return Math.max(54, Math.ceil(px) + 18)
}

export function CanvasEdgesLayer({
  edges,
  nodesById,
  draftConnection,
  readOnly,
  layer = 'all',
  edgeRouting = 'bezier',
  selectedEdgeId = null,
  onSelectEdge,
  onDeleteEdge,
}: CanvasEdgesLayerProps) {
  const { st } = useM13SpatialT()
  const ct = useCanvasCopyT()
  const showLines = layer === 'all' || layer === 'lines'
  const showLabels = layer === 'all' || layer === 'labels'

  return (
    <svg
      data-testid={layer === 'labels' ? 'canvas-edge-labels-layer' : 'canvas-edges-layer'}
      className={`pointer-events-none absolute left-0 top-0 overflow-visible ${
        layer === 'labels' ? 'z-30' : ''
      }`}
      width="1"
      height="1"
    >
      {showLines && (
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
      )}

      {edges.map((edge) => {
        const source = nodesById.get(edge.source_node_id)
        const target = nodesById.get(edge.target_node_id)
        if (!source || !target) return null
        const { path, midX, midY } =
          edgeRouting === 'orthogonal'
            ? computeOrthogonalBetweenNodes(source, target)
            : computeBezierBetweenNodes(source, target)
        const isDashed = edge.style === 'dashed' || edgeRouting === 'dashed'
        const strokeColor = edge.color || 'var(--line-strong)'
        const pillW = edge.label ? estimateLabelWidth(edge.label) : 0
        const isSelected = selectedEdgeId === edge.id
        const edgeName = edge.label || st('canvas.kindNote')

        return (
          <g
            key={edge.id}
            className="group/edge pointer-events-auto"
            data-selected={isSelected ? 'true' : undefined}
            data-edge-routing={edgeRouting}
          >
            {showLines && (
              <>
                {/* Wide invisible hit target: a click SELECTS the connector (#4) and never deletes
                    it; removal needs the explicit ✕ affordance below or the Delete key. */}
                <path
                  d={path}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  data-testid={`canvas-edge-${edge.id}`}
                  data-selected={isSelected ? 'true' : undefined}
                  className={readOnly ? 'cursor-default' : 'cursor-pointer'}
                  onClick={(e) => {
                    e.stopPropagation()
                    if (readOnly) return
                    onSelectEdge?.(isSelected ? null : edge)
                  }}
                >
                  <title>{ct('selectEdgeAria', { label: edge.label || '' })}</title>
                </path>
                <path
                  d={path}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={1.75}
                  strokeDasharray={isDashed ? '5 4' : undefined}
                  markerEnd="url(#weft-canvas-arrow)"
                  className="pointer-events-none"
                />
                {isSelected && (
                  <>
                    <path
                      d={path}
                      data-testid={`canvas-edge-selected-${edge.id}`}
                      fill="none"
                      stroke="var(--signal)"
                      strokeWidth={3}
                      strokeOpacity={0.55}
                      markerEnd="url(#weft-canvas-arrow-active)"
                      className="pointer-events-none"
                    />
                    <g
                      data-testid={`canvas-edge-delete-${edge.id}`}
                      role="button"
                      tabIndex={0}
                      aria-label={ct('edgeDeleteAria', { label: edgeName })}
                      className="pointer-events-auto cursor-pointer rounded-full"
                      onClick={(e) => {
                        e.stopPropagation()
                        if (!readOnly) onDeleteEdge(edge)
                      }}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter' && e.key !== ' ') return
                        e.preventDefault()
                        e.stopPropagation()
                        if (!readOnly) onDeleteEdge(edge)
                      }}
                    >
                      <circle cx={midX} cy={midY} r={10} fill="var(--bg-surface)" stroke="var(--signal)" strokeWidth={1.25} />
                      <path
                        d={`M ${midX - 4} ${midY - 4} L ${midX + 4} ${midY + 4} M ${midX + 4} ${midY - 4} L ${midX - 4} ${midY + 4}`}
                        stroke="var(--signal)"
                        strokeWidth={1.5}
                        strokeLinecap="round"
                      />
                    </g>
                  </>
                )}
              </>
            )}
            {showLabels && edge.label && (
              <g transform={`translate(${midX}, ${midY})`} className="pointer-events-none">
                <rect
                  x={-pillW / 2}
                  y={-10}
                  width={pillW}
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

      {showLines && draftConnection && (() => {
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
