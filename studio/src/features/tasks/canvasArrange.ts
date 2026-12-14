import type { BatchLayoutItem, CanvasNodeDTO } from '../../api/endpoints/canvas'
import {
  CANVAS_FRAME_GUTTER,
  CANVAS_FRAME_HEADER,
  CANVAS_FRAME_INSET,
  effectiveNodeHeight,
  frameContains,
  snapCoord,
} from './canvasHelpers'

export type CanvasArrangeMode = 'snap-grid' | 'row-flow' | 'columns'

/**
 * Snap every node's coordinates to the shared 16px studio grid (`CANVAS_SNAP_PX`).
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
    const h = effectiveNodeHeight(n)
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
      const h = effectiveNodeHeight(n)
      out.push({ id: n.id, x: snapCoord(colX, true), y: snapCoord(colY, true) })
      colY += h + gapY
      colW = Math.max(colW, w)
    }
    colX += colW + gapX
  }

  return out
}

export interface ArrangeInsideFrameResult {
  items: BatchLayoutItem[]
  /** Frame geometry patch when the children need more room than the frame currently has. */
  framePatch: BatchLayoutItem | null
}

/**
 * Pack a frame's contained nodes into a padded grid inside the frame (#5). Children never leave
 * the frame: the packer wraps on the frame's inner width and grows the frame instead of spilling.
 */
export function arrangeInsideFrame(
  frame: CanvasNodeDTO,
  children: readonly CanvasNodeDTO[],
  inset = CANVAS_FRAME_INSET,
  header = CANVAS_FRAME_HEADER,
  gap = CANVAS_FRAME_GUTTER,
): ArrangeInsideFrameResult {
  const innerX = frame.x + inset
  const innerY = frame.y + header
  const innerW = Math.max(frame.w - inset * 2, 160)
  const sorted = [...children].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id))

  const items: BatchLayoutItem[] = []
  let cursorX = innerX
  let cursorY = innerY
  let rowH = 0
  let neededW = frame.w
  let neededH = frame.h

  for (const child of sorted) {
    const w = child.w || 260
    const h = effectiveNodeHeight(child)
    if (cursorX > innerX && cursorX + w > innerX + innerW) {
      cursorX = innerX
      cursorY += rowH + gap
      rowH = 0
    }
    items.push({ id: child.id, x: Math.round(cursorX), y: Math.round(cursorY) })
    cursorX += w + gap
    rowH = Math.max(rowH, h)
    neededW = Math.max(neededW, inset * 2 + w)
    neededH = Math.max(neededH, cursorY + rowH + inset - frame.y)
  }

  const framePatch: BatchLayoutItem | null =
    neededW > frame.w || neededH > frame.h
      ? {
          id: frame.id,
          x: frame.x,
          y: frame.y,
          w: snapCoord(Math.max(frame.w, neededW), true),
          h: snapCoord(Math.max(frame.h, neededH), true),
        }
      : null

  return { items, framePatch }
}

/** Map every non-frame node to the innermost frame whose rect contains its centre. */
export function frameOwnership(nodes: readonly CanvasNodeDTO[]): Map<string, CanvasNodeDTO> {
  const frames = nodes.filter((n) => n.kind === 'frame')
  const owner = new Map<string, CanvasNodeDTO>()
  for (const node of nodes) {
    if (node.kind === 'frame') continue
    const candidates = frames
      .filter((frame) => frameContains(frame, node))
      .sort((a, b) => a.w * a.h - b.w * b.h || a.id.localeCompare(b.id))
    const innermost = candidates[0]
    if (innermost) owner.set(node.id, innermost)
  }
  return owner
}

/**
 * Arrange mode entry point (#5). Frames travel with their contents: contained nodes are packed
 * inside their frame *after* the frame itself is placed, so a tidy-up can never eject a sticky
 * note from the frame that groups it.
 */
export function computeArrangeLayout(
  mode: CanvasArrangeMode,
  nodes: readonly CanvasNodeDTO[],
): BatchLayoutItem[] {
  if (mode === 'snap-grid') return arrangeSnapGrid(nodes)

  const owner = frameOwnership(nodes)
  const topLevel = nodes.filter((n) => !owner.has(n.id))
  const flow = mode === 'row-flow' ? arrangeRowFlow(topLevel) : arrangeByColumns(topLevel)
  const placed = new Map(flow.map((item) => [item.id, item]))

  const byFrame = new Map<string, CanvasNodeDTO[]>()
  for (const node of nodes) {
    const parent = owner.get(node.id)
    if (!parent) continue
    const bucket = byFrame.get(parent.id) ?? []
    bucket.push(node)
    byFrame.set(parent.id, bucket)
  }

  const frameItems: BatchLayoutItem[] = []
  for (const frame of nodes) {
    if (frame.kind !== 'frame') continue
    const children = byFrame.get(frame.id)
    if (!children?.length) continue
    const entry = placed.get(frame.id)
    const moved: CanvasNodeDTO = { ...frame, x: entry?.x ?? frame.x, y: entry?.y ?? frame.y }
    const { items, framePatch } = arrangeInsideFrame(moved, children)
    frameItems.push(...items)
    // Fold a grown frame back into its single placement item so the board never sees duplicates.
    if (framePatch) {
      if (entry) placed.set(frame.id, { ...entry, w: framePatch.w, h: framePatch.h })
      else frameItems.push(framePatch)
    }
  }

  return [...frameItems, ...placed.values()]
}
