import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'

export const MARQUEE_DRAG_THRESHOLD_PX = 6
export const MARQUEE_SETTLED_EVENT = 'weft:marquee-settled'

export type MarqueeMode = 'replace' | 'add' | 'subtract'

export interface MarqueeRect {
  left: number
  top: number
  width: number
  height: number
}

export interface MarqueeCursor {
  x: number
  y: number
}

export interface MarqueeSettlePayload {
  x: number
  y: number
  count: number
  nonce: number
}

export function normalizeMarqueeRect(x1: number, y1: number, x2: number, y2: number): MarqueeRect {
  return {
    left: Math.min(x1, x2),
    top: Math.min(y1, y2),
    width: Math.abs(x2 - x1),
    height: Math.abs(y2 - y1),
  }
}

export function rectsIntersect(a: MarqueeRect, b: MarqueeRect): boolean {
  if (a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false
  return (
    a.left < b.left + b.width &&
    a.left + a.width > b.left &&
    a.top < b.top + b.height &&
    a.top + a.height > b.top
  )
}

export function computeMarqueeSelection(
  baseIds: readonly string[],
  hitIds: readonly string[],
  orderedItemIds: readonly string[],
  mode: MarqueeMode,
): string[] {
  const hitSet = new Set(hitIds)
  if (mode === 'replace') {
    const ordered = orderedItemIds.filter((id) => hitSet.has(id))
    const seen = new Set(ordered)
    for (const id of hitIds) {
      if (!seen.has(id)) ordered.push(id)
    }
    return ordered
  }

  const baseSet = new Set(baseIds)
  const resultSet = new Set(baseSet)
  if (mode === 'add') {
    for (const id of hitSet) resultSet.add(id)
  } else {
    for (const id of hitSet) resultSet.delete(id)
  }

  const ordered = orderedItemIds.filter((id) => resultSet.has(id))
  const seen = new Set(ordered)
  for (const id of baseIds) {
    if (resultSet.has(id) && !seen.has(id)) {
      ordered.push(id)
      seen.add(id)
    }
  }
  for (const id of hitIds) {
    if (resultSet.has(id) && !seen.has(id)) {
      ordered.push(id)
      seen.add(id)
    }
  }
  return ordered
}

/** The asset a tile or a row stands for. */
export function extractTileAssetId(el: HTMLElement): string | null {
  if (el.dataset.assetId) return el.dataset.assetId
  const tid = el.dataset.testid
  if (!tid) return null
  if (tid.startsWith('asset-tile-')) return tid.slice('asset-tile-'.length)
  if (tid.startsWith('asset-row-')) return tid.slice('asset-row-'.length)
  return null
}

function isInteractiveOrTileTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(
    target.closest(
      '[data-asset-tile="true"], button, a, input, textarea, [role="button"], [data-no-marquee]',
    ),
  )
}

function sameIdList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}

export interface UseMarqueeSelectionOptions {
  containerRef: RefObject<HTMLElement | null>
  itemIds: readonly string[]
  selectedIds: readonly string[]
  enabled?: boolean
  reducedMotion?: boolean
  onSelectionChange: (ids: string[]) => void
  onPrefetchDock?: () => void
}

export interface MarqueeSelectionState {
  active: boolean
  rect: MarqueeRect | null
  cursor: MarqueeCursor | null
  mode: MarqueeMode
  liveCount: number
  settle: MarqueeSettlePayload | null
  handlePointerDown: (e: ReactPointerEvent<HTMLElement>) => void
}

