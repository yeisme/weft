/**
 * Library drag payload contract (docs/archive/m18-50-details-blueprint.md §0.3 and #15).
 *
 * - `application/x-weft-asset-id` — single id, kept for every existing drop target.
 * - `application/x-weft-asset-ids` — JSON string array, new in M18. Lane 2 writes it; the left-rail
 *   folder drop target (Lane 1) reads it so a multi-select drag adds every asset.
 */
export const ASSET_ID_MIME = 'application/x-weft-asset-id'
export const ASSET_IDS_MIME = 'application/x-weft-asset-ids'
export const FOLDER_ID_MIME = 'application/x-weft-folder-id'
export const WEFT_ENTITY_MIME = 'application/x-weft-entity'

let internalDragActive = false
let globalResetRegistered = false

function isInternalAssetUriList(raw: string): boolean {
  if (!raw) return false
  const origin = typeof window !== 'undefined' ? window.location?.origin : ''
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    if (trimmed.startsWith('/api/v1/vault/assets')) return true
    try {
      const url = new URL(trimmed)
      if (!url.pathname.includes('/api/v1/vault/assets')) continue
      if (
        url.hostname === 'localhost' ||
        url.hostname === '127.0.0.1' ||
        url.hostname === '::1' ||
        url.hostname === '[::1]' ||
        (origin && url.origin === origin)
      ) {
        return true
      }
    } catch {
      // Ignore malformed URI lines
    }
  }
  return false
}

function ensureGlobalDragResetListeners(): void {
  if (globalResetRegistered || typeof window === 'undefined') return
  globalResetRegistered = true
  window.addEventListener(
    'dragend',
    () => {
      internalDragActive = false
    },
    true,
  )
  window.addEventListener(
    'drop',
    () => {
      if (!internalDragActive) return
      queueMicrotask(() => {
        internalDragActive = false
      })
    },
    true,
  )
}

export function markInternalDragStart(): void {
  ensureGlobalDragResetListeners()
  internalDragActive = true
}

export function markInternalDragEnd(): void {
  internalDragActive = false
}

export function isInternalDragActive(): boolean {
  return internalDragActive
}

export function isInternalWeftDrag(dt: DataTransfer | null | undefined): boolean {
  if (internalDragActive) return true
  if (!dt) return false
  const types = dt.types ? Array.from(dt.types) : []
  if (
    types.includes(ASSET_ID_MIME) ||
    types.includes(ASSET_IDS_MIME) ||
    types.includes(FOLDER_ID_MIME) ||
    types.includes(WEFT_ENTITY_MIME)
  ) {
    return true
  }
  if (types.includes('text/uri-list')) {
    try {
      if (isInternalAssetUriList(dt.getData('text/uri-list'))) return true
    } catch {
      // Browser may restrict getData during dragenter/dragover
    }
  }
  return false
}

export function resolveDraggedAssetIds(selectedAssetIds: readonly string[], assetId: string): string[] {
  return selectedAssetIds.includes(assetId) ? [...selectedAssetIds] : [assetId]
}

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

/** The asset ids a drop carries: the multi-select list, else the single dragged asset. */
export function readDraggedAssetIds(dataTransfer: DataTransfer): string[] {
  const multi = decodeAssetIdsPayload(dataTransfer.getData(ASSET_IDS_MIME))
  if (multi) return multi
  const single = dataTransfer.getData(ASSET_ID_MIME)
  return single ? [single] : []
}

/** Writes both payload types. `ids` always contains the dragged asset, multi-select order preserved. */
export function writeAssetDragPayload(
  dataTransfer: DataTransfer,
  ids: readonly string[],
  draggedId: string,
): void {
  markInternalDragStart()
  dataTransfer.setData(ASSET_ID_MIME, draggedId)
  dataTransfer.setData(ASSET_IDS_MIME, encodeAssetIdsPayload(ids))
  dataTransfer.setData('text/plain', ids.map((id) => `weft://asset/${id}`).join('\n'))
  dataTransfer.effectAllowed = 'copyLink'
}
