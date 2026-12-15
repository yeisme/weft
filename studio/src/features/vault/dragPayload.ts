/**
 * Library drag payload contract (docs/archive/m18-50-details-blueprint.md §0.3 and #15).
 *
 * - `application/x-weft-asset-id` — single id, kept for every existing drop target.
 * - `application/x-weft-asset-ids` — JSON string array, new in M18. Lane 2 writes it; the left-rail
 *   folder drop target (Lane 1) reads it so a multi-select drag adds every asset.
 */
export const ASSET_ID_MIME = 'application/x-weft-asset-id'
export const ASSET_IDS_MIME = 'application/x-weft-asset-ids'

export function encodeAssetIdsPayload(ids: readonly string[]): string {
  return JSON.stringify(ids)
}

export function decodeAssetIdsPayload(raw: string | null | undefined): string[] | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    const ids = parsed.filter((id): id is string => typeof id === 'string' && id.length > 0)
    return ids.length > 0 ? ids : null
  } catch {
    return null
  }
}

/** Writes both payload types. `ids` always contains the dragged asset, multi-select order preserved. */
export function writeAssetDragPayload(
  dataTransfer: DataTransfer,
  ids: readonly string[],
  draggedId: string,
): void {
  dataTransfer.setData(ASSET_ID_MIME, draggedId)
  dataTransfer.setData(ASSET_IDS_MIME, encodeAssetIdsPayload(ids))
  dataTransfer.setData('text/plain', ids.map((id) => `weft://asset/${id}`).join('\n'))
  dataTransfer.effectAllowed = 'copyLink'
}
