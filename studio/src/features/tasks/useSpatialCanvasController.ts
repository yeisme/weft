import { pendingMountKey, restoreMounts, rememberTaskMount, retryTaskMount, type TaskMount } from './canvasTaskMount'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  autoLayoutCanvasBoard,
  batchLayoutCanvasNodes,
  canvasQueryKeys,
  createCanvasEdge,
  createCanvasNode,
  deleteCanvasEdge,
  deleteCanvasNode,
  getCanvasBoard,
  hydrateTopicCanvasBoard,
  updateCanvasNode,
  type BatchLayoutItem,
  type CanvasEdgeDTO,
  type CanvasNodeDTO,
  type CreateCanvasNodeRequest,
} from '../../api/endpoints/canvas'
import { createTask, tasksQueryKeys, type TaskDTO } from '../../api/endpoints/tasks'
import { topicsQueryKeys, type TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO } from '../../api/types.gen'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { translate } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { dispatchRegisterUndo } from '../../state/undoStore'
import { frameOwnership } from './canvasArrange'
import { placeFor } from './canvasLook'

/** What the daemon adds to a card for each answer. The rest of `meta` belongs to the card and goes where it goes. */
const TOLD: ReadonlySet<string> = new Set(['rating', 'stage', 'media_kind', 'thumb_url', 'status', 'priority', 'assignee_kind'])
const ownMeta = (node: CanvasNodeDTO) => Object.fromEntries(Object.entries(node.meta ?? {}).filter(([key]) => !TOLD.has(key)))

interface HistoryEntry {
  label: string
  undo: () => Promise<void>
  redo: () => Promise<void>
}

export interface SpatialCanvasControllerOptions {
  topicName?: string
  hydratedAttemptedSet?: Set<string>
}

