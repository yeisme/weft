import { useEffect, type MouseEvent as ReactMouseEvent, type RefObject } from 'react'
import type { CanvasEdgeDTO, CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { AssetDTO } from '../../api/types.gen'
import { useContextMenu, type ContextMenuItem } from '../../components/ui/ContextMenu'
import type { M13SpatialCopyKey } from '../../i18n/m13SpatialCopy'
import { buildCanvasContextItems, type CanvasContextBuilderParams } from './canvasContextItems'
import { screenToWorld, snapCoord, type CanvasViewport } from './canvasHelpers'

const NOTHING: ContextMenuItem[] = []

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('input, textarea, [contenteditable="true"], [role="textbox"]'))
}

type MenuDoes = Omit<CanvasContextBuilderParams, 'worldX' | 'worldY' | 'node' | 'linkedTask' | 'linkedAsset' | 'readOnly' | 'st'>

export interface UseCanvasStageActionsOptions extends MenuDoes {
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
  tasksById: ReadonlyMap<string, TaskDTO>
  assetsById: ReadonlyMap<string, AssetDTO>
  st: (key: M13SpatialCopyKey, params?: Record<string, string | number>) => string
  getCenterWorld: () => { x: number; y: number }
}

/** The Delete key, and the menus of the board and of what lies on it. */
export function useCanvasStageActions(o: UseCanvasStageActionsOptions) {
  const ctxMenu = useContextMenu<{ worldX: number; worldY: number; nodeId?: string }>()

  /** Takes away what is chosen: a line, or cards. */
  const removeChosen = () => {
    if (o.readOnly) return false
    if (o.selectedEdgeId) {
      const edge = o.edges.find((item) => item.id === o.selectedEdgeId)
      if (!edge) return false
      o.setSelectedEdgeId(null)
      void o.removeEdge(edge)
      return true
    }
    const targets = o.nodes.filter((node) => o.selectedIds.has(node.id))
    if (!targets.length) return false
    o.setSelectedIds(new Set())
    void o.removeNodes(targets)
    return true
  }

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey || isEditableTarget(e.target)) return
      if (document.querySelector('[role="dialog"], [role="menu"]')) return
      if (e.key === 'Escape' && !e.defaultPrevented && (o.selectedIds.size || o.selectedEdgeId)) {
        o.setSelectedIds(new Set())
        o.setSelectedEdgeId(null)
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && removeChosen()) e.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const openStageMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    const rect = o.stageRef.current?.getBoundingClientRect()
    const world = rect ? screenToWorld(e.clientX, e.clientY, rect, o.viewport) : o.getCenterWorld()
    ctxMenu.openMenu(e, { worldX: snapCoord(world.x, o.snapToGrid), worldY: snapCoord(world.y, o.snapToGrid) })
  }
  const openNodeMenu = (node: CanvasNodeDTO, at: { x: number; y: number }) => {
    o.setSelectedIds(new Set([node.id]))
    ctxMenu.openAt(at.x, at.y, { worldX: node.x, worldY: node.y, nodeId: node.id })
  }

  const about = ctxMenu.menu.open ? ctxMenu.menu.data : undefined
  const node = about?.nodeId ? o.nodes.find((item) => item.id === about.nodeId) : undefined
  const contextItems = about && (node || !about.nodeId) ? buildCanvasContextItems({
    ...o, worldX: about.worldX, worldY: about.worldY, node,
    linkedTask: node?.kind === 'task' && node.ref_id ? o.tasksById.get(node.ref_id) : undefined,
    linkedAsset: node?.kind === 'asset' && node.ref_id ? o.assetsById.get(node.ref_id) : undefined,
  }) : NOTHING

  return { ctxMenu, menuNode: node, openStageMenu, openNodeMenu, contextItems, removeChosen }
}