export function useMarqueeSelection({
  containerRef,
  itemIds,
  selectedIds,
  enabled = true,
  reducedMotion = false,
  onSelectionChange,
  onPrefetchDock,
}: UseMarqueeSelectionOptions): MarqueeSelectionState {
  const [active, setActive] = useState(false)
  const [rect, setRect] = useState<MarqueeRect | null>(null)
  const [cursor, setCursor] = useState<MarqueeCursor | null>(null)
  const [mode, setMode] = useState<MarqueeMode>('replace')
  const [liveCount, setLiveCount] = useState(0)
  const [settle, setSettle] = useState<MarqueeSettlePayload | null>(null)

  const itemIdsRef = useRef(itemIds)
  const selectedIdsRef = useRef(selectedIds)
  const onChangeRef = useRef(onSelectionChange)
  const onPrefetchRef = useRef(onPrefetchDock)
  const reducedMotionRef = useRef(reducedMotion)
  const settleNonceRef = useRef(0)
  const settleTimerRef = useRef<number | null>(null)
  const cleanupDragRef = useRef<(() => void) | null>(null)

  useLayoutEffect(() => {
    itemIdsRef.current = itemIds
    selectedIdsRef.current = selectedIds
    onChangeRef.current = onSelectionChange
    onPrefetchRef.current = onPrefetchDock
    reducedMotionRef.current = reducedMotion
  }, [itemIds, onPrefetchDock, onSelectionChange, reducedMotion, selectedIds])

  useEffect(() => {
    return () => {
      cleanupDragRef.current?.()
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current)
    }
  }, [])

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || e.button !== 0 || e.pointerType === 'touch') return
      if (isInteractiveOrTileTarget(e.target)) return
      const container = containerRef.current
      if (!container) return

      const containerBox = container.getBoundingClientRect()
      // Ignore drags starting on the scrollbar gutter.
      if (
        (container.clientWidth > 0 && e.clientX >= containerBox.left + container.clientWidth) ||
        (container.clientHeight > 0 && e.clientY >= containerBox.top + container.clientHeight)
      ) {
        return
      }

      cleanupDragRef.current?.()

      const dragMode: MarqueeMode = e.shiftKey ? 'add' : e.altKey ? 'subtract' : 'replace'
      const baseIds = [...selectedIdsRef.current]
      const startClientX = e.clientX
      const startClientY = e.clientY
      const startContentX = e.clientX - containerBox.left + container.scrollLeft
      const startContentY = e.clientY - containerBox.top + container.scrollTop

      let isDragging = false
      let lastClientX = startClientX
      let lastClientY = startClientY
      let lastSelection = baseIds
      let autoScrollRaf: number | null = null
      const tileRectCache = new Map<string, MarqueeRect>()

      const snapshotMountedTiles = () => {
        const box = container.getBoundingClientRect()
        const tiles = container.querySelectorAll<HTMLElement>('[data-asset-tile="true"]')
        tiles.forEach((tile) => {
          const id = extractTileAssetId(tile)
          if (!id) return
          const r = tile.getBoundingClientRect()
          if (r.width <= 0 || r.height <= 0) return
          tileRectCache.set(id, {
            left: r.left - box.left + container.scrollLeft,
            top: r.top - box.top + container.scrollTop,
            width: r.width,
            height: r.height,
          })
        })
      }

      const evaluateAt = (clientX: number, clientY: number) => {
        const box = container.getBoundingClientRect()
        const curContentX = clientX - box.left + container.scrollLeft
        const curContentY = clientY - box.top + container.scrollTop
        const nextRect = normalizeMarqueeRect(startContentX, startContentY, curContentX, curContentY)

        snapshotMountedTiles()
        const hits: string[] = []
        tileRectCache.forEach((tileRect, id) => {
          if (rectsIntersect(nextRect, tileRect)) hits.push(id)
        })

        const nextSelection = computeMarqueeSelection(baseIds, hits, itemIdsRef.current, dragMode)
        setRect(nextRect)
        setCursor({ x: clientX, y: clientY })
        setLiveCount(nextSelection.length)
        if (!sameIdList(lastSelection, nextSelection)) {
          lastSelection = nextSelection
          onChangeRef.current(nextSelection)
        }
      }

      const stopAutoScroll = () => {
        if (autoScrollRaf !== null) {
          cancelAnimationFrame(autoScrollRaf)
          autoScrollRaf = null
        }
      }

      const tickAutoScroll = () => {
        if (!isDragging) {
          autoScrollRaf = null
          return
        }
        const box = container.getBoundingClientRect()
        const edge = 36
        let dy = 0
        if (box.height > edge * 2 && container.scrollHeight > container.clientHeight) {
          if (lastClientY < box.top + edge) {
            dy = -Math.max(4, Math.round(((box.top + edge - lastClientY) / edge) * 14))
          } else if (lastClientY > box.bottom - edge) {
            dy = Math.max(4, Math.round(((lastClientY - (box.bottom - edge)) / edge) * 14))
          }
        }
        if (dy !== 0) {
          const prevTop = container.scrollTop
          container.scrollTop += dy
          if (container.scrollTop !== prevTop) {
            evaluateAt(lastClientX, lastClientY)
          }
          autoScrollRaf = requestAnimationFrame(tickAutoScroll)
        } else {
          autoScrollRaf = null
        }
      }

      const cleanupListeners = () => {
        stopAutoScroll()
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', onPointerUp)
        window.removeEventListener('pointercancel', onPointerCancel)
        window.removeEventListener('keydown', onKeyDown)
        cleanupDragRef.current = null
      }

      const resetVisualState = () => {
        setActive(false)
        setRect(null)
        setCursor(null)
      }

      const onPointerMove = (evt: PointerEvent) => {
        lastClientX = evt.clientX
        lastClientY = evt.clientY
        if (!isDragging) {
          const dist = Math.hypot(evt.clientX - startClientX, evt.clientY - startClientY)
          if (dist <= MARQUEE_DRAG_THRESHOLD_PX) return
          isDragging = true
          setActive(true)
          setMode(dragMode)
          onPrefetchRef.current?.()
          try {
            window.getSelection()?.removeAllRanges()
          } catch {
            // Ignore selection errors in headless environments.
          }
        }
        evt.preventDefault()
        evaluateAt(evt.clientX, evt.clientY)
        if (autoScrollRaf === null) {
          autoScrollRaf = requestAnimationFrame(tickAutoScroll)
        }
      }

      const finish = (clientX: number, clientY: number, cancelled: boolean) => {
        const wasDragging = isDragging
        isDragging = false
        cleanupListeners()
        resetVisualState()
        if (!wasDragging) return

        if (cancelled) {
          if (!sameIdList(lastSelection, baseIds)) {
            onChangeRef.current(baseIds)
          }
          return
        }

        // Prevent the trailing click on empty canvas from interfering with the new selection.
        const swallowClick = (evt: MouseEvent) => {
          evt.stopPropagation()
          evt.preventDefault()
        }
        window.addEventListener('click', swallowClick, true)
        window.setTimeout(() => window.removeEventListener('click', swallowClick, true), 0)

        const count = lastSelection.length
        if (count > 0) {
          const payload: MarqueeSettlePayload = {
            x: clientX,
            y: clientY,
            count,
            nonce: ++settleNonceRef.current,
          }
          window.dispatchEvent(new CustomEvent(MARQUEE_SETTLED_EVENT, { detail: payload }))
          if (!reducedMotionRef.current) {
            setSettle(payload)
            if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current)
            settleTimerRef.current = window.setTimeout(() => {
              setSettle(null)
              settleTimerRef.current = null
            }, 280)
          }
        }
      }

      const onPointerUp = (evt: PointerEvent) => finish(evt.clientX, evt.clientY, false)
      const onPointerCancel = (evt: PointerEvent) => finish(evt.clientX, evt.clientY, true)
      const onKeyDown = (evt: KeyboardEvent) => {
        if (evt.key === 'Escape' && isDragging) {
          evt.preventDefault()
          finish(lastClientX, lastClientY, true)
        }
      }

      cleanupDragRef.current = cleanupListeners
      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', onPointerUp)
      window.addEventListener('pointercancel', onPointerCancel)
      window.addEventListener('keydown', onKeyDown)
    },
    [containerRef, enabled],
  )

  return {
    active,
    rect,
    cursor,
    mode,
    liveCount,
    settle,
    handlePointerDown,
  }
}