export function useSpatialCanvasController(
  boardId = 'default',
  readOnly = false,
  options?: SpatialCanvasControllerOptions,
) {
  const { locale, st } = useM13SpatialT()
  const spt = useM18SpacesT()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const setActiveCanvasBoardId = useUIStore((s) => s.setActiveCanvasBoardId)

  useEffect(() => {
    setActiveCanvasBoardId(boardId)
    return () => setActiveCanvasBoardId(null)
  }, [boardId, setActiveCanvasBoardId])

  const [localNodesState, setLocalNodesState] = useState<{ rev: number; items: CanvasNodeDTO[] } | null>(null)
  const [localEdgesState, setLocalEdgesState] = useState<{ rev: number; items: CanvasEdgeDTO[] } | null>(null)
  const [historyPast, setHistoryPast] = useState<HistoryEntry[]>([])
  const [historyFuture, setHistoryFuture] = useState<HistoryEntry[]>([])
  const [isHydrating, setIsHydrating] = useState(false)
  const [isAutoLayouting, setIsAutoLayouting] = useState(false)
  const layoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [localHydratedSet] = useState<Set<string>>(() => new Set())
  const hydratedAttempted = options?.hydratedAttemptedSet ?? localHydratedSet

  const mountKey = pendingMountKey(qc, boardId)
  const { data: pendingMounts = [] } = useQuery<TaskMount[]>({
    queryKey: mountKey,
    queryFn: skipToken,
    initialData: () => restoreMounts(mountKey),
  })
  const retrying = useRef(false)
  const [mountBusy, setMountBusy] = useState(false)

  const boardQuery = useQuery({
    retry: false,
    queryKey: canvasQueryKeys.board(boardId),
    queryFn: async ({ signal }) => {
      const board = await getCanvasBoard(boardId, signal)
      if (!boardId.startsWith('topic:')) return board
      if (board.nodes.length > 0) {
        hydratedAttempted.add(boardId)
        return board
      }
      if (readOnly || hydratedAttempted.has(boardId)) return board
      const topicId = boardId.slice('topic:'.length).trim()
      if (!topicId) return board

      hydratedAttempted.add(boardId)
      setIsHydrating(true)
      try {
        const res = await hydrateTopicCanvasBoard(boardId, { topic_id: topicId, locale })
        void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })
        if (res.created_count > 0) {
          const cachedTopics = qc.getQueryData<{ items?: TopicDTO[] }>(topicsQueryKeys.all)?.items
          const resolvedName =
            cachedTopics?.find((tp) => tp.id === topicId)?.name || options?.topicName || topicId
          pushToast({
            tone: 'success',
            title: st('canvas.boardHydratedToast', {
              name: resolvedName,
              count: res.created_count,
            }),
          })
        }
        return {
          board_id: res.board_id || boardId,
          nodes: res.nodes,
          edges: res.edges,
        }
      } catch (err) {
        hydratedAttempted.delete(boardId)
        throw err
      } finally {
        setIsHydrating(false)
      }
    },
  })

  const serverRev = boardQuery.dataUpdatedAt
  const serverNodes = useMemo(() => boardQuery.data?.nodes ?? [], [boardQuery.data?.nodes])
  const serverEdges = useMemo(() => boardQuery.data?.edges ?? [], [boardQuery.data?.edges])

  const nodes = localNodesState && localNodesState.rev === serverRev ? localNodesState.items : serverNodes
  const edges = localEdgesState && localEdgesState.rev === serverRev ? localEdgesState.items : serverEdges

  useEffect(
    () => () => {
      if (layoutTimerRef.current) clearTimeout(layoutTimerRef.current)
    },
    [],
  )

  const invalidateBoard = useCallback(() => {
    void qc.invalidateQueries({ queryKey: canvasQueryKeys.board(boardId) })
    void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })
  }, [boardId, qc])

  const recordUndo = useCallback((entry: HistoryEntry) => {
    setHistoryPast((prev) => [...prev.slice(-24), entry])
    setHistoryFuture([])
    // Every reversible canvas action lands in the shared undo store (#34/#3), not a private stack.
    dispatchRegisterUndo({
      label: entry.label,
      scope: 'canvas',
      undo: entry.undo,
      redo: entry.redo,
    })
  }, [])

  const applyLocalNodes = useCallback(
    (updater: (prev: CanvasNodeDTO[]) => CanvasNodeDTO[]) => {
      setLocalNodesState((prev) => ({
        rev: serverRev,
        items: updater(prev && prev.rev === serverRev ? prev.items : serverNodes),
      }))
    },
    [serverNodes, serverRev],
  )

  const applyLocalEdges = useCallback(
    (updater: (prev: CanvasEdgeDTO[]) => CanvasEdgeDTO[]) => {
      setLocalEdgesState((prev) => ({
        rev: serverRev,
        items: updater(prev && prev.rev === serverRev ? prev.items : serverEdges),
      }))
    },
    [serverEdges, serverRev],
  )

  const persistBatchLayout = useCallback(
    (items: BatchLayoutItem[], immediate = false): Promise<boolean> => {
      if (readOnly || items.length === 0) return Promise.resolve(false)
      if (layoutTimerRef.current) clearTimeout(layoutTimerRef.current)
      const flush = async (): Promise<boolean> => {
        try {
          await batchLayoutCanvasNodes({ board_id: boardId, items })
          invalidateBoard()
          return true
        } catch {
          pushToast({ tone: 'error', title: translate('common.actionFailed') })
          return false
        }
      }
      if (immediate) {
        return flush()
      } else {
        layoutTimerRef.current = setTimeout(() => {
          layoutTimerRef.current = null
          void flush()
        }, 240)
        return Promise.resolve(true)
      }
    },
    [boardId, invalidateBoard, pushToast, readOnly],
  )

  const commitGeometryMove = useCallback(
    async (before: BatchLayoutItem[], after: BatchLayoutItem[], label?: string): Promise<boolean> => {
      if (!(await persistBatchLayout(after, true))) return false
      const movedFrame =
        before.length > 1 && nodes.some((n) => n.kind === 'frame' && after.some((a) => a.id === n.id))
      recordUndo({
        label: label ?? (movedFrame ? spt('frameMoveUndo') : st('canvas.undoMove')),
        undo: async () => {
          applyLocalNodes((prev) =>
            prev.map((n) => {
              const hit = before.find((b) => b.id === n.id)
              return hit ? { ...n, ...hit } : n
            }),
          )
          await batchLayoutCanvasNodes({ board_id: boardId, items: before })
          invalidateBoard()
        },
        redo: async () => {
          applyLocalNodes((prev) =>
            prev.map((n) => {
              const hit = after.find((a) => a.id === n.id)
              return hit ? { ...n, ...hit } : n
            }),
          )
          await batchLayoutCanvasNodes({ board_id: boardId, items: after })
          invalidateBoard()
        },
      })
      return true
    },
    [applyLocalNodes, boardId, invalidateBoard, nodes, persistBatchLayout, recordUndo, spt, st],
  )

  const addNode = useCallback(
    async (req: CreateCanvasNodeRequest) => {
      if (readOnly) return null
      try {
        const created = await createCanvasNode({ board_id: boardId, ...req })
        applyLocalNodes((prev) => [...prev, created])
        invalidateBoard()
        let activeId = created.id
        recordUndo({
          label: st('canvas.undoCreate'),
          undo: async () => {
            await deleteCanvasNode(activeId)
            applyLocalNodes((prev) => prev.filter((n) => n.id !== activeId))
            invalidateBoard()
          },
          redo: async () => {
            const recreated = await createCanvasNode({ board_id: boardId, ...req })
            activeId = recreated.id
            applyLocalNodes((prev) => [...prev, recreated])
            invalidateBoard()
          },
        })
        return created
      } catch {
        pushToast({ tone: 'error', title: translate('common.actionFailed') })
        return null
      }
    },
    [applyLocalNodes, boardId, invalidateBoard, pushToast, readOnly, recordUndo, st],
  )

  const addTaskNodeAt = useCallback(
    async (x: number, y: number): Promise<{ task: TaskDTO; node: CanvasNodeDTO } | null> => {
      if (readOnly) return null
      try {
        const key = pendingMountKey(qc, boardId)
        const task = await createTask({
          title: st('canvas.defaultTaskTitle'),
          status: 'todo',
          priority: 'p2',
          assignee_kind: 'user',
        })
        void qc.invalidateQueries({ queryKey: tasksQueryKeys.all })
        const request: TaskMount = {
          board_id: boardId,
          kind: 'task',
          ref_id: task.id,
          title: task.title,
          x,
          y,
          w: 268,
          h: 146,
        }
        const node = await addNode(request)
        if (!node) {
          rememberTaskMount(qc, request, key)
          return null
        }
        return { task, node }
      } catch {
        pushToast({ tone: 'error', title: translate('common.actionFailed') })
        return null
      }
    },
    [addNode, boardId, pushToast, qc, readOnly, st],
  )

  const mountAssetNodeAt = useCallback(
    async (asset: AssetDTO, x: number, y: number) => {
      const place = placeFor(asset)
      await addNode({ kind: 'asset', ref_id: asset.id, title: asset.title || asset.id, body_md: asset.summary || asset.excerpt || '', x, y, ...place })
      return place
    },
    [addNode],
  )

  const patchNode = useCallback(
    async (node: CanvasNodeDTO, patch: Parameters<typeof updateCanvasNode>[1]) => {
      if (readOnly) return false
      applyLocalNodes((prev) => prev.map((n) => (n.id === node.id ? { ...n, ...patch } : n)))
      try {
        const updated = await updateCanvasNode(node.id, patch)
        applyLocalNodes((prev) => prev.map((n) => (n.id === node.id ? updated : n)))
        invalidateBoard()
        return true
      } catch {
        pushToast({ tone: 'error', title: translate('common.actionFailed') })
        invalidateBoard()
        return false
      }
    },
    [applyLocalNodes, invalidateBoard, pushToast, readOnly],
  )

  const duplicateNode = useCallback(
    async (node: CanvasNodeDTO): Promise<boolean> => {
      const created = await addNode({
        kind: node.kind,
        ref_id: node.ref_id,
        title: node.title,
        body_md: node.body_md,
        x: node.x + 32,
        y: node.y + 32,
        w: node.w,
        h: node.h,
        color: node.color,
        collapsed: node.collapsed,
        meta: ownMeta(node),
      })
      if (!created) return false
      pushToast({ tone: 'success', title: st('canvas.nodeDuplicatedToast') })
      return true
    },
    [addNode, pushToast, st],
  )

  /** Folds a card to its name. A group takes along what lies on it, and gives it back when it is unfolded. */
  const foldNode = useCallback(
    (node: CanvasNodeDTO) => {
      const collapsed = !node.collapsed
      if (node.kind !== 'frame') return void patchNode(node, { collapsed })
      const inside = collapsed ? nodes.filter((other) => frameOwnership(nodes).get(other.id)?.id === node.id).map((other) => other.id) : []
      void patchNode(node, { collapsed, meta: { ...node.meta, inside } })
    },
    [nodes, patchNode],
  )

  const removeNode = useCallback(
    async (node: CanvasNodeDTO) => {
      if (readOnly) return
      applyLocalNodes((prev) => prev.filter((n) => n.id !== node.id))
      applyLocalEdges((prev) =>
        prev.filter((e) => e.source_node_id !== node.id && e.target_node_id !== node.id),
      )
      try {
        await deleteCanvasNode(node.id)
        invalidateBoard()
        pushToast({ tone: 'info', title: st('canvas.nodeDeletedToast') })
        let restoredId = ''
        recordUndo({
          label: st('canvas.undoDelete'),
          undo: async () => {
            const recreated = await createCanvasNode({
              board_id: boardId,
              kind: node.kind,
              ref_id: node.ref_id,
              title: node.title,
              body_md: node.body_md,
              x: node.x,
              y: node.y,
              w: node.w,
              h: node.h,
              color: node.color,
              collapsed: node.collapsed,
              z_index: node.z_index,
              meta: ownMeta(node),
            })
            restoredId = recreated.id
            invalidateBoard()
          },
          redo: async () => {
            if (restoredId) {
              await deleteCanvasNode(restoredId)
              invalidateBoard()
            }
          },
        })
      } catch {
        pushToast({ tone: 'error', title: translate('common.actionFailed') })
        invalidateBoard()
      }
    },
    [applyLocalEdges, applyLocalNodes, boardId, invalidateBoard, pushToast, readOnly, recordUndo, st],
  )

  const addEdge = useCallback(
    async (sourceId: string, targetId: string) => {
      if (readOnly || !sourceId || !targetId || sourceId === targetId) return
      const exists = edges.some(
        (e) => e.source_node_id === sourceId && e.target_node_id === targetId,
      )
      if (exists) return
      try {
        const created = await createCanvasEdge({
          board_id: boardId,
          source_node_id: sourceId,
          target_node_id: targetId,
          style: 'solid',
        })
        applyLocalEdges((prev) => [...prev, created])
        invalidateBoard()
        pushToast({ tone: 'success', title: st('canvas.edgeAddedToast') })
        let edgeId = created.id
        recordUndo({
          label: st('canvas.undoEdge'),
          undo: async () => {
            await deleteCanvasEdge(edgeId)
            invalidateBoard()
          },
          redo: async () => {
            const next = await createCanvasEdge({
              board_id: boardId,
              source_node_id: sourceId,
              target_node_id: targetId,
              style: 'solid',
            })
            edgeId = next.id
            invalidateBoard()
          },
        })
      } catch {
        pushToast({ tone: 'error', title: translate('common.actionFailed') })
      }
    },
    [applyLocalEdges, boardId, edges, invalidateBoard, pushToast, readOnly, recordUndo, st],
  )

  /** Undoable edge deletion (#34): click selects, Delete removes, toast offers ⌘Z. */
  const removeEdge = useCallback(
    async (edge: CanvasEdgeDTO, options?: { silent?: boolean }) => {
      if (readOnly) return
      applyLocalEdges((prev) => prev.filter((e) => e.id !== edge.id))
      try {
        await deleteCanvasEdge(edge.id)
        invalidateBoard()
        if (!options?.silent) {
          pushToast({ tone: 'info', title: spt('edgeRemovedToast'), description: spt('undoHint') })
        }
        let edgeId = edge.id
        recordUndo({
          label: spt('undoDeleteEdge'),
          undo: async () => {
            const recreated = await createCanvasEdge({
              board_id: boardId,
              source_node_id: edge.source_node_id,
              target_node_id: edge.target_node_id,
              label: edge.label,
              style: edge.style,
              color: edge.color,
            })
            edgeId = recreated.id
            applyLocalEdges((prev) => [...prev, recreated])
            invalidateBoard()
          },
          redo: async () => {
            await deleteCanvasEdge(edgeId)
            applyLocalEdges((prev) => prev.filter((e) => e.id !== edgeId))
            invalidateBoard()
          },
        })
      } catch {
        pushToast({ tone: 'error', title: translate('common.actionFailed') })
        invalidateBoard()
      }
    },
    [applyLocalEdges, boardId, invalidateBoard, pushToast, readOnly, recordUndo, spt],
  )

  /** Delete / Backspace on the current selection (#34): one undo entry restores every card. */
  const removeNodes = useCallback(
    async (targets: readonly CanvasNodeDTO[]): Promise<boolean> => {
      if (readOnly || targets.length === 0) return false
      const ids = new Set(targets.map((n) => n.id))
      applyLocalNodes((prev) => prev.filter((n) => !ids.has(n.id)))
      applyLocalEdges((prev) =>
        prev.filter((e) => !ids.has(e.source_node_id) && !ids.has(e.target_node_id)),
      )
      const removedEdges = edges.filter(
        (e) => ids.has(e.source_node_id) || ids.has(e.target_node_id),
      )
      try {
        await Promise.all(targets.map((n) => deleteCanvasNode(n.id)))
        invalidateBoard()
        if (targets.length > 1) {
          pushToast({
            tone: 'info',
            title: spt('nodesRemovedToast', { count: targets.length }),
            description: spt('undoHint'),
          })
        } else {
          pushToast({ tone: 'info', title: st('canvas.nodeDeletedToast') })
        }
        const restored = new Map<string, string>()
        recordUndo({
          label: targets.length > 1 ? spt('undoDeleteSelected') : st('canvas.undoDelete'),
          undo: async () => {
            for (const n of targets) {
              const recreated = await createCanvasNode({
                board_id: boardId,
                kind: n.kind,
                ref_id: n.ref_id,
                title: n.title,
                body_md: n.body_md,
                x: n.x,
                y: n.y,
                w: n.w,
                h: n.h,
                color: n.color,
                collapsed: n.collapsed,
                z_index: n.z_index,
                meta: ownMeta(n),
              })
              restored.set(n.id, recreated.id)
              applyLocalNodes((prev) => [...prev, recreated])
            }
            for (const e of removedEdges) {
              const src = restored.get(e.source_node_id) ?? e.source_node_id
              const dst = restored.get(e.target_node_id) ?? e.target_node_id
              const recreated = await createCanvasEdge({
                board_id: boardId,
                source_node_id: src,
                target_node_id: dst,
                label: e.label,
                style: e.style,
                color: e.color,
              })
              applyLocalEdges((prev) => [...prev, recreated])
            }
            invalidateBoard()
          },
          redo: async () => {
            await Promise.all([...restored.values()].map((id) => deleteCanvasNode(id)))
            applyLocalNodes((prev) => prev.filter((n) => !restored.has(n.id)))
            restored.clear()
            invalidateBoard()
          },
        })
        return true
      } catch {
        pushToast({ tone: 'error', title: translate('common.actionFailed') })
        invalidateBoard()
        return false
      }
    },
    [applyLocalEdges, applyLocalNodes, boardId, edges, invalidateBoard, pushToast, readOnly, recordUndo, spt, st],
  )

  const runAutoLayout = useCallback(
    async (onAfterLayout?: (nextNodes: CanvasNodeDTO[]) => void) => {
      if (readOnly || nodes.length === 0 || isAutoLayouting) return
      const before: BatchLayoutItem[] = nodes.map((n) => ({
        id: n.id,
        x: n.x,
        y: n.y,
        w: n.w,
        h: n.h,
        z_index: n.z_index,
        collapsed: n.collapsed,
      }))
      setIsAutoLayouting(true)
      try {
        const res = await autoLayoutCanvasBoard(boardId)
        const nextNodes = res.nodes
        const nextEdges = res.edges
        qc.setQueryData(canvasQueryKeys.board(boardId), {
          board_id: res.board_id || boardId,
          nodes: nextNodes,
          edges: nextEdges,
        })
        setLocalNodesState(null)
        setLocalEdgesState(null)
        onAfterLayout?.(nextNodes)

        const after: BatchLayoutItem[] = nextNodes.map((n) => ({
          id: n.id,
          x: n.x,
          y: n.y,
          w: n.w,
          h: n.h,
          z_index: n.z_index,
          collapsed: n.collapsed,
        }))

        recordUndo({
          label: st('canvas.undoAutoLayout'),
          undo: async () => {
            applyLocalNodes((prev) =>
              prev.map((n) => {
                const hit = before.find((b) => b.id === n.id)
                return hit ? { ...n, ...hit } : n
              }),
            )
            await batchLayoutCanvasNodes({ board_id: boardId, items: before })
            invalidateBoard()
          },
          redo: async () => {
            applyLocalNodes((prev) =>
              prev.map((n) => {
                const hit = after.find((a) => a.id === n.id)
                return hit ? { ...n, ...hit } : n
              }),
            )
            await batchLayoutCanvasNodes({ board_id: boardId, items: after })
            invalidateBoard()
          },
        })

        void qc.invalidateQueries({ queryKey: canvasQueryKeys.boards })
        pushToast({
          tone: 'success',
          title: st('canvas.autoLayoutToast', { count: res.updated || nextNodes.length }),
        })
      } catch {
        pushToast({ tone: 'error', title: translate('common.actionFailed') })
      } finally {
        setIsAutoLayouting(false)
      }
    },
    [
      applyLocalNodes,
      boardId,
      invalidateBoard,
      isAutoLayouting,
      nodes,
      pushToast,
      qc,
      readOnly,
      recordUndo,
      st,
    ],
  )

  const runLocalUndo = useCallback(async () => {
    const entry = historyPast[historyPast.length - 1]
    if (!entry) return
    setHistoryPast((prev) => prev.slice(0, -1))
    setHistoryFuture((prev) => [entry, ...prev])
    await entry.undo()
  }, [historyPast])

  const runLocalRedo = useCallback(async () => {
    const entry = historyFuture[0]
    if (!entry) return
    setHistoryFuture((prev) => prev.slice(1))
    setHistoryPast((prev) => [...prev, entry])
    await entry.redo()
  }, [historyFuture])

  return {
    isLoading: boardQuery.isLoading,
    loadFailed: boardQuery.isError,
    reload: boardQuery.refetch,
    pendingMounts,
    mountBusy,
    retryMount: async (request: TaskMount) => {
      if (readOnly || retrying.current || request.board_id !== boardId) return
      if (mountKey[2] !== pendingMountKey(qc, boardId)[2]) return
      retrying.current = true
      setMountBusy(true)
      try {
        await retryTaskMount(qc, request, addNode)
        invalidateBoard()
      } catch {
        pushToast({ tone: 'error', title: translate('common.actionFailed') })
      } finally {
        retrying.current = false
        setMountBusy(false)
      }
    },
    isHydrating,
    isAutoLayouting,
    nodes,
    edges,
    applyLocalNodes,
    commitGeometryMove,
    addNode,
    addTaskNodeAt,
    mountAssetNodeAt,
    patchNode,
    duplicateNode,
    foldNode,
    removeNode,
    removeNodes,
    addEdge,
    removeEdge,
    runAutoLayout,
    canUndo: historyPast.length > 0,
    canRedo: historyFuture.length > 0,
    runLocalUndo,
    runLocalRedo,
  }
}
