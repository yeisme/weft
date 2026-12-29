import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO } from '../../api/types.gen'
import { CANVAS_FOCUS_NODE_EVENT } from '../ai/canvasNoteHelper'
import type { M13SpatialCopyKey } from '../../i18n/m13SpatialCopy'
import { buildCanvasEntityPayload, stageCanvasEntityToRightDrawer } from './canvasEntityPayload'
import {
  canvasKindLabelKey,
  screenToWorld,
  snapCoord,
  type CanvasViewport,
} from './canvasHelpers'
import type { CanvasSearchEntry } from './CanvasSearchOverlay'

const STAGE_DBLCLICK_BLOCK_SELECTOR =
  '[data-node-kind], [data-testid="canvas-toolbar"], [data-testid="canvas-minimap"], [data-testid="canvas-search-overlay"], [data-testid="canvas-context-menu"], button, input, textarea'

export interface UseSpatialCanvasExtrasOptions {
  boardId: string
  stageRef: RefObject<HTMLDivElement | null>
  nodes: readonly CanvasNodeDTO[]
  viewport: CanvasViewport
  snapToGrid: boolean
  readOnly: boolean
  tasksById: ReadonlyMap<string, TaskDTO>
  topicsById: ReadonlyMap<string, TopicDTO>
  assetsById: ReadonlyMap<string, AssetDTO>
  digestsById: ReadonlyMap<string, ResearchDigestDTO>
  st: (key: M13SpatialCopyKey, params?: Record<string, string | number>) => string
  getCenterWorld: () => { x: number; y: number }
  fitNodes: (targetNodes: readonly CanvasNodeDTO[]) => void
  panToNode: (node: CanvasNodeDTO) => void
  runAutoLayout: (onAfterLayout?: (nextNodes: CanvasNodeDTO[]) => void) => Promise<void>
  createNoteAt: (x: number, y: number, focusAfter?: boolean) => Promise<CanvasNodeDTO | null>
  onOpenTask: (task: TaskDTO) => void
  onOpenAsset: (assetId: string) => void
  onOpenTopic: (topicId: string) => void
  onOpenPrototype: (prototypeId: string, screenId?: string) => void
}

