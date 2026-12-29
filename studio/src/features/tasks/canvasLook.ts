import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { AssetDTO } from '../../api/types.gen'
import { pictureUrl } from '../vault/media/mediaKind'
import { objectKind, objectRatio, speaksForItself, type ObjectKind } from '../vault/objects/objectKind'
import { canvasTint, effectiveNodeHeight } from './canvasHelpers'

/** The line with the name, under everything that is looked at. */
export const CAPTION = 28

/** These are never cut. Everything else finds its own way with the room it is given. */
const WHOLE: ReadonlySet<ObjectKind> = new Set(['photo', 'design', 'video', 'motion'])
const SCREEN_RATIO: Readonly<Record<string, number>> = { desktop: 1280 / 800, tablet: 820 / 1100, mobile: 390 / 844 }

export interface AssetLook {
  kind: ObjectKind
  /** Width over height, where it has to stay what it is. */
  ratio: number | null
  /** Whether it needs its name under it, because it does not say it itself. */
  named: boolean
}

export function assetLook(asset: AssetDTO): AssetLook {
  const kind = objectKind(asset)
  const seen = Boolean(pictureUrl(asset))
  const cover = kind === 'audio' && seen
  return { kind, ratio: WHOLE.has(kind) || cover ? objectRatio(asset, kind) : null, named: !speaksForItself(kind) || cover || (kind === 'link' && seen) }
}

function ratioOf(node: CanvasNodeDTO, asset?: AssetDTO): number | null {
  if (node.kind === 'prototype') return SCREEN_RATIO[String(node.meta?.device_type)] ?? SCREEN_RATIO.desktop
  return node.kind === 'asset' && asset ? assetLook(asset).ratio : null
}

const seen = new WeakMap<CanvasNodeDTO, { asset?: AssetDTO; shown: CanvasNodeDTO }>()

/**
 * A card as large as it really is. A picture keeps its proportions: it takes as much of its place as it can, and its place
 * ends where the picture does, so that lines, guides and the frame around what is chosen all meet the picture itself.
 */
export function asShown(node: CanvasNodeDTO, asset?: AssetDTO): CanvasNodeDTO {
  const had = seen.get(node)
  if (had && had.asset === asset) return had.shown
  const ratio = node.collapsed ? null : ratioOf(node, asset)
  let shown = node
  if (ratio) {
    const w = Math.round(Math.min(node.w || 260, (effectiveNodeHeight(node) - CAPTION) * ratio))
    const h = Math.round(w / ratio) + CAPTION
    if (w !== node.w || h !== node.h) shown = { ...node, w, h }
  }
  seen.set(node, { asset, shown })
  return shown
}

/** The place a new picture gets: whole, and neither a stamp nor a wall. */
export function placeFor(asset: AssetDTO, width = 280, tallest = 360): { w: number; h: number } {
  const { ratio } = assetLook(asset)
  if (!ratio) return { w: width, h: 200 }
  const w = Math.min(width, tallest * ratio)
  return { w: Math.round(w), h: Math.round(w / ratio) + CAPTION }
}

/** The ground of a group. What stands on it takes the same, so that no line runs through words. */
export function groundOf(group?: CanvasNodeDTO): string {
  if (!group) return 'var(--bg-canvas)'
  const { swatch } = canvasTint(group.color, group.kind)
  return swatch ? `color-mix(in srgb, ${swatch.hex} 11%, var(--bg-canvas))` : 'color-mix(in oklab, var(--ink) 4%, var(--bg-canvas))'
}

/** Who stands for a card that cannot be seen: the folded group it went into. */
export function foldedAway(nodes: readonly CanvasNodeDTO[]): Map<string, CanvasNodeDTO> {
  const away = new Map<string, CanvasNodeDTO>()
  for (const group of nodes) {
    if (group.kind !== 'frame' || !group.collapsed || !Array.isArray(group.meta?.inside)) continue
    for (const id of group.meta.inside) if (typeof id === 'string' && id !== group.id) away.set(id, group)
  }
  return away
}
