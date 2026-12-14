import { useEffect, useMemo, type MouseEvent as ReactMouseEvent, type RefObject } from 'react'
import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { TaskDTO } from '../../api/endpoints/tasks'
import { useContextMenu, type ContextMenuItem } from '../../components/ui/ContextMenu'
import type { M13SpatialCopyKey } from '../../i18n/m13SpatialCopy'
import { buildCanvasContextItems } from './canvasContextItems'
import { screenToWorld, snapCoord, type CanvasViewport } from './canvasHelpers'

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('input, textarea, [contenteditable="true"], [role="textbox"]'))
}

export interface UseCanvasStageActionsOptions {
  stageRef: RefObject<HTMLDivElement | null>
  readOnly: boolean
  snapToGrid: boolean
  viewport: CanvasViewport
  nodes: readonly CanvasNodeDTO[]
  edges: readonly CanvasEdgeDTO[]
  selectedIds: ReadonlySet<string>
  selectedEdgeId: string | null
  setSelectedIds: (next: Set<string>) => void
  setSelectedEdgeId: (id: string | null) => void
  removeNodes: (targets: readonly CanvasNodeDTO[]) => Promise<boolean>
  removeEdge: (edge: CanvasEdgeDTO) => Promise<void>
  tasksById: Map<string, TaskDTO>
  st: (key: M13SpatialCopyKey, params?: Record<string, string | number>) => string
  onRunAgent: (task: TaskDTO) => void
  onSendToAgent?: (node: CanvasNodeDTO) => void
  onOpenDetail: (node: CanvasNodeDTO) => void
  onDuplicate: (node: CanvasNodeDTO) => void
  onToggleCollapse: (node: CanvasNodeDTO) => void
  onCycleColor: (node: CanvasNodeDTO) => void
  onCycleVariant?: (node: CanvasNodeDTO) => void
  onDeleteNode: (node: CanvasNodeDTO) => void
  onNewTask: (x: number, y: number) => void
  onNewNote: (x: number, y: number) => void
  onNewFrame: (x: number, y: number) => void
  onOpenMountAsset: (x: number, y: number) => void
  onFitView: () => void
  getCenterWorld: () => { x: number; y: number }
}

/** Delete / Backspace removal (#34) + the stage / node context menus. */
export function useCanvasStageActions(o: UseCanvasStageActionsOptions) {
  const ctxMenu = useContextMenu<{ worldX: number; worldY: number; node?: CanvasNodeDTO }>()

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
      if (o.readOnly || isEditableTarget(e.target)) return
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      if (o.selectedEdgeId) {
        const edge = o.edges.find((item) => item.id === o.selectedEdgeId)
        if (edge) {
          e.preventDefault()
          o.setSelectedEdgeId(null)
          void o.removeEdge(edge)
        }
        return
      }
      const targets = o.nodes.filter((n) => o.selectedIds.has(n.id))
      if (targets.length === 0) return
      // Never swallow Backspace while a canvas title/note editor owns the caret.
      e.preventDefault()
      o.setSelectedIds(new Set())
      void o.removeNodes(targets)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    o.edges,
    o.nodes,
    o.readOnly,
    o.removeEdge,
    o.removeNodes,
    o.selectedEdgeId,
    o.selectedIds,
    o.setSelectedEdgeId,
    o.setSelectedIds,
  ])

  const openStageContextMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    const rect = o.stageRef.current?.getBoundingClientRect()
    const world = rect ? screenToWorld(e.clientX, e.clientY, rect, o.viewport) : o.getCenterWorld()
    ctxMenu.openMenu(e, {
      worldX: snapCoord(world.x, o.snapToGrid),
      worldY: snapCoord(world.y, o.snapToGrid),
    })
  }

  const openNodeContextMenu = (e: ReactMouseEvent, node: CanvasNodeDTO) => {
    o.setSelectedIds(new Set([node.id]))
    ctxMenu.openMenu(e, { worldX: node.x, worldY: node.y, node })
  }

  const contextItems = useMemo<ContextMenuItem[]>(() => {
    const ctx = ctxMenu.menu.data
    if (!ctx) return []
    const linkedTask =
      ctx.node?.kind === 'task' && ctx.node.ref_id ? o.tasksById.get(ctx.node.ref_id) : undefined
    return buildCanvasContextItems({
      worldX: ctx.worldX,
      worldY: ctx.worldY,
      node: ctx.node,
      linkedTask,
      readOnly: o.readOnly,
      st: o.st,
      onRunAgent: o.onRunAgent,
      onSendToAgent: o.onSendToAgent,
      onOpenDetail: o.onOpenDetail,
      onDuplicate: o.onDuplicate,
      onToggleCollapse: o.onToggleCollapse,
      onCycleColor: o.onCycleColor,
      onCycleVariant: o.onCycleVariant,
      onDeleteNode: o.onDeleteNode,
      onNewTask: o.onNewTask,
      onNewNote: o.onNewNote,
      onNewFrame: o.onNewFrame,
      onOpenMountAsset: o.onOpenMountAsset,
      onFitView: o.onFitView,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctxMenu.menu.data])

  return { ctxMenu, openStageContextMenu, openNodeContextMenu, contextItems }
}
