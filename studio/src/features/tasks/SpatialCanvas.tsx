import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { Loader2 } from 'lucide-react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO } from '../../api/types.gen'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { buildCanvasContextItems } from './canvasContextItems'
import { CanvasEdgesLayer } from './CanvasEdgesLayer'
import { clampCanvasZoom, screenToWorld, snapCoord } from './canvasHelpers'
import { CanvasMinimap } from './CanvasMinimap'
import { CanvasMountAssetModal } from './CanvasMountAssetModal'
import { CanvasNodeCard } from './CanvasNodeCard'
import { CanvasSearchOverlay } from './CanvasSearchOverlay'
import { CanvasToolbar } from './CanvasToolbar'
import { useSpatialCanvasController } from './useSpatialCanvasController'
import { useSpatialCanvasExtras } from './useSpatialCanvasExtras'
import { useSpatialCanvasInteractions } from './useSpatialCanvasInteractions'

export interface SpatialCanvasProps {
  boardId?: string
  boardTitle?: string
  focusNodeId?: string | null
  hydratedAttemptedSet?: Set<string>
  tasks: readonly TaskDTO[]
  topics: readonly TopicDTO[]
  assets: readonly AssetDTO[]
  digests: readonly ResearchDigestDTO[]
  readOnly: boolean
  runningTaskId: string | null
  onToggleTaskDone: (task: TaskDTO) => void
  onRunAgent: (task: TaskDTO) => void
  onOpenTask: (task: TaskDTO) => void
  onOpenAsset: (assetId: string) => void
  onOpenTopic: (topicId: string) => void
  onExportedProject: (projectId: string) => void
  onBoardNodeCountChange?: (count: number) => void
  onHydratingChange?: (hydrating: boolean) => void
}

