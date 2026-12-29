import type { CanvasNodeDTO, CanvasNodeKind } from '../../api/endpoints/canvas'
import { PAPER_SWATCHES, findPaperSwatch, type PaperSwatch } from '../../design/swatches'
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
    case 'prototype':
      return 'canvas.kindPrototype'
  }
}

export const CANVAS_MIN_ZOOM = 0.2
export const CANVAS_MAX_ZOOM = 2.0

/**
 * THE single spatial spacing source (#33). The dot lattice (`canvasGridStyle`), `snapCoord`, the
 * smart-guide tolerance, the arrange gaps and the frame insets all derive from this one number,
 * so a snapped node edge always lands on a grid dot and guides can never disagree with the grid.
 */
export const CANVAS_SNAP_PX = 16
/** Guides engage within 3/8 of a grid cell (6 screen px at 100% zoom). */
export const CANVAS_GUIDE_TOLERANCE_PX = (CANVAS_SNAP_PX * 3) / 8
/** Keyboard nudge step = one grid cell; Shift nudges four cells. */
export const CANVAS_NUDGE_STEP = CANVAS_SNAP_PX
/** Frame breathing room, header strip and inner gutter, all expressed in grid cells. */
export const CANVAS_FRAME_INSET = CANVAS_SNAP_PX * 1.5
export const CANVAS_FRAME_HEADER = CANVAS_SNAP_PX * 2.5
export const CANVAS_FRAME_GUTTER = CANVAS_SNAP_PX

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

/**
 * Sticky-note identity palette (#34/#7). Every id resolves through `design/swatches.ts`, so a
 * note keeps its identity color in all five themes. Semantic success/signal/danger tokens are
 * deliberately NOT used here: they change per theme and would re-color the creator's sticky.
 */
export const CANVAS_NOTE_SWATCH_IDS = ['ochre', 'sage', 'mist', 'terracotta'] as const
export type CanvasNoteColor = (typeof CANVAS_NOTE_SWATCH_IDS)[number]
export const CANVAS_NOTE_COLORS = CANVAS_NOTE_SWATCH_IDS
export const DEFAULT_NOTE_COLOR: CanvasNoteColor = 'ochre'
/** The colours a card can be given, with the pigment each of them is. */
export const CANVAS_SWATCHES = CANVAS_NOTE_SWATCH_IDS.flatMap((id) => {
  const swatch = PAPER_SWATCHES.find((item) => item.id === id)
  return swatch ? [{ id, hex: swatch.hex }] : []
})

/** Read-time aliases for hues persisted before the identity palette landed. Stored data is never
 * rewritten in place; the next color change writes a `swatches.ts` id. */
const LEGACY_COLOR_MAP: Record<string, string> = {
  blue: 'mist',
  amber: 'ochre',
  rose: 'terracotta',
  cream: 'ochre',
  clay: 'terracotta',
  gold: 'mustard',
  green: 'sage',
}

function findSwatchById(id: string): PaperSwatch | undefined {
  const needle = id.trim().toLowerCase()
  return PAPER_SWATCHES.find((swatch) => swatch.id === needle)
}

/** Resolve a stored color to a `swatches.ts` id (or null when the node carries no identity color). */
export function resolveNoteColor(color?: string, kind?: string): string | null {
  const raw = (color ?? '').trim().toLowerCase()
  if (!raw) return kind === 'note' ? DEFAULT_NOTE_COLOR : null
  // A note is always a piece of paper. Colours that came with a topic belong to the topic and not to the card.
  if (findPaperSwatch(raw) || raw.startsWith('#')) return kind === 'note' ? DEFAULT_NOTE_COLOR : null
  const mapped = LEGACY_COLOR_MAP[raw] ?? raw
  return findSwatchById(mapped) ? mapped : null
}

export function resolveNoteSwatch(color?: string, kind?: string): PaperSwatch | null {
  const id = resolveNoteColor(color, kind)
  return id ? (findSwatchById(id) ?? null) : null
}

export interface CanvasTint {
  swatch: PaperSwatch | null
  /** Identity dot: the raw swatch hex, identical in every theme. */
  dot: string
  /** Note surface: the swatch mixed into the theme surface (theme-aware, identity-preserving). */
  surface: string
  /** Note border: the swatch mixed into the theme line. */
  border: string
  /** Frame wash: a barely-there swatch tint, `null` for untinted nodes. */
  frameWash: string | null
}

/** Theme-independent sticky/frame tint derived from `PAPER_SWATCHES` (never `--ok/--signal/--danger`). */
export function canvasTint(color?: string, kind?: string): CanvasTint {
  const swatch = resolveNoteSwatch(color, kind)
  if (!swatch) {
    return {
      swatch: null,
      dot: 'var(--ink-3)',
      surface: 'var(--bg-surface)',
      border: 'var(--line-strong)',
      frameWash: null,
    }
  }
  const { hex } = swatch
  return {
    swatch,
    dot: hex,
    surface: `color-mix(in srgb, ${hex} 16%, var(--bg-surface))`,
    border: `color-mix(in srgb, ${hex} 46%, var(--line-strong))`,
    frameWash: `color-mix(in srgb, ${hex} 7%, transparent)`,
  }
}

