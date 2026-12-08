import type { CanvasNodeDTO, CanvasNodeKind } from '../../api/endpoints/canvas'
import type { M13SpatialCopyKey } from '../../i18n/m13SpatialCopy'

export function canvasKindLabelKey(kind: CanvasNodeKind): M13SpatialCopyKey {
  switch (kind) {
    case 'frame':
      return 'canvas.kindFrame'
    case 'task':
      return 'canvas.kindTask'
    case 'asset':
      return 'canvas.kindAsset'
    case 'note':
      return 'canvas.kindNote'
    case 'digest':
      return 'canvas.kindDigest'
    case 'topic':
      return 'canvas.kindTopic'
  }
}

export const CANVAS_MIN_ZOOM = 0.35
export const CANVAS_MAX_ZOOM = 2.0
export const CANVAS_SNAP_PX = 16

export interface CanvasViewport {
  x: number
  y: number
  zoom: number
}

export interface CanvasRect {
  x: number
  y: number
  w: number
  h: number
}

export const CANVAS_COLOR_CYCLE = ['', 'blue', 'sage', 'amber', 'rose'] as const
export type CanvasTintKey = (typeof CANVAS_COLOR_CYCLE)[number]

export function cycleCanvasColor(current?: string): CanvasTintKey {
  const idx = CANVAS_COLOR_CYCLE.indexOf((current ?? '') as CanvasTintKey)
  return CANVAS_COLOR_CYCLE[(idx + 1) % CANVAS_COLOR_CYCLE.length] ?? ''
}

export function canvasTintClasses(color?: string, kind?: string): {
  surface: string
  border: string
  dot: string
} {
  const resolved = color || (kind === 'note' ? 'amber' : '')
  switch (resolved) {
    case 'blue':
      return {
        surface: 'bg-[var(--bg-surface)]',
        border: 'border-[var(--signal-border)]',
        dot: 'var(--signal)',
      }
    case 'sage':
      return {
        surface: 'bg-[var(--bg-surface)]',
        border: 'border-[var(--ok-border)]',
        dot: 'var(--ok)',
      }
    case 'amber':
      return {
        surface: 'bg-[var(--bg-surface)]',
        border: 'border-[var(--star-border)]',
        dot: 'var(--star)',
      }
    case 'rose':
      return {
        surface: 'bg-[var(--bg-surface)]',
        border: 'border-[var(--danger-border)]',
        dot: 'var(--danger)',
      }
    default:
      return {
        surface: 'bg-[var(--bg-surface)]',
        border: 'border-[var(--line-strong)]',
        dot: 'var(--ink-3)',
      }
  }
}

export function canvasTintBgOverlay(color?: string, kind?: string): string | undefined {
  const resolved = color || (kind === 'note' ? 'amber' : '')
  switch (resolved) {
    case 'blue':
      return 'var(--signal-bg)'
    case 'sage':
      return 'var(--ok-bg)'
    case 'amber':
      return 'var(--star-bg)'
    case 'rose':
      return 'var(--danger-bg)'
    default:
      return undefined
  }
}

export function clampCanvasZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1
  return Math.max(CANVAS_MIN_ZOOM, Math.min(CANVAS_MAX_ZOOM, Math.round(zoom * 100) / 100))
}

export function snapCoord(value: number, enabled: boolean): number {
  if (!enabled) return Math.round(value)
  return Math.round(value / CANVAS_SNAP_PX) * CANVAS_SNAP_PX
}

export function screenToWorld(
  clientX: number,
  clientY: number,
  rect: Pick<DOMRect, 'left' | 'top'>,
  viewport: CanvasViewport,
): { x: number; y: number } {
  return {
    x: (clientX - rect.left - viewport.x) / viewport.zoom,
    y: (clientY - rect.top - viewport.y) / viewport.zoom,
  }
}

export function effectiveNodeHeight(node: CanvasNodeDTO): number {
  return node.collapsed ? 42 : Math.max(88, node.h || 150)
}

export function computeBezierBetweenNodes(
  source: CanvasNodeDTO,
  target: CanvasNodeDTO,
): { path: string; midX: number; midY: number } {
  const sh = effectiveNodeHeight(source)
  const th = effectiveNodeHeight(target)
  const scx = source.x + source.w / 2
  const scy = source.y + sh / 2
  const tcx = target.x + target.w / 2
  const tcy = target.y + th / 2

  const dx = tcx - scx
  const dy = tcy - scy

  let sx: number
  let sy: number
  let tx: number
  let ty: number
  let cx1: number
  let cy1: number
  let cx2: number
  let cy2: number

  if (Math.abs(dx) >= Math.abs(dy)) {
    const dir = dx >= 0 ? 1 : -1
    sx = dir > 0 ? source.x + source.w : source.x
    sy = scy
    tx = dir > 0 ? target.x : target.x + target.w
    ty = tcy
    const curve = Math.max(44, Math.min(180, Math.abs(tx - sx) * 0.45))
    cx1 = sx + dir * curve
    cy1 = sy
    cx2 = tx - dir * curve
    cy2 = ty
  } else {
    const dir = dy >= 0 ? 1 : -1
    sx = scx
    sy = dir > 0 ? source.y + sh : source.y
    tx = tcx
    ty = dir > 0 ? target.y : target.y + th
    const curve = Math.max(44, Math.min(180, Math.abs(ty - sy) * 0.45))
    cx1 = sx
    cy1 = sy + dir * curve
    cx2 = tx
    cy2 = ty - dir * curve
  }

  const midX = 0.125 * sx + 0.375 * cx1 + 0.375 * cx2 + 0.125 * tx
  const midY = 0.125 * sy + 0.375 * cy1 + 0.375 * cy2 + 0.125 * ty

  return {
    path: `M ${sx} ${sy} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${tx} ${ty}`,
    midX,
    midY,
  }
}

export function computeFitViewport(
  nodes: readonly CanvasNodeDTO[],
  viewportW: number,
  viewportH: number,
): CanvasViewport {
  const safeW = Math.max(320, viewportW || 960)
  const safeH = Math.max(240, viewportH || 600)
  if (nodes.length === 0) {
    return { x: Math.round(safeW * 0.12), y: Math.round(safeH * 0.12), zoom: 1 }
  }

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (const n of nodes) {
    minX = Math.min(minX, n.x)
    minY = Math.min(minY, n.y)
    maxX = Math.max(maxX, n.x + (n.w || 260))
    maxY = Math.max(maxY, n.y + effectiveNodeHeight(n))
  }

  const padX = 64
  const padTop = 52
  const padBottom = 124
  const contentW = Math.max(200, maxX - minX)
  const contentH = Math.max(160, maxY - minY)
  const availW = Math.max(200, safeW - padX * 2)
  const availH = Math.max(140, safeH - padTop - padBottom)
  const zoom = clampCanvasZoom(Math.min(1.05, availW / contentW, availH / contentH))

  const x = Math.round((safeW - contentW * zoom) / 2 - minX * zoom)
  const y = Math.round(padTop + (availH - contentH * zoom) / 2 - minY * zoom)
  return { x, y, zoom }
}

export function rectIntersectsNode(marquee: CanvasRect, node: CanvasNodeDTO): boolean {
  const nh = effectiveNodeHeight(node)
  return !(
    node.x + node.w < marquee.x ||
    node.x > marquee.x + marquee.w ||
    node.y + nh < marquee.y ||
    node.y > marquee.y + marquee.h
  )
}
