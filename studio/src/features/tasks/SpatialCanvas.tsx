import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { UNSAFE_NavigationContext } from 'react-router-dom'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import { getAsset } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { ContextMenu } from '../../components/ui/ContextMenu'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { queryKeys } from '../../state/queryClient'
import { useSteadyActs } from './canvasActs'
import { useCanvasCopyT } from './canvasCopy'
import { canvasGridStyle } from './canvasGridStyle'
import { frameContains, type CanvasEdgeRouting } from './canvasHelpers'
import { asShown, foldedAway } from './canvasLook'
import { CanvasMountAssetModal } from './CanvasMountAssetModal'
import { CanvasNodeDetail } from './CanvasNodeDetail'
import { CanvasPickBar } from './CanvasPickBar'
import { CanvasRetryNotice } from './CanvasRetryNotice'
import { CanvasSearchOverlay } from './CanvasSearchOverlay'
import { CanvasStageOverlay } from './CanvasStageOverlay'
import { CanvasToolbar } from './CanvasToolbar'
import { CanvasView } from './CanvasView'
import { CanvasWorldLayer } from './CanvasWorldLayer'
import { useBoardAssets } from './useBoardAssets'
import { useCanvasBatchActions } from './useCanvasBatchActions'
import { useCanvasNodeCreators } from './useCanvasNodeCreators'
import { useCanvasProjectExport } from './useCanvasProjectExport'
import { useCanvasStageActions } from './useCanvasStageActions'
import { useSpatialCanvasController } from './useSpatialCanvasController'
import { useSpatialCanvasExtras } from './useSpatialCanvasExtras'
import { useSpatialCanvasInteractions, type CanvasInteractionMode } from './useSpatialCanvasInteractions'
import { useTaskChange } from './useTaskChange'
import './canvas.css'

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

const byId = <T extends { id: string }>(items: readonly T[]) => new Map(items.map((item) => [item.id, item]))
const nextRouting: Record<CanvasEdgeRouting, CanvasEdgeRouting> = { bezier: 'orthogonal', orthogonal: 'dashed', dashed: 'bezier' }

