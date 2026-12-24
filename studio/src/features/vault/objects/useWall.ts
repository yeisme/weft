import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { rowAt, type WallRow } from './wallLayout'

type Box = RefObject<HTMLElement | null>

/** Something you look at, and how far below the upper edge of the wall it sits. */
interface Hold { id: string; off: number }

/** Scrolling draws the wall anew once in so many pixels. The rows drawn beyond the edges cover the way in between. */
const STEP = 160
const OVERSCAN = 700
/** Room taken by the bars that float over the wall. */
const ABOVE = 110
const BELOW = 110

export interface WallOptions {
  /** Lays the objects out for a width. */
  lay: (width: number) => { rows: WallRow[]; height: number }
  ids: readonly string[]
  /** Index of the object picked last, or -1. */
  picked: number
  /** Changes with the folder, the search and the order. Another list starts at the top. */
  scope: string
}

/**
 * Lays out the wall, says which rows to draw and looks after the scroll position. What you look at stays in place when the
 * rows change: on zoom, in a wider window, when a panel opens beside the wall, when something new comes in above. That is the
 * picked object while it is in sight, otherwise the first row. What the keyboard picks is brought into view.
 */
export function useWall(scrollerRef: Box, canvasRef: Box, { lay, ids, picked, scope }: WallOptions) {
  const [port, setPort] = useState({ width: 0, height: 900, lead: 0, top: 0, near: null as Hold | null })
  const { rows, height } = useMemo(() => lay(port.width), [lay, port.width])
  const rowOf = useCallback((at: number) => (at < 0 ? undefined : rows.find((r) => at >= r.from && at < r.to)), [rows])

  const held = useRef<Hold | null>(null)
  const seen = useRef(scope)
  useLayoutEffect(() => {
    const el = scrollerRef.current
    const inner = canvasRef.current
    if (!el || !inner) return
    if (seen.current !== scope) {
      seen.current = scope
      held.current = null
      el.scrollTop = 0
    }
    const at = held.current ? ids.indexOf(held.current.id) : -1
    const row = rowOf(at)
    if (held.current && row) {
      const low = el.clientHeight - BELOW - row.height
      el.scrollTop = inner.offsetTop + row.top - (at === picked ? Math.max(ABOVE, Math.min(low, held.current.off)) : held.current.off)
    }

    const measure = () => {
      const lead = inner.offsetTop
      const y = el.scrollTop - lead
      const mine = rowOf(picked)
      const first = rows[rowAt(rows, y)]
      if (el.scrollTop < 8 || !first) held.current = null
      else if (mine && mine.top + mine.height > y + ABOVE && mine.top < y + el.clientHeight - BELOW) held.current = { id: ids[picked], off: mine.top - y }
      else held.current = { id: ids[first.from], off: first.top - y }
      const next = { width: inner.clientWidth || 960, height: el.clientHeight || 900, lead, top: Math.round(el.scrollTop / STEP) * STEP, near: held.current }
      setPort((p) => (p.width === next.width && p.height === next.height && p.lead === lead && p.top === next.top ? p : next))
    }
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    watch?.observe(inner)
    watch?.observe(el)
    return () => { el.removeEventListener('scroll', measure); watch?.disconnect() }
  }, [canvasRef, ids, picked, rowOf, rows, scope, scrollerRef])

  // Only for a new pick: somebody who scrolled away from it wants to stay where they are.
  const last = useRef(picked)
  useEffect(() => {
    const el = scrollerRef.current
    const row = rowOf(picked)
    if (!el || !row || last.current === picked) return
    last.current = picked
    const y = (canvasRef.current?.offsetTop ?? 0) + row.top
    if (y < el.scrollTop + ABOVE) el.scrollTop = row.top === 0 ? 0 : y - ABOVE
    else if (y + row.height > el.scrollTop + el.clientHeight - BELOW) el.scrollTop = y + row.height - el.clientHeight + BELOW + 20
  }, [canvasRef, picked, rowOf, scrollerRef])

  /** Holds on to another object from here on, such as the one under the pointer. */
  const holdOn = useCallback((tile: HTMLElement | null, id: string | null) => {
    const el = scrollerRef.current
    if (el && tile && id) held.current = { id, off: tile.getBoundingClientRect().top - el.getBoundingClientRect().top }
  }, [scrollerRef])

  // With new rows the scroll position is still the old one. Where the held object ends up tells which rows are needed, so the
  // tiles in sight are moved and not taken down and built again.
  const near = port.near && rowOf(ids.indexOf(port.near.id))
  const y = near && port.near ? near.top - port.near.off : port.top - port.lead
  return {
    rows,
    height,
    ready: port.width > 0,
    /** The rows to draw, and the first one in sight. */
    from: rowAt(rows, y - OVERSCAN),
    to: Math.min(rows.length, rowAt(rows, y + port.height + OVERSCAN) + 1),
    front: rowAt(rows, y),
    holdOn,
  }
}
