import type { BatchLayoutItem, CanvasNodeDTO } from '../../api/endpoints/canvas'
import { snapCoord } from './canvasHelpers'

export type CanvasArrangeMode = 'snap-grid' | 'row-flow' | 'columns'

/**
 * Snap every non-frame (and frame) node's coordinates to the 16px studio grid.
 */
export function arrangeSnapGrid(nodes: readonly CanvasNodeDTO[]): BatchLayoutItem[] {
  return nodes.map((n) => ({
    id: n.id,
    x: snapCoord(n.x, true),
    y: snapCoord(n.y, true),
  }))
}

/**
 * Flow nodes left-to-right in neat rows, wrapping when exceeding `maxRowWidth`.
 */
export function arrangeRowFlow(
  nodes: readonly CanvasNodeDTO[],
  startX = 80,
  startY = 80,
  gapX = 28,
  gapY = 28,
  maxRowWidth = 1080,
): BatchLayoutItem[] {
  const ordered = [...nodes].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id))
  const out: BatchLayoutItem[] = []
  let cursorX = startX
  let cursorY = startY
  let rowMaxH = 0

  for (const n of ordered) {
    const w = n.w || 260
    const h = n.collapsed ? 48 : n.h || 150
    if (cursorX > startX && cursorX + w > startX + maxRowWidth) {
      cursorX = startX
      cursorY += rowMaxH + gapY
      rowMaxH = 0
    }
    out.push({ id: n.id, x: snapCoord(cursorX, true), y: snapCoord(cursorY, true) })
    cursorX += w + gapX
    rowMaxH = Math.max(rowMaxH, h)
  }

  return out
}

/**
 * Group nodes into vertical columns keyed by `color || kind`.
 */
export function arrangeByColumns(
  nodes: readonly CanvasNodeDTO[],
  startX = 80,
  startY = 80,
  gapX = 40,
  gapY = 20,
): BatchLayoutItem[] {
  const groups = new Map<string, CanvasNodeDTO[]>()
  for (const n of nodes) {
    const key = `${n.color || 'default'}:${n.kind}`
    const list = groups.get(key) ?? []
    list.push(n)
    groups.set(key, list)
  }

  const keys = [...groups.keys()].sort((a, b) => a.localeCompare(b))
  const out: BatchLayoutItem[] = []
  let colX = startX

  for (const key of keys) {
    const colNodes = (groups.get(key) ?? []).sort((a, b) => a.y - b.y || a.id.localeCompare(b.id))
    let colY = startY
    let colW = 260
    for (const n of colNodes) {
      const w = n.w || 260
      const h = n.collapsed ? 48 : n.h || 150
      out.push({ id: n.id, x: snapCoord(colX, true), y: snapCoord(colY, true) })
      colY += h + gapY
      colW = Math.max(colW, w)
    }
    colX += colW + gapX
  }

  return out
}

export function computeArrangeLayout(
  mode: CanvasArrangeMode,
  nodes: readonly CanvasNodeDTO[],
): BatchLayoutItem[] {
  if (mode === 'snap-grid') return arrangeSnapGrid(nodes)
  if (mode === 'row-flow') return arrangeRowFlow(nodes)
  return arrangeByColumns(nodes)
}
