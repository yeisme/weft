import { useCallback } from 'react'
import type { BatchLayoutItem, CanvasNodeDTO, UpdateCanvasNodeRequest } from '../../api/endpoints/canvas'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import { useUIStore } from '../../state/ui'
import { dispatchRegisterUndo } from '../../state/undoStore'
import { computeArrangeLayout, type CanvasArrangeMode } from './canvasArrange'
import { useCanvasCopyT } from './canvasCopy'
import {
  resolveNodeVariant,
  snapCoord,
  type CanvasNodeVariant,
  type CanvasNoteColor,
} from './canvasHelpers'

export interface UseCanvasBatchActionsOptions {
  nodes: readonly CanvasNodeDTO[]
  selectedIds: ReadonlySet<string>
  readOnly: boolean
  setSelectedIds: (next: Set<string>) => void
  applyLocalNodes: (updater: (prev: CanvasNodeDTO[]) => CanvasNodeDTO[]) => void
  commitGeometryMove: (before: BatchLayoutItem[], after: BatchLayoutItem[]) => Promise<boolean>
  patchNode: (node: CanvasNodeDTO, body: UpdateCanvasNodeRequest) => Promise<boolean>
  duplicateNode: (node: CanvasNodeDTO) => Promise<boolean>
  removeNodes: (targets: readonly CanvasNodeDTO[]) => Promise<boolean>
}

export function useCanvasBatchActions({
  nodes,
  selectedIds,
  readOnly,
  setSelectedIds,
  applyLocalNodes,
  commitGeometryMove,
  patchNode,
  duplicateNode,
  removeNodes,
}: UseCanvasBatchActionsOptions) {
  const { m20t } = useM20CanvasT()
  const ct = useCanvasCopyT()
  const pushToast = useUIStore((s) => s.pushToast)

  const getSelectedNodes = useCallback(
    () => nodes.filter((n) => selectedIds.has(n.id)),
    [nodes, selectedIds],
  )

  const handleArrangeMode = useCallback(
    async (mode: CanvasArrangeMode) => {
      if (readOnly || nodes.length === 0) return
      const before: BatchLayoutItem[] = nodes.map((n) => ({
        id: n.id,
        x: n.x,
        y: n.y,
        w: n.w,
        h: n.h,
      }))
      const after = computeArrangeLayout(mode, nodes)
      const byId = new Map(after.map((item) => [item.id, item]))
      // Frames may also report a grown w/h (#5), so both geometry axes are applied here.
      applyLocalNodes((prev) =>
        prev.map((n) => {
          const hit = byId.get(n.id)
          if (!hit) return n
          return {
            ...n,
            x: hit.x ?? n.x,
            y: hit.y ?? n.y,
            w: hit.w ?? n.w,
            h: hit.h ?? n.h,
          }
        }),
      )
      if (!(await commitGeometryMove(before, after))) return
      pushToast({ tone: 'success', title: m20t('canvas.arrangeDone', { count: after.length }) })
    },
    [applyLocalNodes, commitGeometryMove, m20t, nodes, pushToast, readOnly],
  )

  const handleBatchColor = useCallback(
    async (color: CanvasNoteColor) => {
      if (readOnly) return
      const selected = getSelectedNodes()
      if (selected.length === 0) return
      const previous = selected.map((n) => ({ id: n.id, color: n.color }))
      const results = await Promise.all(selected.map((n) => patchNode(n, { color })))
      const failed = results.filter((ok) => !ok).length
      if (failed > 0) {
        pushToast({ tone: 'warning', title: ct('batchColorFailed', { count: failed }) })
        return
      }
      pushToast({ tone: 'success', title: ct('batchColorToast', { count: selected.length }) })
      dispatchRegisterUndo({
        label: ct('batchColorUndo', { count: selected.length }),
        scope: 'canvas',
        undo: async () => {
          for (const prev of previous) {
            const node = nodes.find((n) => n.id === prev.id)
            if (node) await patchNode(node, { color: prev.color ?? '' })
          }
        },
        redo: async () => {
          for (const prev of previous) {
            const node = nodes.find((n) => n.id === prev.id)
            if (node) await patchNode(node, { color })
          }
        },
      })
    },
    [ct, getSelectedNodes, nodes, patchNode, pushToast, readOnly],
  )

  const handleBatchAlign = useCallback(
    async (axis: 'left' | 'top') => {
      if (readOnly) return
      const selected = getSelectedNodes()
      if (selected.length < 2) return
      const targetCoord =
        axis === 'left'
          ? snapCoord(Math.min(...selected.map((n) => n.x)), true)
          : snapCoord(Math.min(...selected.map((n) => n.y)), true)
      const before: BatchLayoutItem[] = selected.map((n) => ({ id: n.id, x: n.x, y: n.y }))
      const after: BatchLayoutItem[] = selected.map((n) => ({
        id: n.id,
        x: axis === 'left' ? targetCoord : n.x,
        y: axis === 'top' ? targetCoord : n.y,
      }))
      const byId = new Map(after.map((item) => [item.id, item]))
      applyLocalNodes((prev) =>
        prev.map((n) => {
          const hit = byId.get(n.id)
          return hit ? { ...n, x: hit.x ?? n.x, y: hit.y ?? n.y } : n
        }),
      )
      if (!(await commitGeometryMove(before, after))) return
      pushToast({
        tone: 'success',
        title: m20t('canvas.batchAlignedToast', { count: selected.length }),
      })
    },
    [applyLocalNodes, commitGeometryMove, getSelectedNodes, m20t, pushToast, readOnly],
  )

  const handleBatchDuplicate = useCallback(async () => {
    if (readOnly) return
    const selected = getSelectedNodes()
    if (selected.length === 0) return
    const results = await Promise.all(selected.map((n) => duplicateNode(n)))
    const failed = results.filter((ok) => !ok).length
    if (failed > 0) {
      pushToast({ tone: 'warning', title: ct('batchDuplicateFailed', { count: failed }) })
      return
    }
    pushToast({ tone: 'success', title: m20t('canvas.batchDuplicatedToast', { count: selected.length }) })
  }, [ct, duplicateNode, getSelectedNodes, m20t, pushToast, readOnly])

  const handleBatchDelete = useCallback(() => {
    if (readOnly) return
    const selected = getSelectedNodes()
    if (selected.length === 0) return
    setSelectedIds(new Set())
    void removeNodes(selected)
  }, [getSelectedNodes, readOnly, removeNodes, setSelectedIds])

  const handleSetVariant = useCallback(
    (node: CanvasNodeDTO, variant: CanvasNodeVariant) => {
      if (readOnly) return
      void patchNode(node, { meta: { ...(node.meta ?? {}), variant } })
    },
    [patchNode, readOnly],
  )

  const handleCycleVariant = useCallback(
    (node: CanvasNodeDTO) => {
      const current = resolveNodeVariant(node)
      const order: CanvasNodeVariant[] = ['sticky', 'milestone', 'checklist']
      const next = order[(order.indexOf(current) + 1) % order.length]
      handleSetVariant(node, next)
    },
    [handleSetVariant],
  )

  return {
    handleArrangeMode,
    handleBatchColor,
    handleBatchAlign,
    handleBatchDuplicate,
    handleBatchDelete,
    handleSetVariant,
    handleCycleVariant,
  }
}
