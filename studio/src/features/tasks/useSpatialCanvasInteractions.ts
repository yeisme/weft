import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import type { BatchLayoutItem, CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { DraftConnectionState } from './CanvasEdgesLayer'
import {
  CANVAS_NUDGE_STEP,
  clampCanvasZoom,
  computeFitViewport,
  rectIntersectsNode,
  screenToWorld,
  snapCoord,
  withFrameChildren,
  type CanvasRect,
  type CanvasViewport,
} from './canvasHelpers'
import { useCanvasCopyT } from './canvasCopy'
import { DEFAULT_CANVAS_VIEWPORT, loadCanvasViewport, saveCanvasViewport } from './canvasViewportStore'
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

export type CanvasInteractionMode = 'pan' | 'select'

export interface UseSpatialInteractionsOptions {
  /** Board whose pan + zoom are remembered under `weft-canvas-viewport:v1:<board>` (#6). */
  boardId: string
  stageRef: RefObject<HTMLDivElement | null>
  nodes: readonly CanvasNodeDTO[]
  nodesById: Map<string, CanvasNodeDTO>
  focusNodeId?: string | null
  readOnly: boolean
  snapToGrid: boolean
  interactionMode?: CanvasInteractionMode
  applyLocalNodes: (updater: (prev: CanvasNodeDTO[]) => CanvasNodeDTO[]) => void
  commitGeometryMove: (before: BatchLayoutItem[], after: BatchLayoutItem[], label?: string) => Promise<boolean>
  addEdge: (sourceId: string, targetId: string) => Promise<void>
}

type CapturableElement = Element & {
  setPointerCapture?: (id: number) => void
  hasPointerCapture?: (id: number) => boolean
  releasePointerCapture?: (id: number) => void
}

const WHEEL_PASSTHROUGH_SELECTOR =
  '[data-testid="canvas-search-overlay"], [data-testid="canvas-context-menu"], [data-testid="canvas-export-menu"], [data-testid="canvas-toolbar"]'

function isScrollableChild(target: EventTarget | null, boundary: HTMLElement): boolean {
  let node = target instanceof HTMLElement ? target : null
  if (node?.closest(WHEEL_PASSTHROUGH_SELECTOR)) return true
  while (node && node !== boundary) {
    if (node.tagName === 'TEXTAREA' && node.scrollHeight > node.clientHeight + 1) {
      return true
    }
    const style = typeof window !== 'undefined' ? window.getComputedStyle(node) : null
    if (style) {
      const canY =
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        node.scrollHeight > node.clientHeight + 1
      const canX =
        (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
        node.scrollWidth > node.clientWidth + 1
      if (canY || canX) return true
    }
    node = node.parentElement
  }
  return false
}

/** Drop target for a connector drag finished outside the React tree (`elementFromPoint`). */
function findNodeIdAtPoint(x: number, y: number): string | null {
  if (typeof document === 'undefined' || typeof document.elementFromPoint !== 'function') return null
  try {
    const el = document.elementFromPoint(x, y)
    if (!el) return null
    return (el.closest('[data-node-id]') as HTMLElement | null)?.dataset.nodeId ?? null
  } catch {
    return null
  }
}

export function useSpatialCanvasInteractions({
  boardId,
  stageRef,
  nodes,
  nodesById,
  focusNodeId = null,
  readOnly,
  snapToGrid,
  interactionMode = 'pan',
  applyLocalNodes,
  commitGeometryMove,
  addEdge,
}: UseSpatialInteractionsOptions) {
  const ct = useCanvasCopyT()
  const [stageSize, setStageSize] = useState({ w: 960, h: 640 })

  // Viewport memory (#6): restore this board's pan/zoom, otherwise start from the sensible default
  // and let the first node fit take over once the board data arrives.
  const [restoredViewport] = useState<CanvasViewport | null>(() => loadCanvasViewport(boardId))
  const [viewport, setViewport] = useState<CanvasViewport>(
    () => restoredViewport ?? DEFAULT_CANVAS_VIEWPORT,
  )

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)
  const [spacePressed, setSpacePressed] = useState(false)
  const [isPanning, setIsPanning] = useState(false)
  const [marquee, setMarquee] = useState<CanvasRect | null>(null)
  const [draftConnect, setDraftConnect] = useState<DraftConnectionState | null>(null)
  const [guides, setGuides] = useState<GuideLine[]>([])

  const dragRef = useRef<DragInteraction | null>(null)
  const capturedRef = useRef<{ el: CapturableElement; pointerId: number } | null>(null)
  const didInitialFitRef = useRef(restoredViewport !== null)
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

  // Persist pan + zoom per board, debounced so a wheel-zoom flurry writes one entry.
  useEffect(() => {
    if (!boardId) return
    const timer = setTimeout(() => saveCanvasViewport(boardId, viewport), 300)
    return () => clearTimeout(timer)
  }, [boardId, viewport])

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

  // Before the first picture, or the cards would jump into place.
  useLayoutEffect(() => {
    if (!didInitialFitRef.current && !focusNodeId && nodes.length > 0) {
      didInitialFitRef.current = true
      fitView()
    }
  }, [fitView, focusNodeId, nodes.length])

  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const lineScale =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? Math.max(el.clientHeight, 480) : 1
      const rawDx = e.deltaX * lineScale
      const rawDy = e.deltaY * lineScale

      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        const rect = el.getBoundingClientRect()
        const cx = e.clientX - rect.left
        const cy = e.clientY - rect.top
        const clampedDy = Math.max(-140, Math.min(140, rawDy))
        const zoomFactor = Math.exp(-clampedDy * 0.0015)
        setViewport((prev) => {
          const nextZoom = clampCanvasZoom(Number((prev.zoom * zoomFactor).toFixed(4)))
          const ratio = nextZoom / prev.zoom
          return {
            zoom: nextZoom,
            x: Math.round(cx - (cx - prev.x) * ratio),
            y: Math.round(cy - (cy - prev.y) * ratio),
          }
        })
        return
      }

      if (isScrollableChild(e.target, el)) return
      if (rawDx === 0 && rawDy === 0) return

      e.preventDefault()
      const panDx = e.shiftKey && rawDx === 0 ? rawDy : rawDx
      const panDy = e.shiftKey && rawDx === 0 ? 0 : rawDy
      setViewport((prev) => ({
        ...prev,
        x: Math.round(prev.x - panDx),
        y: Math.round(prev.y - panDy),
      }))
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

  /**
   * Pointer capture (#2): the stage owns the pointer for the whole drag so a pointer that leaves the
   * window still reports moves / the final `pointerup` instead of stranding the canvas in a
   * dragging state. jsdom environments without pointer capture degrade to the window listeners.
   */
  const capturePointerOn = useCallback((el: Element | null, pointerId: number) => {
    const target = el as CapturableElement | null
    if (!target || typeof target.setPointerCapture !== 'function') return
    try {
      target.setPointerCapture(pointerId)
      capturedRef.current = { el: target, pointerId }
    } catch {
      capturedRef.current = null
    }
  }, [])

  const releaseCapturedPointer = useCallback(() => {
    const captured = capturedRef.current
    capturedRef.current = null
    if (!captured) return
    try {
      if (captured.el.hasPointerCapture?.(captured.pointerId)) {
        captured.el.releasePointerCapture?.(captured.pointerId)
      }
    } catch {
      // Capture already released (pointercancel / element unmounted).
    }
  }, [])

  const commitMove = useCallback(
    (drag: Extract<DragInteraction, { kind: 'move' }>) => {
      const before: BatchLayoutItem[] = drag.initial.map((i) => ({ id: i.id, x: i.x, y: i.y }))
      const after: BatchLayoutItem[] = drag.initial
        .map((i) => nodesById.get(i.id))
        .filter((n): n is CanvasNodeDTO => Boolean(n))
        .map((n) => ({ id: n.id, x: n.x, y: n.y }))
      commitGeometryMove(before, after)
    },
    [commitGeometryMove, nodesById],
  )

  const commitResize = useCallback(
    (drag: Extract<DragInteraction, { kind: 'resize' }>) => {
      const cur = nodesById.get(drag.nodeId)
      if (!cur) return
      commitGeometryMove(
        [{ id: drag.nodeId, w: drag.startW, h: drag.startH }],
        [{ id: cur.id, w: cur.w, h: cur.h }],
      )
    },
    [commitGeometryMove, nodesById],
  )

  /** Single exit point for every drag: commit what moved, then clear guides / marquee / capture. */
  const finishDrag = useCallback(
    (pointer?: { clientX: number; clientY: number }) => {
      const drag = dragRef.current
      dragRef.current = null
      setIsPanning(false)
      setMarquee(null)
      setGuides([])
      releaseCapturedPointer()
      if (!drag) return
      if (drag.kind === 'move' && drag.moved) commitMove(drag)
      else if (drag.kind === 'resize' && drag.moved) commitResize(drag)
      else if (drag.kind === 'connect') {
        setDraftConnect(null)
        if (pointer) {
          const targetId = findNodeIdAtPoint(pointer.clientX, pointer.clientY)
          if (targetId && targetId !== drag.sourceId) void addEdge(drag.sourceId, targetId)
        }
      }
    },
    [addEdge, commitMove, commitResize, releaseCapturedPointer],
  )

  // Safety net (#2): a pointerup outside the window, a cancelled pointer or a window blur always
  // ends the drag. At most one commit happens because `dragRef` is cleared first.
  useEffect(() => {
    const onPointerEnd = (e: PointerEvent) => {
      if (!dragRef.current) return
      finishDrag({ clientX: e.clientX, clientY: e.clientY })
    }
    const onCancel = () => {
      if (dragRef.current) finishDrag()
    }
    window.addEventListener('pointerup', onPointerEnd)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('blur', onCancel)
    return () => {
      window.removeEventListener('pointerup', onPointerEnd)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('blur', onCancel)
    }
  }, [finishDrag])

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
    const wantsMarquee =
      e.button === 0 &&
      !spacePressed &&
      (interactionMode === 'select' ? !e.altKey : e.shiftKey)
    if (wantsMarquee) {
      const world = screenToWorld(e.clientX, e.clientY, rect, viewport)
      dragRef.current = { kind: 'marquee', startWorldX: world.x, startWorldY: world.y }
      setMarquee({ x: world.x, y: world.y, w: 0, h: 0 })
      capturePointerOn(stageRef.current, e.pointerId)
      return
    }
    setSelectedIds(new Set())
    setIsPanning(true)
    dragRef.current = {
      kind: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: viewport.x,
      startY: viewport.y,
    }
    capturePointerOn(stageRef.current, e.pointerId)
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
    capturePointerOn(stageRef.current, e.pointerId)

    // Frames carry their contained children (#5): one undo restores every position.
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
    capturePointerOn(stageRef.current, e.pointerId)
    dragRef.current = {
      kind: 'resize',
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startW: node.w || 260,
      startH: node.h || 150,
      moved: false,
    }
    setSelectedIds(new Set([node.id]))
  }

  const handleStartConnect = (
    node: CanvasNodeDTO,
    portWorldX: number,
    portWorldY: number,
    e: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (readOnly) return
    e.stopPropagation()
    // No pointer capture here: the drop target must still receive the final `pointerup`. The
    // window-level safety net finishes the connector instead.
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

  const handleStagePointerUp = () => {
    finishDrag()
  }

  /** `pointercancel` (window blur, touch scroll takeover): commit what moved, drop the rest. */
  const handleStagePointerCancel = () => {
    finishDrag()
  }

  const handleFinishConnect = (targetNodeId: string) => {
    if (!draftConnect) return
    void addEdge(draftConnect.sourceId, targetNodeId)
    setDraftConnect(null)
    dragRef.current = null
  }

  /** Keyboard movement (#9): arrows nudge the focused card one grid cell (Shift = four cells). */
  const nudgeNode = useCallback(
    (node: CanvasNodeDTO, dx: number, dy: number) => {
      if (readOnly || (dx === 0 && dy === 0)) return
      const group = withFrameChildren(nodes, new Set([node.id]))
      const before: BatchLayoutItem[] = group.map((item) => ({ id: item.id, x: item.x, y: item.y }))
      const after: BatchLayoutItem[] = group.map((item) => ({
        id: item.id,
        x: item.x + dx,
        y: item.y + dy,
      }))
      const byId = new Map(after.map((item) => [item.id, item]))
      applyLocalNodes((prev) =>
        prev.map((n) => {
          const hit = byId.get(n.id)
          return hit ? { ...n, x: hit.x ?? n.x, y: hit.y ?? n.y } : n
        }),
      )
      setSelectedIds(new Set([node.id]))
      commitGeometryMove(before, after, ct('nudgeUndo'))
    },
    [applyLocalNodes, commitGeometryMove, ct, nodes, readOnly],
  )

  const focusNode = useCallback((node: CanvasNodeDTO) => {
    setSelectedEdgeId(null)
    setSelectedIds((prev) => (prev.has(node.id) && prev.size === 1 ? prev : new Set([node.id])))
  }, [])

  return {
    stageSize,
    viewport,
    setViewport,
    selectedIds,
    setSelectedIds,
    selectedEdgeId,
    setSelectedEdgeId,
    spacePressed,
    isPanning,
    marquee,
    draftConnect,
    guides,
    nudgeStep: CANVAS_NUDGE_STEP,
    fitView,
    fitNodes,
    panToNode,
    getCenterWorld,
    nudgeNode,
    focusNode,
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
