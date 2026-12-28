import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import type { CollectionDTO } from '../../../api/types.gen'
import { dragNow } from '../dragSession'
import { canReparentFolder } from '../folderTree'
import { useTrash } from '../trash/useTrash'
import { useFolderTree } from './folderStore'
import type { FolderActions } from './useFolderActions'

export type Spot = { id: string; at: 'into' | 'before' | 'after' } | null

/** How long something has to be held over a closed folder before it opens. */
const SPRING = 620

/**
 * Where a dragged thing would land among the rows. Assets and things from the trash go into a folder. A folder goes into
 * another one, or between two: the upper and the lower quarter of a row mean the gap there.
 */
export function useFolderDrop(folders: readonly CollectionDTO[], actions: FolderActions, readOnly: boolean) {
  const [spot, setSpot] = useState<Spot>(null)
  const trash = useTrash()
  const setOpen = useFolderTree((s) => s.setOpen)
  const spring = useRef<{ id: string; timer: number } | null>(null)

  const relax = useCallback(() => {
    if (spring.current) window.clearTimeout(spring.current.timer)
    spring.current = null
  }, [])
  useEffect(() => relax, [relax])

  const spotFor = (e: DragEvent, folder: CollectionDTO, whole = false): Spot => {
    const drag = dragNow()
    if (!drag || readOnly || drag.smart) return null
    if (drag.kind !== 'folders') return { id: folder.id, at: 'into' }
    if (drag.folderIds.includes(folder.id)) return null
    const box = e.currentTarget.getBoundingClientRect()
    const y = (e.clientY - box.top) / Math.max(1, box.height)
    const at = whole ? 'into' : y < 0.27 ? 'before' : y > 0.73 ? 'after' : 'into'
    const parent = at === 'into' ? folder.id : folder.parent_id ?? ''
    // Never below itself. Staying under the same parent is fine: that is putting folders in order.
    const ok = drag.folderIds.every((id) => parent === (folders.find((c) => c.id === id)?.parent_id ?? '') ? at !== 'into' : canReparentFolder(folders, id, parent))
    return ok ? { id: folder.id, at } : null
  }

  return {
    spot,
    /** `whole`: all of the place means inside, as on a folder that is not a row of a list. */
    row: (folder: CollectionDTO, info: { closed: boolean; after?: string[]; whole?: boolean }) => ({
      onDragOver: (e: DragEvent) => {
        const next = spotFor(e, folder, info.whole)
        if (next) {
          e.preventDefault()
          e.stopPropagation()
          e.dataTransfer.dropEffect = dragNow()?.kind === 'assets' && (e.altKey || !dragNow()?.from) ? 'copy' : 'move'
        }
        setSpot((was) => (was?.id === next?.id && was?.at === next?.at ? was : next))
        if (next?.at !== 'into' || !info.closed) relax()
        else if (spring.current?.id !== folder.id) {
          relax()
          spring.current = { id: folder.id, timer: window.setTimeout(() => setOpen([folder.id], true), SPRING) }
        }
      },
      onDragLeave: (e: DragEvent) => {
        if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return
        relax()
        setSpot((was) => (was?.id === folder.id ? null : was))
      },
      onDrop: (e: DragEvent) => {
        const drag = dragNow()
        const land = spotFor(e, folder, info.whole)
        relax()
        setSpot(null)
        if (!drag || !land) return
        e.preventDefault()
        e.stopPropagation()
        if (drag.kind === 'assets') void actions.file(drag.assetIds, folder, drag.from, e.altKey)
        else if (drag.kind === 'trashed') void trash.restore({ asset_ids: drag.assetIds, folder_ids: drag.folderIds, into: folder }, drag.name)
        else if (land.at === 'into') void actions.move(folders, drag.folderIds, folder.id)
        // Behind it means in front of the next one that stays where it is.
        else void actions.move(folders, drag.folderIds, folder.parent_id ?? '', land.at === 'before' ? folder.id : info.after?.find((id) => !drag.folderIds.includes(id)))
      },
    }),
  }
}