export function SpatialCanvas({
  boardId = 'default',
  boardTitle,
  focusNodeId = null,
  hydratedAttemptedSet,
  tasks,
  topics,
  assets,
  digests,
  readOnly,
  runningTaskId,
  onToggleTaskDone,
  onRunAgent,
  onOpenTask,
  onOpenAsset,
  onOpenTopic,
  onExportedProject,
  onBoardNodeCountChange,
  onHydratingChange,
}: SpatialCanvasProps) {
  const { st } = useM13SpatialT()
  const stageRef = useRef<HTMLDivElement>(null)
  const [snapToGrid, setSnapToGrid] = useState(true)
  const [mountModalAt, setMountModalAt] = useState<{ x: number; y: number } | null>(null)
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const ctxMenu = useContextMenu<{ worldX: number; worldY: number; node?: CanvasNodeDTO }>()

  const ctrl = useSpatialCanvasController(boardId, readOnly, {
    topicName: boardTitle,
    hydratedAttemptedSet,
  })

  useEffect(() => {
    onBoardNodeCountChange?.(ctrl.nodes.length)
  }, [ctrl.nodes.length, onBoardNodeCountChange])

  useEffect(() => {
    onHydratingChange?.(ctrl.isHydrating)
  }, [ctrl.isHydrating, onHydratingChange])

  const tasksById = useMemo(() => new Map(tasks.map((item) => [item.id, item])), [tasks])
  const topicsById = useMemo(() => new Map(topics.map((item) => [item.id, item])), [topics])
  const assetsById = useMemo(() => new Map(assets.map((item) => [item.id, item])), [assets])
  const digestsById = useMemo(() => new Map(digests.map((item) => [item.id, item])), [digests])
  const nodesById = useMemo(() => new Map(ctrl.nodes.map((n) => [n.id, n])), [ctrl.nodes])

  const inter = useSpatialCanvasInteractions({
    stageRef,
    nodes: ctrl.nodes,
    nodesById,
    focusNodeId,
    readOnly,
    snapToGrid,
    applyLocalNodes: ctrl.applyLocalNodes,
    commitGeometryMove: ctrl.commitGeometryMove,
    addEdge: ctrl.addEdge,
  })

  const createNoteAt = useCallback(
    async (x: number, y: number, focusAfter = false) => {
      const created = await ctrl.addNode({
        kind: 'note',
        title: st('canvas.defaultNoteTitle'),
        body_md: '',
        x,
        y,
        w: 248,
        h: 168,
        color: 'amber',
      })
      if (created && focusAfter) {
        inter.setSelectedIds(new Set([created.id]))
        setEditingNoteId(created.id)
      }
      return created
    },
    [ctrl, inter, st],
  )

  const createFrameAt = useCallback(
    (x: number, y: number) =>
      void ctrl.addNode({
        kind: 'frame',
        title: st('canvas.defaultFrameTitle'),
        x,
        y,
        w: 440,
        h: 300,
        z_index: 1,
      }),
    [ctrl, st],
  )

  const extras = useSpatialCanvasExtras({
    boardId,
    stageRef,
    nodes: ctrl.nodes,
    viewport: inter.viewport,
    snapToGrid,
    readOnly,
    tasksById,
    topicsById,
    assetsById,
    digestsById,
    st,
    getCenterWorld: inter.getCenterWorld,
    fitNodes: inter.fitNodes,
    panToNode: inter.panToNode,
    runAutoLayout: ctrl.runAutoLayout,
    createNoteAt,
    onOpenTask,
    onOpenAsset,
    onOpenTopic,
  })

  const handleStageContextMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect()
    const world = rect
      ? screenToWorld(e.clientX, e.clientY, rect, inter.viewport)
      : inter.getCenterWorld()
    ctxMenu.openMenu(e, {
      worldX: snapCoord(world.x, snapToGrid),
      worldY: snapCoord(world.y, snapToGrid),
    })
  }

  const contextItems = useMemo(() => {
    const ctx = ctxMenu.menu.data
    if (!ctx) return []
    const linkedTask =
      ctx.node?.kind === 'task' && ctx.node.ref_id ? tasksById.get(ctx.node.ref_id) : undefined
    return buildCanvasContextItems({
      worldX: ctx.worldX,
      worldY: ctx.worldY,
      node: ctx.node,
      linkedTask,
      readOnly,
      st,
      onRunAgent,
      onOpenDetail: extras.openNodeDetail,
      onDuplicate: (n) => void ctrl.duplicateNode(n),
      onToggleCollapse: (n) => void ctrl.patchNode(n, { collapsed: !n.collapsed }),
      onCycleColor: (n) => ctrl.cycleNodeColor(n),
      onDeleteNode: (n) => void ctrl.removeNode(n),
      onNewTask: (x, y) => void ctrl.addTaskNodeAt(x, y),
      onNewNote: (x, y) => void createNoteAt(x, y, true),
      onNewFrame: createFrameAt,
      onOpenMountAsset: (x, y) => setMountModalAt({ x, y }),
      onFitView: inter.fitView,
    })
  }, [createFrameAt, createNoteAt, ctrl, ctxMenu.menu.data, extras.openNodeDetail, inter.fitView, onRunAgent, readOnly, st, tasksById])

  const dotStep = Math.max(12, Math.round(24 * inter.viewport.zoom))

  return (
    <div
      ref={stageRef}
      data-testid="spatial-canvas"
      data-board-id={boardId}
      onPointerDown={inter.handleStagePointerDown}
      onPointerMove={inter.handleStagePointerMove}
      onPointerUp={inter.handleStagePointerUp}
      onDoubleClick={extras.handleStageDoubleClick}
      onContextMenu={handleStageContextMenu}
      style={{
        backgroundImage: 'radial-gradient(circle, var(--line-strong) 1px, transparent 1px)',
        backgroundSize: `${dotStep}px ${dotStep}px`,
        backgroundPosition: `${inter.viewport.x}px ${inter.viewport.y}px`,
      }}
      className={`relative h-full min-h-[480px] w-full flex-1 overflow-hidden bg-[var(--bg-canvas)] ${
        inter.spacePressed ? 'cursor-grab' : 'cursor-default'
      }`}
    >
      <div
        data-testid="spatial-canvas-world"
        style={{
          transform: `translate(${inter.viewport.x}px, ${inter.viewport.y}px) scale(${inter.viewport.zoom})`,
          transformOrigin: '0 0',
        }}
        className="absolute left-0 top-0"
      >
        <CanvasEdgesLayer
          edges={ctrl.edges}
          nodesById={nodesById}
          draftConnection={inter.draftConnect}
          readOnly={readOnly}
          layer="lines"
          onDeleteEdge={(edge) => void ctrl.removeEdge(edge)}
        />

        {ctrl.nodes.map((node) => (
          <CanvasNodeCard
            key={node.id}
            node={node}
            selected={inter.selectedIds.has(node.id)}
            searchMatched={extras.searchHighlightId === node.id}
            animatePosition={extras.animateLayout}
            autoFocusNote={editingNoteId === node.id}
            onNoteAutoFocused={() => setEditingNoteId(null)}
            isConnectTarget={Boolean(inter.draftConnect && inter.draftConnect.sourceId !== node.id)}
            readOnly={readOnly}
            runningTaskId={runningTaskId}
            linkedTask={node.kind === 'task' && node.ref_id ? tasksById.get(node.ref_id) : undefined}
            linkedAsset={node.kind === 'asset' && node.ref_id ? assetsById.get(node.ref_id) : undefined}
            linkedTopic={node.kind === 'topic' && node.ref_id ? topicsById.get(node.ref_id) : undefined}
            linkedDigest={node.kind === 'digest' && node.ref_id ? digestsById.get(node.ref_id) : undefined}
            onPointerDownNode={inter.handleNodePointerDown}
            onStartResize={inter.handleStartResize}
            onStartConnect={inter.handleStartConnect}
            onFinishConnect={inter.handleFinishConnect}
            onContextMenuNode={(e, targetNode) => {
              inter.setSelectedIds(new Set([targetNode.id]))
              ctxMenu.openMenu(e, { worldX: targetNode.x, worldY: targetNode.y, node: targetNode })
            }}
            onToggleCollapse={(n) => void ctrl.patchNode(n, { collapsed: !n.collapsed })}
            onInlineSaveNote={(n, title, bodyMd) =>
              void ctrl.patchNode(n, { title, body_md: bodyMd })
            }
            onToggleTaskDone={onToggleTaskDone}
            onRunAgent={onRunAgent}
            onOpenNodeDetail={extras.openNodeDetail}
          />
        ))}

        <CanvasEdgesLayer
          edges={ctrl.edges}
          nodesById={nodesById}
          draftConnection={null}
          readOnly={readOnly}
          layer="labels"
          onDeleteEdge={(edge) => void ctrl.removeEdge(edge)}
        />

        {inter.marquee && inter.marquee.w > 4 && inter.marquee.h > 4 && (
          <div
            style={{
              left: inter.marquee.x,
              top: inter.marquee.y,
              width: inter.marquee.w,
              height: inter.marquee.h,
            }}
            className="pointer-events-none absolute z-50 rounded-[8px] border border-[var(--signal)] bg-[var(--signal-bg)]/50"
          />
        )}
      </div>

      {ctrl.isHydrating && (
        <div
          data-testid="canvas-hydrating-indicator"
          className="pointer-events-none absolute top-3.5 left-1/2 z-[76] flex -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink)] shadow-[var(--shadow-float)]"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--signal)]" />
          <span>{st('canvas.boardHydrating')}</span>
        </div>
      )}

      {!ctrl.isLoading && !ctrl.isHydrating && ctrl.nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div className="max-w-sm rounded-[16px] border border-[var(--line)] bg-[var(--bg-surface)] p-5 text-center shadow-[var(--shadow-card)]">
            <div className="text-sm font-semibold text-[var(--ink)]">{st('canvas.emptyTitle')}</div>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-2)]">
              {st('canvas.emptyHint')}
            </p>
          </div>
        </div>
      )}

      <CanvasSearchOverlay
        open={extras.searchOpen}
        entries={extras.searchEntries}
        onFocusMatch={extras.handleFocusSearchMatch}
        onClose={extras.closeSearch}
      />

      <CanvasMinimap
        nodes={ctrl.nodes}
        selectedIds={inter.selectedIds}
        viewport={inter.viewport}
        stageWidth={inter.stageSize.w}
        stageHeight={inter.stageSize.h}
        onPanToWorld={(wx, wy) =>
          inter.setViewport((prev) => ({
            ...prev,
            x: Math.round(inter.stageSize.w / 2 - wx * prev.zoom),
            y: Math.round(inter.stageSize.h / 2 - wy * prev.zoom),
          }))
        }
      />

      <CanvasToolbar
        boardId={boardId}
        boardTitle={boardTitle}
        nodeCount={ctrl.nodes.length}
        zoom={inter.viewport.zoom}
        snapToGrid={snapToGrid}
        searchOpen={extras.searchOpen}
        isAutoLayouting={ctrl.isAutoLayouting}
        canUndo={ctrl.canUndo}
        canRedo={ctrl.canRedo}
        readOnly={readOnly}
        compact={inter.stageSize.w < 940}
        selectedCount={inter.selectedIds.size}
        onAddTask={() => {
          const c = inter.getCenterWorld()
          void ctrl.addTaskNodeAt(c.x, c.y)
        }}
        onAddNote={() => {
          const c = inter.getCenterWorld()
          void createNoteAt(c.x, c.y, true)
        }}
        onAddFrame={() => {
          const c = inter.getCenterWorld()
          createFrameAt(c.x - 90, c.y - 60)
        }}
        onOpenMountAsset={() => setMountModalAt(inter.getCenterWorld())}
        onZoomIn={() =>
          inter.setViewport((p) => ({ ...p, zoom: clampCanvasZoom(p.zoom + 0.15) }))
        }
        onZoomOut={() =>
          inter.setViewport((p) => ({ ...p, zoom: clampCanvasZoom(p.zoom - 0.15) }))
        }
        onFitView={inter.fitView}
        onToggleSnap={() => setSnapToGrid((v) => !v)}
        onToggleSearch={() => extras.setSearchOpen((v) => !v)}
        onAutoLayout={extras.handleAutoLayout}
        onExportedProject={onExportedProject}
        onUndo={() => void ctrl.runLocalUndo()}
        onRedo={() => void ctrl.runLocalRedo()}
      />

      <ContextMenu
        open={ctxMenu.menu.open}
        x={ctxMenu.menu.x}
        y={ctxMenu.menu.y}
        items={contextItems}
        onClose={ctxMenu.closeMenu}
        ariaLabel={st('ctx.menuAria')}
        testId="canvas-context-menu"
      />

      <CanvasMountAssetModal
        open={Boolean(mountModalAt)}
        assets={assets}
        onSelect={(asset) => {
          if (mountModalAt) void ctrl.mountAssetNodeAt(asset, mountModalAt.x, mountModalAt.y)
        }}
        onClose={() => setMountModalAt(null)}
      />
    </div>
  )
}