export function SpatialCanvas({
  taskDetailOpen, onClearTaskDetail, boardId = 'default', boardTitle, focusNodeId = null, hydratedAttemptedSet, tasks, topics, assets, digests, readOnly, runningTaskId,
  onToggleTaskDone, onRunAgent, onOpenTask, onOpenAsset, onOpenTopic, onExportedProject, onBoardNodeCountChange, onHydratingChange,
}: SpatialCanvasProps) {
  const { locale } = useI18n()
  const { st } = useM13SpatialT()
  const ct = useCanvasCopyT()
  // Boards are also drawn where there is no router around them.
  const way = useContext(UNSAFE_NavigationContext)?.navigator
  const qc = useQueryClient()
  const stageRef = useRef<HTMLDivElement>(null)
  const [snapToGrid, setSnapToGrid] = useState(true)
  const [mode, setMode] = useState<CanvasInteractionMode>('pan')
  const [edgeRouting, setEdgeRouting] = useState<CanvasEdgeRouting>('bezier')
  const [placeAt, setPlaceAt] = useState<{ x: number; y: number } | null>(null)

  const ctrl = useSpatialCanvasController(boardId, readOnly, { topicName: boardTitle, hydratedAttemptedSet })
  useEffect(() => {
    if (!ctrl.loadFailed && !ctrl.isLoading) onBoardNodeCountChange?.(ctrl.nodes.length)
  }, [ctrl.loadFailed, ctrl.isLoading, ctrl.nodes.length, onBoardNodeCountChange])
  useEffect(() => onHydratingChange?.(ctrl.isHydrating), [ctrl.isHydrating, onHydratingChange])

  const tasksById = useMemo(() => byId(tasks), [tasks])
  const topicsById = useMemo(() => byId(topics), [topics])
  const digestsById = useMemo(() => byId(digests), [digests])
  const assetsById = useBoardAssets(ctrl.nodes, assets)
  const allNodes = useMemo(() => ctrl.nodes.map((node) => asShown(node, node.ref_id ? assetsById.get(node.ref_id) : undefined)), [assetsById, ctrl.nodes])
  const away = useMemo(() => foldedAway(allNodes), [allNodes])
  const nodes = useMemo(() => (away.size ? allNodes.filter((node) => !away.has(node.id)) : allNodes), [allNodes, away])
  const nodesById = useMemo(() => byId(nodes), [nodes])
  // A line to a card in a folded group ends at the group.
  const ends = useMemo(() => new Map([...nodesById, ...away]), [away, nodesById])

  const inter = useSpatialCanvasInteractions({
    boardId, stageRef, nodes, allNodes, nodesById, focusNodeId, readOnly, snapToGrid, interactionMode: mode,
    applyLocalNodes: ctrl.applyLocalNodes, commitGeometryMove: ctrl.commitGeometryMove, addEdge: ctrl.addEdge,
  })
  const { selectedIds, setSelectedIds, setViewport, stageSize } = inter

  const { change } = useTaskChange()
  const creators = useCanvasNodeCreators(ctrl.addNode, ctrl.addTaskNodeAt)
  const nextStep = useCanvasProjectExport(boardId, boardTitle, onExportedProject)
  const createNoteAt = useCallback(async (x: number, y: number, focusAfter = false) => {
    const created = await creators.createNoteAt(x, y)
    if (created && focusAfter) setSelectedIds(new Set([created.id]))
    return created
  }, [creators, setSelectedIds])

  const extras = useSpatialCanvasExtras({
    boardId, stageRef, nodes: allNodes, viewport: inter.viewport, snapToGrid, readOnly, tasksById, topicsById, assetsById, digestsById, st, getCenterWorld: inter.getCenterWorld, fitNodes: inter.fitNodes,
    panToNode: (node) => inter.panToNode(away.get(node.id) ?? node), runAutoLayout: ctrl.runAutoLayout, createNoteAt, onOpenTask, onOpenAsset, onOpenTopic,
    onOpenPrototype: (id, screen) => way?.push(`/prototypes/${encodeURIComponent(id)}${screen ? `?screen=${encodeURIComponent(screen)}` : ''}`),
  })
  const batch = useCanvasBatchActions({
    nodes: allNodes, selectedIds, readOnly, setSelectedIds, applyLocalNodes: ctrl.applyLocalNodes, commitGeometryMove: ctrl.commitGeometryMove, patchNode: ctrl.patchNode, duplicateNode: ctrl.duplicateNode, removeNodes: ctrl.removeNodes,
  })
  const { setEditingNoteId: setWritingId, editingNoteId: writingId } = creators

  const actions = useCanvasStageActions({
    stageRef, readOnly, snapToGrid, viewport: inter.viewport, nodes, edges: ctrl.edges, selectedIds, selectedEdgeId: inter.selectedEdgeId, setSelectedIds, setSelectedEdgeId: inter.setSelectedEdgeId, removeNodes: ctrl.removeNodes, removeEdge: ctrl.removeEdge,
    tasksById, assetsById, st, getCenterWorld: inter.getCenterWorld, onRunAgent, onToggleTask: onToggleTaskDone, onSendToAgent: extras.sendNodeToAgent, onOpenDetail: extras.openNodeDetail, onWrite: (node) => setWritingId(node.id), onConnect: (node) => inter.setLinkFrom(node.id),
    onDuplicate: (node) => void ctrl.duplicateNode(node), onToggleCollapse: ctrl.foldNode, onColor: (node, color) => void ctrl.patchNode(node, { color }), onVariant: batch.handleSetVariant, onDeleteNode: (node) => void ctrl.removeNode(node),
    onNewTask: (x, y) => void creators.createTaskAt(x, y), onNewNote: (x, y) => void createNoteAt(x, y, true), onNewFrame: (x, y) => void creators.createFrameAt(x, y), onOpenMountAsset: (x, y) => setPlaceAt({ x, y }), onFitView: inter.fitView,
  })

  const chosen = selectedIds.size === 1 ? nodesById.get([...selectedIds][0]) : undefined
  // What stands beside the board is about the card that is chosen, so a task makes room when something else is.
  const told = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (told.current === chosen?.id) return
    told.current = chosen?.id
    if (chosen && chosen.kind !== 'task' && taskDetailOpen) onClearTaskDetail?.()
  })
  const show = (node: CanvasNodeDTO) => {
    const task = node.kind === 'task' && node.ref_id && tasksById.get(node.ref_id)
    if (task) onOpenTask(task)
  }
  const acts = useSteadyActs({
    onPointerDownNode: inter.handleNodePointerDown, onStartResize: inter.handleStartResize, onStartConnect: inter.handleStartConnect, onFinishConnect: inter.handleFinishConnect, onMenu: actions.openNodeMenu,
    onWrite: (node, title, bodyMd) => void ctrl.patchNode(node, { title, body_md: bodyMd }), onWriting: () => setWritingId(null), onFold: ctrl.foldNode, onToggleTask: onToggleTaskDone, onRunTask: onRunAgent, onOpen: extras.openNodeDetail,
    onNameTask: (task, title) => void change(task, { title }, locale === 'zh-CN' ? `「${task.title}」改名为「${title}」` : `“${task.title}” is now “${title}”`),
    onEnter: (node) => {
      if (inter.linkFrom) inter.linkTo(node.id)
      else if (!readOnly && (node.kind === 'note' || node.kind === 'frame')) setWritingId(node.id)
      else show(node)
    },
    onFocusNode: inter.focusNode, onNudge: inter.nudgeNode, onOpenAsset, onOpenTaskId: extras.openTaskById, onOpenTopic,
    onSelectEdge: (edge) => inter.setSelectedEdgeId(edge?.id ?? null), onDeleteEdge: (edge) => void ctrl.removeEdge(edge),
  })

  const middle = (dx = 0, dy = 0) => { const at = inter.getCenterWorld(); return [at.x + dx, at.y + dy] as const }
  const place = async (ids: string[]) => {
    if (!placeAt) return
    let { x } = placeAt
    for (const id of ids) {
      const asset = assetsById.get(id) ?? (await qc.fetchQuery({ queryKey: queryKeys.vaultAsset(id), queryFn: () => getAsset(id), staleTime: 30_000 }).catch(() => null))
      if (asset) x += (await ctrl.mountAssetNodeAt(asset, x, placeAt.y)).w + 32
    }
  }
  const pair = selectedIds.size === 2 ? [...selectedIds].filter((id) => nodesById.get(id)?.kind !== 'frame') : []

  return (
    <>
      {!taskDetailOpen && chosen && chosen.kind !== 'task' && (
        <CanvasNodeDetail key={chosen.id} node={chosen} asset={assetsById.get(chosen.ref_id ?? '')} topic={topicsById.get(chosen.ref_id ?? '')} digest={digestsById.get(chosen.ref_id ?? '')} inside={chosen.kind === 'frame' ? extras.searchEntries.filter((entry) => frameContains(chosen, entry.node)).map((entry) => ({ id: entry.node.id, title: entry.title || entry.kindLabel })) : undefined} readOnly={readOnly}
          onColor={(color) => void ctrl.patchNode(chosen, { color })} onOpen={() => extras.openNodeDetail(chosen)} onGoTo={(id) => { const node = nodesById.get(id); if (node) inter.panToNode(node) }} />
      )}
      <div ref={stageRef} className="weft-board-stage group/stage" data-testid="spatial-canvas" data-board-id={boardId} data-snap-to-grid={snapToGrid ? 'true' : undefined} data-mode={inter.spacePressed || mode === 'pan' ? 'pan' : 'select'} data-panning={inter.isPanning || undefined} style={canvasGridStyle(inter.viewport)}
        onClickCapture={(e) => { if (inter.isSpent()) e.stopPropagation() }}
        onClick={(e) => {
          if (e.shiftKey || e.detail > 1 || !(e.target instanceof Element) || e.target.closest('button, input, textarea, a, [contenteditable]')) return
          if (chosen && e.target.closest<HTMLElement>('[data-node-id]')?.dataset.nodeId === chosen.id) show(chosen)
        }}
        onPointerDown={inter.handleStagePointerDown} onPointerMove={inter.handleStagePointerMove} onPointerUp={inter.handleStagePointerUp} onPointerCancel={inter.handleStagePointerCancel} onDoubleClick={extras.handleStageDoubleClick} onContextMenu={actions.openStageMenu}>
        <CanvasWorldLayer nodes={nodes} edges={ctrl.edges} nodesById={ends} tasksById={tasksById} topicsById={topicsById} assetsById={assetsById} digestsById={digestsById} assetTitleMap={extras.assetTitleMap} viewport={inter.viewport} selectedIds={selectedIds} selectedEdgeId={inter.selectedEdgeId}
          edgeRouting={edgeRouting} searchHighlightId={extras.searchHighlightId} animateLayout={extras.animateLayout} writingId={writingId} linkFrom={inter.linkFrom} draftConnect={inter.draftConnect} guides={inter.guides} marquee={inter.marquee} readOnly={readOnly} runningTaskId={runningTaskId} acts={acts} />

        <CanvasRetryNotice ctrl={ctrl} readOnly={readOnly} tasksById={tasksById} />
        <CanvasStageOverlay isHydrating={ctrl.isHydrating} showEmpty={!ctrl.loadFailed && !ctrl.pendingMounts.length && !ctrl.isLoading && !ctrl.isHydrating && nodes.length === 0} hydratingLabel={st('canvas.boardHydrating')} emptyTitle={st('canvas.emptyTitle')} emptyHint={st('canvas.emptyHint')} />
        {inter.linkFrom && <p role="status" className="weft-canvas-say weft-popover pointer-events-none" data-testid="canvas-connect-hint">{ct('connectHint')}</p>}
        <CanvasSearchOverlay open={extras.searchOpen} entries={extras.searchEntries} onFocusMatch={extras.handleFocusSearchMatch} onClose={extras.closeSearch} />

        <CanvasToolbar board={{ boardId, boardTitle, nodeCount: ctrl.nodes.length, nodes, edges: ctrl.edges, ends, assetsById, tasksById, topicsById, digestsById, edgeRouting }} snapToGrid={snapToGrid} interactionMode={mode} searchOpen={extras.searchOpen} isAutoLayouting={ctrl.isAutoLayouting} canUndo={ctrl.canUndo} canRedo={ctrl.canRedo} readOnly={readOnly}
          onAddTask={() => void creators.createTaskAt(...middle())} onAddNote={() => void createNoteAt(...middle(), true)} onAddFrame={() => void creators.createFrameAt(...middle(-90, -60))} onOpenMountAsset={() => setPlaceAt(inter.getCenterWorld())}
          onToggleInteractionMode={() => setMode((was) => (was === 'pan' ? 'select' : 'pan'))} onToggleSnap={() => setSnapToGrid((was) => !was)} onToggleSearch={() => extras.setSearchOpen((was) => !was)} onAutoLayout={extras.handleAutoLayout} onArrangeMode={batch.handleArrangeMode}
          onCycleEdgeRouting={() => setEdgeRouting((was) => nextRouting[was])} onExportedProject={onExportedProject} onUndo={() => void ctrl.runLocalUndo()} onRedo={() => void ctrl.runLocalRedo()} nextStep={{ busy: nextStep.busy, disabled: readOnly || nodes.length === 0, onExport: () => void nextStep.exportProject() }} />
        <p className="weft-canvas-hint" data-testid="canvas-interaction-hint" data-empty={nodes.length === 0 || undefined}>{locale === 'zh-CN' ? '双指滚动移动，⌘ 滚动缩放，双击空白写便签' : 'Scroll to move, ⌘ scroll to zoom, double-click to write a note'}</p>
        <CanvasView nodes={nodes} selectedIds={selectedIds} viewport={inter.viewport} stageWidth={stageSize.w} stageHeight={stageSize.h} onZoom={inter.zoomBy} onZoomOne={inter.zoomOne} onFitView={inter.fitView}
          onPanToWorld={(x, y) => setViewport((was) => ({ ...was, x: Math.round(stageSize.w / 2 - x * was.zoom), y: Math.round(stageSize.h / 2 - y * was.zoom) }))} />
        {!readOnly && (selectedIds.size > 1 || inter.selectedEdgeId) && (
          <CanvasPickBar count={selectedIds.size} line={inter.selectedEdgeId ? (ctrl.edges.find((edge) => edge.id === inter.selectedEdgeId)?.label ?? '') : null} onColor={(color) => void batch.handleBatchColor(color)} onAlign={(axis) => void batch.handleBatchAlign(axis)} onDuplicate={() => void batch.handleBatchDuplicate()} onConnect={pair.length === 2 ? () => void ctrl.addEdge(pair[0], pair[1]) : undefined}
            onDelete={() => void actions.removeChosen()} onClear={() => { setSelectedIds(new Set()); inter.setSelectedEdgeId(null) }} />
        )}
      </div>
      <ContextMenu open={actions.ctxMenu.menu.open} x={actions.ctxMenu.menu.x} y={actions.ctxMenu.menu.y} items={actions.contextItems} onClose={actions.ctxMenu.closeMenu} ariaLabel={actions.menuNode?.title || st('ctx.menuAria')} testId="canvas-context-menu" />
      {placeAt && <CanvasMountAssetModal onChosen={(ids) => void place(ids)} onClose={() => setPlaceAt(null)} />}
    </>
  )
}