export function useSpatialCanvasExtras({
  boardId,
  stageRef,
  nodes,
  viewport,
  snapToGrid,
  readOnly,
  tasksById,
  topicsById,
  assetsById,
  digestsById,
  st,
  getCenterWorld,
  fitNodes,
  panToNode,
  runAutoLayout,
  createNoteAt,
  onOpenTask,
  onOpenAsset,
  onOpenTopic,
  onOpenPrototype,
}: UseSpatialCanvasExtrasOptions) {
  const animTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchHighlightId, setSearchHighlightId] = useState<string | null>(null)
  const [animateLayout, setAnimateLayout] = useState(false)

  useEffect(
    () => () => {
      if (animTimerRef.current) clearTimeout(animTimerRef.current)
    },
    [],
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        if (document.querySelector('[role="dialog"]')) return
        e.preventDefault()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const onFocusNode = (e: Event) => {
      const detail = (e as CustomEvent<{ boardId?: string; node?: CanvasNodeDTO }>).detail
      if (!detail?.node || (detail.boardId && detail.boardId !== boardId)) return
      const nextNodes = nodes.some((n) => n.id === detail.node!.id)
        ? nodes
        : [...nodes, detail.node]
      fitNodes(nextNodes)
      setSearchHighlightId(detail.node.id)
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        setSearchHighlightId((curr) => (curr === detail.node?.id ? null : curr))
        timer = null
      }, 2600)
    }
    window.addEventListener(CANVAS_FOCUS_NODE_EVENT, onFocusNode)
    return () => {
      window.removeEventListener(CANVAS_FOCUS_NODE_EVENT, onFocusNode)
      if (timer) clearTimeout(timer)
    }
  }, [boardId, fitNodes, nodes])

  const searchEntries = useMemo<CanvasSearchEntry[]>(
    () =>
      nodes.map((node) => {
        const lt = node.kind === 'task' && node.ref_id ? tasksById.get(node.ref_id) : undefined
        const la = node.kind === 'asset' && node.ref_id ? assetsById.get(node.ref_id) : undefined
        const ltp = node.kind === 'topic' && node.ref_id ? topicsById.get(node.ref_id) : undefined
        const ld = node.kind === 'digest' && node.ref_id ? digestsById.get(node.ref_id) : undefined
        return {
          node,
          title: lt?.title || la?.title || ltp?.name || ld?.title || node.title || '',
          body:
            lt?.description_md ||
            la?.summary ||
            la?.excerpt ||
            ltp?.description ||
            ld?.summary_md ||
            node.body_md ||
            '',
          kindLabel: st(canvasKindLabelKey(node.kind)),
        }
      }),
    [assetsById, digestsById, nodes, st, tasksById, topicsById],
  )

  const handleStageDoubleClick = useCallback(
    (e: ReactMouseEvent<HTMLDivElement>) => {
      if (readOnly) return
      const target = e.target as HTMLElement | null
      if (target?.closest(STAGE_DBLCLICK_BLOCK_SELECTOR)) return
      const rect = stageRef.current?.getBoundingClientRect()
      const world = rect ? screenToWorld(e.clientX, e.clientY, rect, viewport) : getCenterWorld()
      void createNoteAt(snapCoord(world.x, snapToGrid), snapCoord(world.y, snapToGrid), true)
    },
    [createNoteAt, getCenterWorld, readOnly, snapToGrid, stageRef, viewport],
  )

  const handleAutoLayout = useCallback(() => {
    void runAutoLayout((nextNodes) => {
      setAnimateLayout(true)
      fitNodes(nextNodes)
      if (animTimerRef.current) clearTimeout(animTimerRef.current)
      animTimerRef.current = setTimeout(() => {
        setAnimateLayout(false)
        animTimerRef.current = null
      }, 240)
    })
  }, [fitNodes, runAutoLayout])

  const handleFocusSearchMatch = useCallback(
    (matched: CanvasNodeDTO | null) => {
      setSearchHighlightId(matched?.id ?? null)
      if (matched) panToNode(matched)
    },
    [panToNode],
  )

  const openNodeDetail = useCallback(
    (node: CanvasNodeDTO) => {
      if (node.kind === 'task' && node.ref_id) {
        const found = tasksById.get(node.ref_id)
        if (found) onOpenTask(found)
      } else if (node.kind === 'asset' && node.ref_id) {
        onOpenAsset(node.ref_id)
      } else if (node.kind === 'topic' && node.ref_id) {
        onOpenTopic(node.ref_id)
      } else if (node.kind === 'prototype' && typeof node.meta?.prototype_id === 'string') {
        onOpenPrototype(node.meta.prototype_id, typeof node.meta.screen_id === 'string' ? node.meta.screen_id : undefined)
      } else if (node.kind === 'digest' && node.ref_id) {
        const dig = digestsById.get(node.ref_id)
        if (dig?.target_kind === 'topic') onOpenTopic(dig.target_id)
        else if (dig?.target_kind === 'asset') onOpenAsset(dig.target_id)
      }
    },
    [digestsById, onOpenAsset, onOpenPrototype, onOpenTask, onOpenTopic, tasksById],
  )

  const closeSearch = useCallback(() => {
    setSearchOpen(false)
    setSearchHighlightId(null)
  }, [])

  const assetTitleMap = useMemo(() => {
    const map: Record<string, string> = {}
    for (const [id, asset] of assetsById) {
      if (asset.title) map[id] = asset.title
    }
    return map
  }, [assetsById])

  const openTaskById = useCallback(
    (taskId: string) => {
      const found = tasksById.get(taskId)
      if (found) onOpenTask(found)
    },
    [onOpenTask, tasksById],
  )

  const sendNodeToAgent = useCallback(
    (node: CanvasNodeDTO) => {
      const lt = node.kind === 'task' && node.ref_id ? tasksById.get(node.ref_id) : undefined
      const la = node.kind === 'asset' && node.ref_id ? assetsById.get(node.ref_id) : undefined
      const ltp = node.kind === 'topic' && node.ref_id ? topicsById.get(node.ref_id) : undefined
      const ld = node.kind === 'digest' && node.ref_id ? digestsById.get(node.ref_id) : undefined
      const payload = buildCanvasEntityPayload(node, lt, la, ltp, ld)
      stageCanvasEntityToRightDrawer(
        payload,
        st('canvas.sentToAgentToast', { title: payload.title }),
      )
    },
    [assetsById, digestsById, st, tasksById, topicsById],
  )

  return {
    searchOpen,
    setSearchOpen,
    searchHighlightId,
    searchEntries,
    animateLayout,
    assetTitleMap,
    openNodeDetail,
    openTaskById,
    sendNodeToAgent,
    handleStageDoubleClick,
    handleAutoLayout,
    handleFocusSearchMatch,
    closeSearch,
  }
}
