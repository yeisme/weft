import { memo, useMemo } from 'react'
import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import { useCanvasCopyT } from './canvasCopy'
import { computeBezierBetweenNodes, computeOrthogonalBetweenNodes, effectiveNodeHeight, type CanvasEdgeRouting } from './canvasHelpers'
import { meet, placeCross, placeWords } from './canvasLines'
import { groundOf } from './canvasLook'

export interface DraftConnectionState {
  sourceId: string
  startX: number
  startY: number
  currentX: number
  currentY: number
}

export interface CanvasEdgesLayerProps {
  edges: readonly CanvasEdgeDTO[]
  nodesById: ReadonlyMap<string, CanvasNodeDTO>
  draftConnection: DraftConnectionState | null
  readOnly: boolean
  edgeRouting?: CanvasEdgeRouting
  selectedEdgeId?: string | null
  onSelectEdge?: (edge: CanvasEdgeDTO | null) => void
  onDeleteEdge: (edge: CanvasEdgeDTO) => void
}

const Tip = ({ id }: { id: string }) => (
  <marker id={id} viewBox="0 0 10 10" refX="8.4" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 2 1.6 L 8.4 5 L 2 8.4" /></marker>
)

function draftPath({ startX, startY, currentX, currentY }: DraftConnectionState): string {
  const dx = currentX - startX
  const bend = Math.max(40, Math.min(160, Math.abs(dx) * 0.45)) * (dx >= 0 ? 1 : -1)
  return `M ${startX} ${startY} C ${startX + bend} ${startY}, ${currentX - bend} ${currentY}, ${currentX} ${currentY}`
}

/**
 * The lines between the cards, with what is said about them. A click chooses a line and takes nothing away:
 * that takes the cross which then lies on it, or the Delete key.
 */
export const CanvasEdgesLayer = memo(function CanvasEdgesLayer({ edges, nodesById, draftConnection, readOnly, edgeRouting = 'bezier', selectedEdgeId = null, onSelectEdge, onDeleteEdge }: CanvasEdgesLayerProps) {
  const ct = useCanvasCopyT()
  const { cards, groups } = useMemo(() => {
    const boxes = [...nodesById.values()].map((node) => ({ node, x: node.x, y: node.y, w: node.w, h: effectiveNodeHeight(node) }))
    return { cards: boxes.filter(({ node }) => node.kind !== 'frame'), groups: boxes.filter(({ node }) => node.kind === 'frame') }
  }, [nodesById])
  const lines = useMemo(() => edges.flatMap((edge) => {
    const source = nodesById.get(edge.source_node_id)
    const target = nodesById.get(edge.target_node_id)
    if (!source || !target || source.id === target.id) return []
    return [{ edge, curve: edgeRouting === 'orthogonal' ? computeOrthogonalBetweenNodes(source, target) : computeBezierBetweenNodes(source, target) }]
  }), [edgeRouting, edges, nodesById])
  const places = useMemo(() => placeWords(lines.flatMap(({ edge, curve }) => (edge.label ? [{ id: edge.id, curve, words: edge.label }] : [])), cards), [cards, lines])
  return (
    <svg className="weft-cords" data-testid="canvas-edges-layer" width="1" height="1">
      <defs><Tip id="weft-canvas-arrow" /><Tip id="weft-canvas-arrow-active" /></defs>
      {lines.map(({ edge, curve }) => {
        const { path } = curve
        const chosen = selectedEdgeId === edge.id
        const words = chosen ? undefined : places.get(edge.id)
        const under = words && groups.find((group) => meet(words.box, group))?.node
        const cross = chosen && !readOnly ? placeCross(curve, cards) : null
        const drop = () => { if (!readOnly) onDeleteEdge(edge) }
        return (
          <g key={edge.id} className="weft-cord" data-selected={chosen ? 'true' : undefined} data-dashed={edge.style === 'dashed' || edgeRouting === 'dashed' || undefined} data-edge-routing={edgeRouting} style={edge.color ? { color: edge.color } : undefined}>
            {/* As wide as a finger, and not to be seen. */}
            <path className="weft-cord-reach" d={path} data-testid={`canvas-edge-${edge.id}`} data-selected={chosen ? 'true' : undefined} data-still={readOnly || undefined} onClick={(e) => { e.stopPropagation(); if (!readOnly) onSelectEdge?.(chosen ? null : edge) }}>
              <title>{edge.label || ct('selectEdgeAria', { label: '' }).trim()}</title>
            </path>
            <path className="weft-cord-line" d={path} data-testid={chosen ? `canvas-edge-selected-${edge.id}` : undefined} markerEnd={`url(#weft-canvas-arrow${chosen ? '-active' : ''})`} />
            {words && <text x={words.x} y={words.y} textAnchor={words.anchor} style={{ stroke: groundOf(under ?? undefined) }}>{words.words}</text>}
            {cross && (
              <g className="weft-cord-cut" role="button" tabIndex={0} aria-label={ct('edgeDeleteAria', { label: edge.label ?? '' })} data-testid={`canvas-edge-delete-${edge.id}`} transform={`translate(${cross.x} ${cross.y})`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); drop() }}
                onKeyDown={(e) => { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); e.stopPropagation(); drop() }}>
                <g><circle r="11" /><path d="M -4 -4 L 4 4 M 4 -4 L -4 4" /></g>
              </g>
            )}
          </g>
        )
      })}
      {draftConnection && <g className="weft-cord" data-selected="true" data-dashed="true"><path className="weft-cord-line" d={draftPath(draftConnection)} markerEnd="url(#weft-canvas-arrow-active)" /></g>}
    </svg>
  )
})
