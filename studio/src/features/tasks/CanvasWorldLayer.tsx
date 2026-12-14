import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { AssetDTO } from '../../api/types.gen'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { DraftConnectionState } from './CanvasEdgesLayer'
import { CanvasEdgesLayer } from './CanvasEdgesLayer'
import { CanvasNodeCard } from './CanvasNodeCard'
import { CanvasSmartGuides } from './CanvasSmartGuides'
import { frameContains, type CanvasEdgeRouting, type CanvasRect } from './canvasHelpers'
import type { GuideLine } from './smartGuides'
import type { CanvasNodeCardProps } from './CanvasNodeCard'

export interface CanvasWorldLayerProps {
  nodes: readonly CanvasNodeDTO[]
  edges: readonly CanvasEdgeDTO[]
  nodesById: Map<string, CanvasNodeDTO>
  tasksById: Map<string, TaskDTO>
  topicsById: Map<string, TopicDTO>
  assetsById: Map<string, AssetDTO>
  digestsById: Map<string, ResearchDigestDTO>
  viewport: { x: number; y: number; zoom: number }
  selectedIds: ReadonlySet<string>
  selectedEdgeId: string | null
  edgeRouting?: CanvasEdgeRouting
  searchHighlightId: string | null
  animateLayout: boolean
  editingNoteId: string | null
  draftConnect: DraftConnectionState | null
  guides: readonly GuideLine[]
  marquee: CanvasRect | null
  readOnly: boolean
  runningTaskId: string | null
  nodeHandlers: Pick<
    CanvasNodeCardProps,
    | 'onPointerDownNode'
    | 'onStartResize'
    | 'onStartConnect'
    | 'onFinishConnect'
    | 'onContextMenuNode'
    | 'onToggleCollapse'
    | 'onInlineSaveNote'
    | 'onToggleTaskDone'
    | 'onRunAgent'
    | 'onSendToAgent'
    | 'onOpenNodeDetail'
    | 'onOpenAsset'
    | 'onOpenTaskId'
    | 'onOpenTopic'
    | 'assetTitleMap'
    | 'onSetVariant'
    | 'onNudge'
    | 'onFocusNode'
    | 'nudgeStep'
  >
  onSelectEdge: (edge: CanvasEdgeDTO | null) => void
  onDeleteEdge: (edge: CanvasEdgeDTO) => void
  onNoteAutoFocused: () => void
}

/** The transformed world: edges (lines) → nodes → edges (labels) → smart guides → marquee. */
export function CanvasWorldLayer({
  nodes,
  edges,
  nodesById,
  tasksById,
  topicsById,
  assetsById,
  digestsById,
  viewport,
  selectedIds,
  selectedEdgeId,
  edgeRouting = 'bezier',
  searchHighlightId,
  animateLayout,
  editingNoteId,
  draftConnect,
  guides,
  marquee,
  readOnly,
  runningTaskId,
  nodeHandlers,
  onSelectEdge,
  onDeleteEdge,
  onNoteAutoFocused,
}: CanvasWorldLayerProps) {
  const edgeLayer = (layer: 'lines' | 'labels', draft: DraftConnectionState | null) => (
    <CanvasEdgesLayer
      edges={edges}
      nodesById={nodesById}
      draftConnection={draft}
      readOnly={readOnly}
      layer={layer}
      edgeRouting={edgeRouting}
      selectedEdgeId={selectedEdgeId}
      onSelectEdge={onSelectEdge}
      onDeleteEdge={onDeleteEdge}
    />
  )

  return (
    <div
      data-testid="spatial-canvas-world"
      style={{
        transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
        transformOrigin: '0 0',
      }}
      className="absolute left-0 top-0"
    >
      {edgeLayer('lines', draftConnect)}

      {nodes.map((node) => {
        const containedCount =
          node.kind === 'frame' ? nodes.filter((n) => frameContains(node, n)).length : 0
        return (
          <CanvasNodeCard
            key={node.id}
            node={node}
            selected={selectedIds.has(node.id)}
            searchMatched={searchHighlightId === node.id}
            animatePosition={animateLayout}
            autoFocusNote={editingNoteId === node.id}
            onNoteAutoFocused={onNoteAutoFocused}
            isConnectTarget={Boolean(draftConnect && draftConnect.sourceId !== node.id)}
            readOnly={readOnly}
            runningTaskId={runningTaskId}
            linkedTask={node.kind === 'task' && node.ref_id ? tasksById.get(node.ref_id) : undefined}
            linkedAsset={node.kind === 'asset' && node.ref_id ? assetsById.get(node.ref_id) : undefined}
            linkedTopic={node.kind === 'topic' && node.ref_id ? topicsById.get(node.ref_id) : undefined}
            linkedDigest={node.kind === 'digest' && node.ref_id ? digestsById.get(node.ref_id) : undefined}
            containedCount={containedCount}
            {...nodeHandlers}
          />
        )
      })}

      {edgeLayer('labels', null)}

      <CanvasSmartGuides guides={guides} />

      {marquee && marquee.w > 4 && marquee.h > 4 && (
        <div
          data-testid="canvas-marquee"
          style={{
            left: marquee.x,
            top: marquee.y,
            width: marquee.w,
            height: marquee.h,
          }}
          className="pointer-events-none absolute z-50 rounded-[8px] border border-[var(--signal)] bg-[var(--signal-bg)]/50"
        />
      )}
    </div>
  )
}
