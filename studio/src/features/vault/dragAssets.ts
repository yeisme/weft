import type { DragEvent } from 'react'
import type { AssetDTO } from '../../api/types.gen'
import { attachDragStackGhost } from './DragStackGhost'
import { markInternalDragStart, writeAssetDragPayload } from './dragPayload'
import { beginDrag } from './dragSession'

/** Starts to carry an asset, with everything that is picked along with it. Gives back what takes the picture at the pointer away again. */
export function dragAssets(e: DragEvent<HTMLElement>, asset: AssetDTO, stack: readonly AssetDTO[], from: { folderId?: string; trashed?: boolean } = {}, label = asset.title): () => void {
  const ids = stack.map((item) => item.id)
  if (from.trashed) {
    // Only the side bar takes things from the trash. Without the usual payload nothing else feels meant.
    markInternalDragStart()
    e.dataTransfer.setData('text/plain', asset.title || asset.id)
    e.dataTransfer.effectAllowed = 'move'
  } else writeAssetDragPayload(e.dataTransfer, ids, asset.id)
  beginDrag({ kind: from.trashed ? 'trashed' : 'assets', assetIds: ids, folderIds: [], from: from.folderId, name: ids.length === 1 ? asset.title : undefined })
  return attachDragStackGhost(e, [asset, ...stack.filter((item) => item.id !== asset.id)], label)
}
