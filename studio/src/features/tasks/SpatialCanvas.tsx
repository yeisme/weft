import { CanvasRetryNotice } from './CanvasRetryNotice'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO } from '../../api/types.gen'
import { ContextMenu } from '../../components/ui/ContextMenu'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { clampCanvasZoom, type CanvasEdgeRouting } from './canvasHelpers'
import { canvasGridStyle } from './canvasGridStyle'
import { CanvasNodeDetail } from './TaskDetailCanvasNode'
import { CanvasChrome } from './CanvasChrome'
import { CanvasMountAssetModal } from './CanvasMountAssetModal'
import { CanvasSearchOverlay } from './CanvasSearchOverlay'
import { CanvasStageOverlay } from './CanvasStageOverlay'
import { CanvasWorldLayer } from './CanvasWorldLayer'
import { useCanvasBatchActions } from './useCanvasBatchActions'
import { useCanvasNodeCreators } from './useCanvasNodeCreators'
import { useCanvasNodeHandlers } from './useCanvasNodeHandlers'
import { useCanvasProjectExport } from './useCanvasProjectExport'
import { useCanvasStageActions } from './useCanvasStageActions'
import { useSpatialCanvasController } from './useSpatialCanvasController'
import { useSpatialCanvasExtras } from './useSpatialCanvasExtras'
import {
  useSpatialCanvasInteractions,
  type CanvasInteractionMode,
} from './useSpatialCanvasInteractions'

export interface SpatialCanvasProps {
  taskDetailOpen?: boolean
  onClearTaskDetail?: () => void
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
  taskDetailOpen,
  onClearTaskDetail,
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
  const [interactionMode, setInteractionMode] = useState<CanvasInteractionMode>('pan')
  const [edgeRouting, setEdgeRouting] = useState<CanvasEdgeRouting>('bezier')
  const [mountModalAt, setMountModalAt] = useState<{ x: number; y: number } | null>(null)

  const ctrl = useSpatialCanvasController(boardId, readOnly, {
    topicName: boardTitle,
    hydratedAttemptedSet,
  })

  useEffect(() => {
    if (!ctrl.loadFailed && !ctrl.isLoading) onBoardNodeCountChange?.(ctrl.nodes.length)
  }, [ctrl.loadFailed, ctrl.isLoading, ctrl.nodes.length, onBoardNodeCountChange])

  useEffect(() => {
    onHydratingChange?.(ctrl.isHydrating)
  }, [ctrl.isHydrating, onHydratingChange])

  const tasksById = useMemo(() => new Map(tasks.map((item) => [item.id, item])), [tasks])
  const topicsById = useMemo(() => new Map(topics.map((item) => [item.id, item])), [topics])
  const assetsById = useMemo(() => new Map(assets.map((item) => [item.id, item])), [assets])
  const digestsById = useMemo(() => new Map(digests.map((item) => [item.id, item])), [digests])
  const nodesById = useMemo(() => new Map(ctrl.nodes.map((n) => [n.id, n])), [ctrl.nodes])

  const inter = useSpatialCanvasInteractions({
    boardId,
    stageRef,
    nodes: ctrl.nodes,
    nodesById,
    focusNodeId,
    readOnly,
    snapToGrid,
    interactionMode,
    applyLocalNodes: ctrl.applyLocalNodes,
    commitGeometryMove: ctrl.commitGeometryMove,
    addEdge: ctrl.addEdge,
  })

  const singleNode = inter.selectedIds.size === 1 ? nodesById.get([...inter.selectedIds][0]) : undefined
  const openSelection = (target: EventTarget) => {
    if (!(target instanceof Element) || target.closest('button, input, textarea, a, [contenteditable]')) return
    const id = target.closest<HTMLElement>('[data-node-id]')?.dataset.nodeId
    if (!singleNode || singleNode.id !== id) return
    const task = singleNode.kind === 'task' && singleNode.ref_id && tasksById.get(singleNode.ref_id)
    if (task) onOpenTask(task)
    else if (taskDetailOpen) onClearTaskDetail?.()
  }

  const creators = useCanvasNodeCreators(ctrl.addNode, ctrl.addTaskNodeAt)

  const nextStep = useCanvasProjectExport(boardId, boardTitle, onExportedProject)

