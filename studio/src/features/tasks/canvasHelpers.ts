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

/** Paper sticky tokens (#34). Legacy values are mapped at render time only, never rewritten in stored data. */
export const CANVAS_NOTE_COLORS = ['cream', 'sage', 'mist', 'clay'] as const
export type CanvasNoteColor = (typeof CANVAS_NOTE_COLORS)[number]

export const CANVAS_COLOR_CYCLE: readonly string[] = ['', ...CANVAS_NOTE_COLORS]

const LEGACY_COLOR_MAP: Record<string, CanvasNoteColor> = {
  blue: 'mist',
  amber: 'cream',
  rose: 'clay',
  sage: 'sage',
}

export function resolveNoteColor(color?: string, kind?: string): CanvasNoteColor | null {
  const raw = color || (kind === 'note' ? 'cream' : '')
  if (!raw) return null
  if ((CANVAS_NOTE_COLORS as readonly string[]).includes(raw)) return raw as CanvasNoteColor
  return LEGACY_COLOR_MAP[raw.toLowerCase()] ?? null
}

export function cycleCanvasColor(current?: string, kind?: string): string {
  const idx = CANVAS_COLOR_CYCLE.indexOf(resolveNoteColor(current, kind) ?? current ?? '')
  return CANVAS_COLOR_CYCLE[(idx + 1) % CANVAS_COLOR_CYCLE.length] ?? ''
}

export function canvasTintClasses(color?: string, kind?: string): {
  surface: string
  border: string
  dot: string
} {
  const resolved = resolveNoteColor(color, kind)
  switch (resolved) {
    case 'mist':
      return {
        surface: 'bg-[var(--note-mist)]',
        border: 'border-[var(--note-mist-line)]',
        dot: 'var(--note-mist-dot)',
      }
    case 'sage':
      return {
        surface: 'bg-[var(--note-sage)]',
        border: 'border-[var(--note-sage-line)]',
        dot: 'var(--note-sage-dot)',
      }
    case 'cream':
      return {
        surface: 'bg-[var(--note-cream)]',
        border: 'border-[var(--note-cream-line)]',
        dot: 'var(--note-cream-dot)',
      }
    case 'clay':
      return {
        surface: 'bg-[var(--note-clay)]',
        border: 'border-[var(--note-clay-line)]',
        dot: 'var(--note-clay-dot)',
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
  const resolved = resolveNoteColor(color, kind)
  switch (resolved) {
    case 'mist':
      return 'var(--note-mist)'
    case 'sage':
      return 'var(--note-sage)'
    case 'cream':
      return 'var(--note-cream)'
    case 'clay':
      return 'var(--note-clay)'
    default:
      return undefined
  }
}

/** Frame containment (#34): a node is inside a frame when its centre lies within the frame rect. */
export function nodeCenter(node: CanvasNodeDTO): { cx: number; cy: number } {
  return { cx: node.x + node.w / 2, cy: node.y + effectiveNodeHeight(node) / 2 }
}

export function frameContains(frame: CanvasNodeDTO, node: CanvasNodeDTO): boolean {
  if (node.id === frame.id) return false
  const { cx, cy } = nodeCenter(node)
  return (
    cx >= frame.x &&
    cx <= frame.x + frame.w &&
    cy >= frame.y &&
    cy <= frame.y + effectiveNodeHeight(frame)
  )
}

/** Expand a selection with every node whose centre sits inside one of the selected frames. */
export function withFrameChildren(
  nodes: readonly CanvasNodeDTO[],
  selectedIds: ReadonlySet<string>,
): Array<{ id: string; x: number; y: number }> {
  const out: Array<{ id: string; x: number; y: number }> = []
  const seen = new Set<string>()
  for (const n of nodes) {
    if (!selectedIds.has(n.id)) continue
    if (seen.has(n.id)) continue
    seen.add(n.id)
    out.push({ id: n.id, x: n.x, y: n.y })
    if (n.kind !== 'frame') continue
    for (const other of nodes) {
      if (seen.has(other.id) || !frameContains(n, other)) continue
      seen.add(other.id)
      out.push({ id: other.id, x: other.x, y: other.y })
    }
  }
  return out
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

export type CanvasEdgeRouting = 'bezier' | 'orthogonal' | 'dashed'
export type CanvasNodeVariant = 'sticky' | 'milestone' | 'checklist'

export function resolveNodeVariant(node: CanvasNodeDTO): CanvasNodeVariant {
  const v = node.meta?.variant
  if (v === 'milestone' || v === 'checklist' || v === 'sticky') return v
  return 'sticky'
}

export function computeOrthogonalBetweenNodes(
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

  if (Math.abs(dx) >= Math.abs(dy)) {
    const dir = dx >= 0 ? 1 : -1
    const sx = dir > 0 ? source.x + source.w : source.x
    const sy = scy
    const tx = dir > 0 ? target.x : target.x + target.w
    const ty = tcy
    const mx = Math.round((sx + tx) / 2)
    return {
      path: `M ${sx} ${sy} L ${mx} ${sy} L ${mx} ${ty} L ${tx} ${ty}`,
      midX: mx,
      midY: Math.round((sy + ty) / 2),
    }
  }

  const dir = dy >= 0 ? 1 : -1
  const sx = scx
  const sy = dir > 0 ? source.y + sh : source.y
  const tx = tcx
  const ty = dir > 0 ? target.y : target.y + th
  const my = Math.round((sy + ty) / 2)
  return {
    path: `M ${sx} ${sy} L ${sx} ${my} L ${tx} ${my} L ${tx} ${ty}`,
    midX: Math.round((sx + tx) / 2),
    midY: my,
  }
}