/** Frame containment (#34): a node is inside a frame when its centre lies within the frame rect. */
export function nodeCenter(node: CanvasNodeDTO): { cx: number; cy: number } {
  return { cx: node.x + node.w / 2, cy: node.y + effectiveNodeHeight(node) / 2 }
}

export function frameContains(frame: CanvasNodeDTO, node: CanvasNodeDTO): boolean {
  if (node.id === frame.id) return false
  // A folded group holds what it was folded with, wherever that lies, and nothing that lies near it now.
  if (frame.collapsed && Array.isArray(frame.meta?.inside)) return frame.meta.inside.includes(node.id)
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

/** Fine enough that a slow pinch, which asks for less than a hundredth at a time, still gets somewhere. */
export function clampCanvasZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1
  return Math.max(CANVAS_MIN_ZOOM, Math.min(CANVAS_MAX_ZOOM, Math.round(zoom * 10000) / 10000))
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
  return node.collapsed ? 42 : Math.max(56, node.h || 150)
}

/** Lines keep this distance from what they join, so that an arrow is seen in front of a picture and not on it. */
const LINE_GAP = 11

function besideNode(node: CanvasNodeDTO): CanvasRect {
  return { x: node.x - LINE_GAP, y: node.y - LINE_GAP, w: node.w + LINE_GAP * 2, h: effectiveNodeHeight(node) + LINE_GAP * 2 }
}

/** A line between two cards, with every point on its way from 0 to 1. */
export interface CanvasCurve {
  path: string
  midX: number
  midY: number
  /** It runs from side to side more than up or down. */
  flat: boolean
  at: (t: number) => { x: number; y: number }
}

export function computeBezierBetweenNodes(from: CanvasNodeDTO, to: CanvasNodeDTO): CanvasCurve {
  const source = besideNode(from)
  const target = besideNode(to)
  const sh = source.h
  const th = target.h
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

  const at = (t: number) => {
    const u = 1 - t
    const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
    return { x: a * sx + b * cx1 + c * cx2 + d * tx, y: a * sy + b * cy1 + c * cy2 + d * ty }
  }
  const mid = at(0.5)
  return { path: `M ${sx} ${sy} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${tx} ${ty}`, midX: mid.x, midY: mid.y, flat: Math.abs(dx) >= Math.abs(dy), at }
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

  const padX = safeW < 640 ? 24 : 64
  const padTop = safeW < 640 ? 28 : 48
  const padBottom = safeW < 640 ? 116 : 140
  const contentW = Math.max(200, maxX - minX)
  const contentH = Math.max(160, maxY - minY)
  const availW = Math.max(200, safeW - padX * 2)
  const availH = Math.max(140, safeH - padTop - padBottom)
  const zoom = clampCanvasZoom(Math.min(1.05, availW / contentW, availH / contentH))

  const x = Math.round((safeW - contentW * zoom) / 2 - minX * zoom)
  const y = Math.round(padTop + (availH - contentH * zoom) / 2 - minY * zoom)
  return { x, y, zoom }
}

/** From this size on the names of the cards can be read. */
const READABLE = 0.5

/** How a board is met: all of it, or where that would be too small to read, its beginning. */
export function computeFirstView(nodes: readonly CanvasNodeDTO[], viewportW: number, viewportH: number): CanvasViewport {
  const whole = computeFitViewport(nodes, viewportW, viewportH)
  if (whole.zoom >= READABLE || nodes.length === 0) return whole
  const groups = nodes.filter((node) => node.kind === 'frame')
  const first = [...(groups.length ? groups : nodes)].sort((a, b) => a.y - b.y || a.x - b.x)[0]
  const near = computeFitViewport([first], viewportW, viewportH)
  const zoom = Math.max(READABLE, Math.min(near.zoom, 1))
  const pad = viewportW < 640 ? 24 : 64
  return { zoom, x: Math.round(pad - first.x * zoom), y: Math.round(28 - first.y * zoom) }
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

export function computeOrthogonalBetweenNodes(from: CanvasNodeDTO, to: CanvasNodeDTO): CanvasCurve {
  const source = besideNode(from)
  const target = besideNode(to)
  const sh = source.h
  const th = target.h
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
    const midY = Math.round((sy + ty) / 2)
    return { path: `M ${sx} ${sy} L ${mx} ${sy} L ${mx} ${ty} L ${tx} ${ty}`, midX: mx, midY, flat: Math.abs(ty - sy) < 24, at: () => ({ x: mx, y: midY }) }
  }

  const dir = dy >= 0 ? 1 : -1
  const sx = scx
  const sy = dir > 0 ? source.y + sh : source.y
  const tx = tcx
  const ty = dir > 0 ? target.y : target.y + th
  const my = Math.round((sy + ty) / 2)
  const midX = Math.round((sx + tx) / 2)
  return { path: `M ${sx} ${sy} L ${sx} ${my} L ${tx} ${my} L ${tx} ${ty}`, midX, midY: my, flat: Math.abs(tx - sx) >= 24, at: () => ({ x: midX, y: my }) }
}
