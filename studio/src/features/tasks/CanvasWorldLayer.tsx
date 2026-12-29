import { useMemo, type CSSProperties } from 'react'
import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO } from '../../api/types.gen'
import type { CanvasNodeActs } from './canvasActs'
import { frameOwnership } from './canvasArrange'
import { CanvasEdgesLayer, type DraftConnectionState } from './CanvasEdgesLayer'
import type { CanvasEdgeRouting, CanvasRect, CanvasViewport } from './canvasHelpers'
import { groundOf } from './canvasLook'
import { CanvasNodeCard } from './CanvasNodeCard'
import { CanvasSmartGuides } from './CanvasSmartGuides'
import type { GuideLine } from './smartGuides'

/** Smaller than this, only the names are read. */
const FAR = 0.56

export interface CanvasWorldLayerProps {
  nodes: readonly CanvasNodeDTO[]
  edges: readonly CanvasEdgeDTO[]
  nodesById: ReadonlyMap<string, CanvasNodeDTO>
  tasksById: ReadonlyMap<string, TaskDTO>
  topicsById: ReadonlyMap<string, TopicDTO>
  assetsById: ReadonlyMap<string, AssetDTO>
  digestsById: ReadonlyMap<string, ResearchDigestDTO>
  assetTitleMap: Record<string, string>
  viewport: CanvasViewport
  selectedIds: ReadonlySet<string>
  selectedEdgeId: string | null
  edgeRouting?: CanvasEdgeRouting
  searchHighlightId: string | null
  animateLayout: boolean
  writingId: string | null
  /** A card that looks for the other end of its line. */
  linkFrom: string | null
  draftConnect: DraftConnectionState | null
  guides: readonly GuideLine[]
  marquee: CanvasRect | null
  readOnly: boolean
  runningTaskId: string | null
  acts: CanvasNodeActs
}

/** The board itself, moved and scaled as one: groups, over them the lines, over those the cards. */
export function CanvasWorldLayer({
  nodes, edges, nodesById, tasksById, topicsById, assetsById, digestsById, assetTitleMap, viewport, selectedIds, selectedEdgeId, edgeRouting = 'bezier', searchHighlightId, animateLayout, writingId, linkFrom, draftConnect, guides, marquee,
  readOnly, runningTaskId, acts,
}: CanvasWorldLayerProps) {
  const groups = useMemo(() => frameOwnership(nodes), [nodes])
  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const group of groups.values()) map.set(group.id, (map.get(group.id) ?? 0) + 1)
    return map
  }, [groups])
  const source = draftConnect?.sourceId ?? linkFrom
  return (
    <div className="weft-world" data-testid="spatial-canvas-world" data-far={viewport.zoom < FAR || undefined} style={{ transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`, '--zoom': viewport.zoom } as CSSProperties}>
      {nodes.map((node) => {
        const ref = node.ref_id ?? ''
        const inside = Array.isArray(node.meta?.inside) && node.collapsed ? node.meta.inside.length : 0
        return (
          <CanvasNodeCard key={node.id} node={node} ground={groundOf(groups.get(node.id))} selected={selectedIds.has(node.id)} searchMatched={searchHighlightId === node.id} animatePosition={animateLayout} writing={writingId === node.id}
            takesLine={Boolean(source && source !== node.id)} readOnly={readOnly} runningTaskId={runningTaskId} count={inside || counts.get(node.id) || 0} assetTitleMap={assetTitleMap} acts={acts}
            linkedTask={node.kind === 'task' ? tasksById.get(ref) : undefined} linkedAsset={node.kind === 'asset' ? assetsById.get(ref) : undefined}
            linkedTopic={node.kind === 'topic' ? topicsById.get(ref) : undefined} linkedDigest={node.kind === 'digest' ? digestsById.get(ref) : undefined} />
        )
      })}
      <CanvasEdgesLayer edges={edges} nodesById={nodesById} draftConnection={draftConnect} readOnly={readOnly} edgeRouting={edgeRouting} selectedEdgeId={selectedEdgeId} onSelectEdge={acts.onSelectEdge} onDeleteEdge={acts.onDeleteEdge} />
      <CanvasSmartGuides guides={guides} />
      {marquee && marquee.w > 4 && marquee.h > 4 && <div className="weft-marquee" data-testid="canvas-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
    </div>
  )
}
