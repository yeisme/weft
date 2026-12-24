import type { AssetDTO } from '../../api/types.gen'
import { getTileDensity, type TileDensity } from '../../state/libraryZoom'
import type { LibraryViewMode } from '../../state/ui'
import { resolveAssetMediaKind } from './media/mediaKind'

/** Natural aspect of image/video tiles, clamped so one tall poster never stretches a justified row. */
export function tileAspectRatio(asset: AssetDTO): number {
  const kind = resolveAssetMediaKind(asset)
  if (kind === 'document' && asset.blob?.preview === 'ready') {
    const { preview_width: w, preview_height: h } = asset.blob
    if (w && h && w > 0 && h > 0) return Math.max(0.75, Math.min(2.1, w / h))
  }
  if (kind === 'image' || kind === 'video') {
    const w = asset.blob?.width
    const h = asset.blob?.height
    if (w && h && w > 0 && h > 0) {
      return Math.max(0.75, Math.min(2.1, w / h))
    }
    return 1.35
  }
  return 1.28
}

export interface GridMetrics {
  density: TileDensity
  gap: number
  rowHeight: number
  minColWidth: number
}

/** Gap, row height and minimum column width for a tile size at each density and view mode. */
export function computeAdaptiveMetrics(tileSizePx: number, viewMode: LibraryViewMode): GridMetrics {
  const density = getTileDensity(tileSizePx)
  if (viewMode === 'list') {
    return { density, gap: 0, rowHeight: 52, minColWidth: tileSizePx }
  }
  const gap = density === 'compact' ? 7 : density === 'hero' ? 16 : 12
  const minColWidth = viewMode === 'justified' ? Math.round(tileSizePx * 1.04) : tileSizePx
  const heightRatio = density === 'compact' ? 0.9 : density === 'hero' ? 0.84 : 0.92
  const rowHeight = Math.max(112, Math.round(tileSizePx * heightRatio))
  return { density, gap, rowHeight, minColWidth }
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  )
}
