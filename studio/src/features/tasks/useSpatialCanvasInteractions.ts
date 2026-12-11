import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import type { BatchLayoutItem, CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { DraftConnectionState } from './CanvasEdgesLayer'
import {
  clampCanvasZoom,
  computeFitViewport,
  rectIntersectsNode,
  screenToWorld,
  snapCoord,
  withFrameChildren,
  type CanvasRect,
  type CanvasViewport,
} from './canvasHelpers'
import { computeSmartGuides, type GuideLine } from './smartGuides'

type DragInteraction =
  | { kind: 'pan'; startClientX: number; startClientY: number; startX: number; startY: number }
  | {
      kind: 'move'
      startClientX: number
      startClientY: number
      initial: Array<{ id: string; x: number; y: number }>
      moved: boolean
    }
  | {
      kind: 'resize'
      nodeId: string
      startClientX: number
      startClientY: number
      startW: number
      startH: number
      moved: boolean
    }
  | { kind: 'marquee'; startWorldX: number; startWorldY: number }
  | { kind: 'connect'; sourceId: string; startX: number; startY: number }

export interface UseSpatialInteractionsOptions {
  stageRef: RefObject<HTMLDivElement | null>
  nodes: readonly CanvasNodeDTO[]
  nodesById: Map<string, CanvasNodeDTO>
  focusNodeId?: string | null
  readOnly: boolean
  snapToGrid: boolean
  applyLocalNodes: (updater: (prev: CanvasNodeDTO[]) => CanvasNodeDTO[]) => void
  commitGeometryMove: (before: BatchLayoutItem[], after: BatchLayoutItem[]) => void
  addEdge: (sourceId: string, targetId: string) => Promise<void>
}

export function useSpatialCanvasInteractions({
  stageRef,
  nodes,
  nodesById,
  focusNodeId = null,
  readOnly,
  snapToGrid,
  applyLocalNodes,
  commitGeometryMove,
  addEdge,
}: UseSpatialInteractionsOptions) {
  const [stageSize, setStageSize] = useState({ w: 960, h: 640 })
  const [viewport, setViewport] = useState<CanvasViewport>({ x: 64, y: 48, zoom: 1 })
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)
  const [spacePressed, setSpacePressed] = useState(false)
  const [marquee, setMarquee] = useState<CanvasRect | null>(null)
  const [draftConnect, setDraftConnect] = useState<DraftConnectionState | null>(null)
  const [guides, setGuides] = useState<GuideLine[]>([])

  const dragRef = useRef<DragInteraction | null>(null)
  const didInitialFitRef = useRef(false)
  const focusedRef = useRef<string | null>(null)

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const sync = () => setStageSize({ w: el.clientWidth || 960, h: el.clientHeight || 640 })
    sync()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [stageRef])

  const fitNodes = useCallback(
    (targetNodes: readonly CanvasNodeDTO[]) => {
      const el = stageRef.current
      const w = el?.clientWidth || stageSize.w
      const h = el?.clientHeight || stageSize.h
      setViewport(computeFitViewport(targetNodes, w, h))
    },
    [stageRef, stageSize.h, stageSize.w],
  )

  const fitView = useCallback(() => {
    fitNodes(nodes)
  }, [fitNodes, nodes])

  const panToNode = useCallback(
    (target: CanvasNodeDTO) => {
      const el = stageRef.current
      const w = el?.clientWidth || stageSize.w
      const h = el?.clientHeight || stageSize.h
      const cx = target.x + (target.w || 260) / 2
      const cy = target.y + (target.h || 150) / 2
      setSelectedIds(new Set([target.id]))
      setViewport((prev) => {
        const nextZoom = prev.zoom < 0.75 ? 1 : prev.zoom
        return {
          zoom: nextZoom,
          x: Math.round(w / 2 - cx * nextZoom),
          y: Math.round(h / 2 - cy * nextZoom),
        }
      })
    },
    [stageRef, stageSize.h, stageSize.w],
  )

  useEffect(() => {
    if (!focusNodeId || nodes.length === 0) return
    if (focusedRef.current === focusNodeId) return
    const target = nodes.find((n) => n.id === focusNodeId || n.ref_id === focusNodeId)
    if (!target) {
      if (!didInitialFitRef.current) {
        didInitialFitRef.current = true
        fitView()
      }
      return
    }
    focusedRef.current = focusNodeId
    didInitialFitRef.current = true
    const raf = requestAnimationFrame(() => {
      const el = stageRef.current
      const w = el?.clientWidth || stageSize.w
      const h = el?.clientHeight || stageSize.h
      const cx = target.x + (target.w || 260) / 2
      const cy = target.y + (target.h || 150) / 2
      setSelectedIds(new Set([target.id]))
      setViewport({ zoom: 1, x: Math.round(w / 2 - cx), y: Math.round(h / 2 - cy) })
    })
    return () => cancelAnimationFrame(raf)
  }, [fitView, focusNodeId, nodes, stageRef, stageSize.h, stageSize.w])

  useEffect(() => {
    if (!didInitialFitRef.current && !focusNodeId && nodes.length > 0) {
      didInitialFitRef.current = true
      fitView()
    }
  }, [fitView, focusNodeId, nodes.length])

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const cx = e.clientX - rect.left
      const cy = e.clientY - rect.top
      setViewport((prev) => {
        const nextZoom = clampCanvasZoom(prev.zoom * (e.deltaY < 0 ? 1.1 : 0.91))
        const ratio = nextZoom / prev.zoom
        return {
          zoom: nextZoom,
          x: Math.round(cx - (cx - prev.x) * ratio),
          y: Math.round(cy - (cy - prev.y) * ratio),
        }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [stageRef])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'Space' &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        setSpacePressed(true)
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [])

  /** Pointer capture + pointercancel (#33): dragging out of the window never strands the drag. */
  const finishDrag = useCallback(() => {
    const drag = dragRef.current
    dragRef.current = null
    setMarquee(null)
    setGuides([])
    if (!drag) return null
    return drag
  }, [])

  const capturePointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const releasePointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const getCenterWorld = useCallback(() => {
    return {
      x: snapCoord((stageSize.w / 2 - viewport.x) / viewport.zoom - 130, snapToGrid),
      y: snapCoord((stageSize.h / 2 - viewport.y) / viewport.zoom - 75, snapToGrid),
    }
  }, [snapToGrid, stageSize.h, stageSize.w, viewport.x, viewport.y, viewport.zoom])

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button === 2) return
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect) return
    setSelectedEdgeId(null)
    if (e.shiftKey && !spacePressed && e.button === 0) {
      const world = screenToWorld(e.clientX, e.clientY, rect, viewport)
      dragRef.current = { kind: 'marquee', startWorldX: world.x, startWorldY: world.y }
      setMarquee({ x: world.x, y: world.y, w: 0, h: 0 })
      capturePointer(e)
      return
    }
    setSelectedIds(new Set())
    dragRef.current = {
      kind: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: viewport.x,
      startY: viewport.y,
    }
    capturePointer(e)
  }

  const handleNodePointerDown = (node: CanvasNodeDTO, e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || spacePressed) return
    e.stopPropagation()
    setSelectedEdgeId(null)
    const nextSel = new Set(e.shiftKey ? selectedIds : selectedIds.has(node.id) ? selectedIds : [])
    if (e.shiftKey && selectedIds.has(node.id)) {
      nextSel.delete(node.id)
      setSelectedIds(nextSel)
      return
    }
    nextSel.add(node.id)
    setSelectedIds(nextSel)
    if (readOnly) return

    // Frames carry their contained children (#34): one undo restores every position.
    const initial = withFrameChildren(nodes, nextSel)
    dragRef.current = {
      kind: 'move',
      startClientX: e.clientX,
      startClientY: e.clientY,
      initial,
      moved: false,
    }
  }

  const handleStartResize = (node: CanvasNodeDTO, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (readOnly) return
    e.stopPropagation()
    dragRef.current = {
      kind: 'resize',
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startW: node.w || 260,
      startH: node.h || 150,
      moved: false,
    }
  }

  const handleStartConnect = (
    node: CanvasNodeDTO,
    portWorldX: number,
    portWorldY: number,
    e: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (readOnly) return
    e.stopPropagation()
    dragRef.current = { kind: 'connect', sourceId: node.id, startX: portWorldX, startY: portWorldY }
    setDraftConnect({
      sourceId: node.id,
      startX: portWorldX,
      startY: portWorldY,
      currentX: portWorldX,
      currentY: portWorldY,
    })
  }

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    if (drag.kind === 'pan') {
      setViewport((prev) => ({
        ...prev,
        x: Math.round(drag.startX + (e.clientX - drag.startClientX)),
        y: Math.round(drag.startY + (e.clientY - drag.startClientY)),
      }))
    } else if (drag.kind === 'move') {
      const rawDx = (e.clientX - drag.startClientX) / viewport.zoom
      const rawDy = (e.clientY - drag.startClientY) / viewport.zoom
      if (Math.abs(rawDx) > 2 || Math.abs(rawDy) > 2) drag.moved = true
      if (!drag.moved) return
      const movingIds = new Set(drag.initial.map((i) => i.id))
      const moving = nodes.filter((n) => movingIds.has(n.id))
      const snap = computeSmartGuides(moving, nodes, rawDx, rawDy, viewport.zoom)
      const dx = rawDx + snap.dx
      const dy = rawDy + snap.dy
      setGuides(snap.guides)
      const initialMap = new Map(drag.initial.map((item) => [item.id, item]))
      applyLocalNodes((prev) =>
        prev.map((n) => {
          const orig = initialMap.get(n.id)
          if (!orig) return n
          return {
            ...n,
            x: snapCoord(orig.x + dx, snapToGrid),
            y: snapCoord(orig.y + dy, snapToGrid),
          }
        }),
      )
    } else if (drag.kind === 'resize') {
      const dx = (e.clientX - drag.startClientX) / viewport.zoom
      const dy = (e.clientY - drag.startClientY) / viewport.zoom
      drag.moved = true
      const nextW = Math.max(180, snapCoord(drag.startW + dx, snapToGrid))
      const nextH = Math.max(100, snapCoord(drag.startH + dy, snapToGrid))
      applyLocalNodes((prev) =>
        prev.map((n) => (n.id === drag.nodeId ? { ...n, w: nextW, h: nextH } : n)),
      )
    } else if (drag.kind === 'marquee') {
      const rect = stageRef.current?.getBoundingClientRect()
      if (!rect) return
      const cur = screenToWorld(e.clientX, e.clientY, rect, viewport)
      const box: CanvasRect = {
        x: Math.min(drag.startWorldX, cur.x),
        y: Math.min(drag.startWorldY, cur.y),
        w: Math.abs(cur.x - drag.startWorldX),
        h: Math.abs(cur.y - drag.startWorldY),
      }
      setMarquee(box)
      setSelectedIds(new Set(nodes.filter((n) => rectIntersectsNode(box, n)).map((n) => n.id)))
    } else if (drag.kind === 'connect') {
      const rect = stageRef.current?.getBoundingClientRect()
      if (!rect) return
      const cur = screenToWorld(e.clientX, e.clientY, rect, viewport)
      setDraftConnect({
        sourceId: drag.sourceId,
        startX: drag.startX,
        startY: drag.startY,
        currentX: cur.x,
        currentY: cur.y,
      })
    }
  }

  const commitMove = (drag: Extract<DragInteraction, { kind: 'move' }>) => {
    const before: BatchLayoutItem[] = drag.initial.map((i) => ({ id: i.id, x: i.x, y: i.y }))
    const after: BatchLayoutItem[] = drag.initial
      .map((i) => nodesById.get(i.id))
      .filter((n): n is CanvasNodeDTO => Boolean(n))
      .map((n) => ({ id: n.id, x: n.x, y: n.y }))
    commitGeometryMove(before, after)
  }

  const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    releasePointer(e)
    const drag = finishDrag()
    if (!drag) return
    if (drag.kind === 'move' && drag.moved) {
      commitMove(drag)
    } else if (drag.kind === 'resize' && drag.moved) {
      const cur = nodesById.get(drag.nodeId)
      if (cur) {
        commitGeometryMove(
          [{ id: drag.nodeId, w: drag.startW, h: drag.startH }],
          [{ id: cur.id, w: cur.w, h: cur.h }],
        )
      }
    } else if (drag.kind === 'connect') {
      setDraftConnect(null)
    }
  }

  /** `pointercancel` (window blur, touch scroll takeover): commit what moved, drop the rest. */
  const handleStagePointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    releasePointer(e)
    const drag = finishDrag()
    if (!drag) return
    if (drag.kind === 'move' && drag.moved) commitMove(drag)
    else if (drag.kind === 'connect') setDraftConnect(null)
  }

  const handleFinishConnect = (targetNodeId: string) => {
    if (!draftConnect) return
    void addEdge(draftConnect.sourceId, targetNodeId)
    setDraftConnect(null)
    dragRef.current = null
  }

  return {
    stageSize,
    viewport,
    setViewport,
    selectedIds,
    setSelectedIds,
    selectedEdgeId,
    setSelectedEdgeId,
    spacePressed,
    marquee,
    draftConnect,
    guides,
    fitView,
    fitNodes,
    panToNode,
    getCenterWorld,
    handleStagePointerDown,
    handleNodePointerDown,
    handleStartResize,
    handleStartConnect,
    handleFinishConnect,
    handleStagePointerMove,
    handleStagePointerUp,
    handleStagePointerCancel,
  }
}
