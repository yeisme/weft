import type { DragEvent } from 'react'
import type { CollectionDTO } from '../../../api/types.gen'

/** The picture under the pointer while folders are dragged: the row itself, with a number when there are several. */
export function dragFolders(e: DragEvent, folders: readonly CollectionDTO[]) {
  const row = e.currentTarget
  const glyph = row.querySelector('.weft-folder')
  const ghost = document.createElement('div')
  ghost.className = 'weft-folder-ghost'
  if (glyph) ghost.append(glyph.cloneNode(true))
  const name = document.createElement('span')
  name.textContent = folders[0]?.name ?? ''
  ghost.append(name)
  if (folders.length > 1) {
    const count = document.createElement('b')
    count.textContent = String(folders.length)
    ghost.append(count)
  }
  document.body.append(ghost)
  e.dataTransfer.setDragImage?.(ghost, 14, 16)
  setTimeout(() => ghost.remove())
}
