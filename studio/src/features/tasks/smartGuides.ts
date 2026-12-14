import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { CANVAS_GUIDE_TOLERANCE_PX, effectiveNodeHeight } from './canvasHelpers'

/**
 * Magnetic alignment guides (#33, FigJam-style). While dragging, the moved nodes' left / center /
 * right x-edges and top / center / bottom y-edges are compared with every other node in view.
 * An edge within `SNAP_TOLERANCE_SCREEN_PX` (screen pixels) of a target edge produces a 1px
 * `--signal` guide line and the whole drag delta is nudged so the edges coincide.
 *
 * The tolerance is derived from the shared 16px grid step (`canvasHelpers`), so guides engage on
 * the same rhythm as the dot lattice and `snapCoord` instead of inventing a second spacing.
 */
export const SNAP_TOLERANCE_SCREEN_PX = CANVAS_GUIDE_TOLERANCE_PX

export type GuideAxis = 'x' | 'y'

export interface GuideLine {
  axis: GuideAxis
  /** World coordinate of the guide line. */
  pos: number
  /** World extent of the dragged group along the perpendicular axis (for the line length). */
  from: number
  to: number
}

export interface GuideSnapResult {
  /** Nudge to add to the raw drag delta (world units). */
  dx: number
  dy: number
  guides: GuideLine[]
}

export interface MovedBounds {
  x: number
  y: number
  w: number
  h: number
}

function nodeBounds(node: CanvasNodeDTO, dx: number, dy: number): MovedBounds {
  const w = node.w || 260
  const h = effectiveNodeHeight(node)
  return { x: node.x + dx, y: node.y + dy, w, h }
}

function edgesOf(b: MovedBounds, axis: GuideAxis): number[] {
  return axis === 'x' ? [b.x, b.x + b.w / 2, b.x + b.w] : [b.y, b.y + b.h / 2, b.y + b.h]
}

function extentOf(b: MovedBounds, axis: GuideAxis): [number, number] {
  return axis === 'x' ? [b.y, b.y + b.h] : [b.x, b.x + b.w]
}

/**
 * @param moving   The dragged nodes at their ORIGINAL positions (dx/dy are applied here).
 * @param statics  Every other node on the board (pass only the ones visible in the viewport for perf).
 * @param rawDx    Raw drag delta in world units.
 * @param rawDy    Raw drag delta in world units.
 * @param zoom     Current viewport zoom (tolerance is defined in screen pixels).
 */
export function computeSmartGuides(
  moving: readonly CanvasNodeDTO[],
  statics: readonly CanvasNodeDTO[],
  rawDx: number,
  rawDy: number,
  zoom: number,
): GuideSnapResult {
  const result: GuideSnapResult = { dx: 0, dy: 0, guides: [] }
  if (moving.length === 0) return result
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  const tolerance = SNAP_TOLERANCE_SCREEN_PX / safeZoom
  const movingIds = new Set(moving.map((n) => n.id))
  const others = statics.filter((n) => !movingIds.has(n.id))

  const best: Record<GuideAxis, { delta: number; pos: number; from: number; to: number } | null> = {
    x: null,
    y: null,
  }

  for (const axis of ['x', 'y'] as const) {
    for (const node of moving) {
      const mb = nodeBounds(node, rawDx, rawDy)
      for (const edge of edgesOf(mb, axis)) {
        for (const other of others) {
          const ob = nodeBounds(other, 0, 0)
          for (const target of edgesOf(ob, axis)) {
            const delta = target - edge
            if (Math.abs(delta) > tolerance) continue
            const isBetter = best[axis] === null || Math.abs(delta) < Math.abs(best[axis]!.delta)
            if (!isBetter) continue
            const [mFrom, mTo] = extentOf(mb, axis)
            const [oFrom, oTo] = extentOf(ob, axis)
            best[axis] = {
              delta,
              pos: target,
              from: Math.min(mFrom, oFrom),
              to: Math.max(mTo, oTo),
            }
          }
        }
      }
    }
  }

  if (best.x) {
    result.dx = best.x.delta
    result.guides.push({ axis: 'x', pos: best.x.pos, from: best.x.from, to: best.x.to })
  }
  if (best.y) {
    result.dy = best.y.delta
    result.guides.push({ axis: 'y', pos: best.y.pos, from: best.y.from, to: best.y.to })
  }
  return result
}