  const createNoteAt = useCallback(
    async (x: number, y: number, focusAfter = false) => {
      const created = await creators.createNoteAt(x, y)
      if (created && focusAfter) inter.setSelectedIds(new Set([created.id]))
      return created
    },
    [creators, inter],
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

  const batch = useCanvasBatchActions({
    nodes: ctrl.nodes,
    selectedIds: inter.selectedIds,
    readOnly,
    setSelectedIds: inter.setSelectedIds,
    applyLocalNodes: ctrl.applyLocalNodes,
    commitGeometryMove: ctrl.commitGeometryMove,
    patchNode: ctrl.patchNode,
    duplicateNode: ctrl.duplicateNode,
    removeNodes: ctrl.removeNodes,
  })

  const actions = useCanvasStageActions({
    stageRef,
    readOnly,
    snapToGrid,
    viewport: inter.viewport,
    nodes: ctrl.nodes,
    edges: ctrl.edges,
    selectedIds: inter.selectedIds,
    selectedEdgeId: inter.selectedEdgeId,
    setSelectedIds: inter.setSelectedIds,
    setSelectedEdgeId: inter.setSelectedEdgeId,
    removeNodes: ctrl.removeNodes,
    removeEdge: ctrl.removeEdge,
    tasksById,
    st,
    onRunAgent,
    onSendToAgent: extras.sendNodeToAgent,
    onOpenDetail: extras.openNodeDetail,
    onDuplicate: (n) => void ctrl.duplicateNode(n),
    onToggleCollapse: (n) => void ctrl.patchNode(n, { collapsed: !n.collapsed }),
    onCycleColor: (n) => ctrl.cycleNodeColor(n),
    onCycleVariant: batch.handleCycleVariant,
    onDeleteNode: (n) => void ctrl.removeNode(n),
    onNewTask: (x, y) => void ctrl.addTaskNodeAt(x, y),
    onNewNote: (x, y) => void createNoteAt(x, y, true),
    onNewFrame: creators.createFrameAt,
    onOpenMountAsset: (x, y) => setMountModalAt({ x, y }),
    onFitView: inter.fitView,
    getCenterWorld: inter.getCenterWorld,
  })

  const nodeHandlers = useCanvasNodeHandlers({
    patchNode: ctrl.patchNode,
    onPointerDownNode: inter.handleNodePointerDown,
    onStartResize: inter.handleStartResize,
    onStartConnect: inter.handleStartConnect,
    onFinishConnect: inter.handleFinishConnect,
    onContextMenuNode: actions.openNodeContextMenu,
    onToggleTaskDone,
    onRunAgent,
    onSendToAgent: extras.sendNodeToAgent,
    onOpenNodeDetail: extras.openNodeDetail,
    onOpenAsset,
    onOpenTaskId: extras.openTaskById,
    onOpenTopic,
    assetTitleMap: extras.assetTitleMap,
    onSetVariant: batch.handleSetVariant,
    onNudge: inter.nudgeNode,
    onFocusNode: inter.focusNode,
    nudgeStep: inter.nudgeStep,
  })

  const cycleEdgeRouting = () => {
    setEdgeRouting((prev) =>
      prev === 'bezier' ? 'orthogonal' : prev === 'orthogonal' ? 'dashed' : 'bezier',
    )
  }

  const setZoomBy = (delta: number) =>
    inter.setViewport((p) => ({ ...p, zoom: clampCanvasZoom(p.zoom + delta) }))

  return (
    <>
    {!taskDetailOpen && singleNode && singleNode.kind !== 'task' && (
      <CanvasNodeDetail key={singleNode.id} node={singleNode} onClose={() => inter.setSelectedIds(new Set())} />
    )}
    <div
      ref={stageRef}
      onClick={(e) => { if (!e.shiftKey && e.detail <= 1) openSelection(e.target) }}
      onKeyDown={(e) => { if (e.key === 'Enter') openSelection(e.target) }}
      data-testid="spatial-canvas"
      data-board-id={boardId}
      data-snap-to-grid={snapToGrid ? 'true' : undefined}
      onPointerDown={inter.handleStagePointerDown}
      onPointerMove={inter.handleStagePointerMove}
      onPointerUp={inter.handleStagePointerUp}
      onPointerCancel={inter.handleStagePointerCancel}
      onDoubleClick={extras.handleStageDoubleClick}
      onContextMenu={actions.openStageContextMenu}
      style={canvasGridStyle(inter.viewport)}
      className={`group/stage weft-paper relative h-full min-h-[480px] w-full flex-1 overflow-hidden bg-[var(--bg-canvas)] ${
        inter.isPanning
          ? 'cursor-grabbing'
          : inter.spacePressed || interactionMode === 'pan'
            ? 'cursor-grab'
            : 'cursor-default'
      }`}
    >
      <CanvasRetryNotice ctrl={ctrl} readOnly={readOnly} tasksById={tasksById} />
      <CanvasWorldLayer
        nodes={ctrl.nodes}
        edges={ctrl.edges}
        nodesById={nodesById}
        tasksById={tasksById}
        topicsById={topicsById}
        assetsById={assetsById}
        digestsById={digestsById}
        viewport={inter.viewport}
        selectedIds={inter.selectedIds}
        selectedEdgeId={inter.selectedEdgeId}
        edgeRouting={edgeRouting}
        searchHighlightId={extras.searchHighlightId}
        animateLayout={extras.animateLayout}
        editingNoteId={creators.editingNoteId}
        draftConnect={inter.draftConnect}
        guides={inter.guides}
        marquee={inter.marquee}
        readOnly={readOnly}
        runningTaskId={runningTaskId}
        nodeHandlers={nodeHandlers}
        onSelectEdge={(edge) => inter.setSelectedEdgeId(edge ? edge.id : null)}
        onDeleteEdge={(edge) => void ctrl.removeEdge(edge)}
        onNoteAutoFocused={() => creators.setEditingNoteId(null)}
      />

      <CanvasStageOverlay
        isHydrating={ctrl.isHydrating}
        showEmpty={!ctrl.loadFailed && !ctrl.pendingMounts.length && !ctrl.isLoading && !ctrl.isHydrating && ctrl.nodes.length === 0}
        hydratingLabel={st('canvas.boardHydrating')}
        emptyTitle={st('canvas.emptyTitle')}
        emptyHint={st('canvas.emptyHint')}
      />

      <CanvasSearchOverlay
        open={extras.searchOpen}
        entries={extras.searchEntries}
        onFocusMatch={extras.handleFocusSearchMatch}
        onClose={extras.closeSearch}
      />

      <CanvasChrome
        zoom={inter.viewport.zoom}
        viewport={inter.viewport}
        nodes={ctrl.nodes}
        selectedIds={inter.selectedIds}
        selectedEdgeId={inter.selectedEdgeId}
        readOnly={readOnly}
        stageWidth={inter.stageSize.w}
        stageHeight={inter.stageSize.h}
        onZoomIn={() => setZoomBy(0.15)}
        onZoomOut={() => setZoomBy(-0.15)}
        onZoomReset={() => inter.setViewport((p) => ({ ...p, zoom: 1 }))}
        onFitView={inter.fitView}
        onPanToWorld={(wx, wy) =>
          inter.setViewport((prev) => ({
            ...prev,
            x: Math.round(inter.stageSize.w / 2 - wx * prev.zoom),
            y: Math.round(inter.stageSize.h / 2 - wy * prev.zoom),
          }))
        }
        toolbar={{
          boardId,
          boardTitle,
          nodeCount: ctrl.nodes.length,
          nodes: ctrl.nodes,
          edges: ctrl.edges,
          edgeRouting,
          snapToGrid,
          interactionMode,
          searchOpen: extras.searchOpen,
          isAutoLayouting: ctrl.isAutoLayouting,
          canUndo: ctrl.canUndo,
          canRedo: ctrl.canRedo,
          readOnly,
          compact: inter.stageSize.w < 940,
          selectedCount: inter.selectedIds.size,
          onAddTask: () => creators.addTaskAtCenter(inter.getCenterWorld),
          onAddNote: () => {
            const c = inter.getCenterWorld()
            void createNoteAt(c.x, c.y, true)
          },
          onAddFrame: () => {
            const c = inter.getCenterWorld()
            creators.createFrameAt(c.x - 90, c.y - 60)
          },
          onOpenMountAsset: () => setMountModalAt(inter.getCenterWorld()),
          onToggleInteractionMode: () =>
            setInteractionMode((m) => (m === 'pan' ? 'select' : 'pan')),
          onToggleSnap: () => setSnapToGrid((v) => !v),
          onToggleSearch: () => extras.setSearchOpen((v) => !v),
          onAutoLayout: extras.handleAutoLayout,
          onArrangeMode: batch.handleArrangeMode,
          onCycleEdgeRouting: cycleEdgeRouting,
          onExportedProject,
          onUndo: () => void ctrl.runLocalUndo(),
          onRedo: () => void ctrl.runLocalRedo(),
          nextStep: {
            busy: nextStep.busy,
            disabled: readOnly || ctrl.nodes.length === 0,
            onExport: () => void nextStep.exportProject(),
          },
        }}
        batchBar={{
          onBatchColor: batch.handleBatchColor,
          onAlignLeft: () => batch.handleBatchAlign('left'),
          onAlignTop: () => batch.handleBatchAlign('top'),
          onDuplicate: () => void batch.handleBatchDuplicate(),
          onDelete: batch.handleBatchDelete,
          onClear: () => inter.setSelectedIds(new Set()),
        }}
      />

      <ContextMenu
        open={actions.ctxMenu.menu.open}
        x={actions.ctxMenu.menu.x}
        y={actions.ctxMenu.menu.y}
        items={actions.contextItems}
        onClose={actions.ctxMenu.closeMenu}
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
    </>
  )
}
