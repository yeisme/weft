import { create } from 'zustand'
import { useCallback } from 'react'
import type { CollectionDTO } from '../../../api/types.gen'
import { useTrash } from './useTrash'

/** Folders that wait for one answer: do their assets go along or not. */
interface Asking { folders: CollectionDTO[]; near: HTMLElement | null }
export const useTrashQuestion = create<{ asking: Asking | null }>(() => ({ asking: null }))

/** The row a folder had in the tree goes away with it. The one that takes its place gets the focus, for whoever works with the keyboard. */
export function keepPlace(near: HTMLElement | null): () => void {
  const tree = near?.closest('[data-folder-tree]')
  const row = near?.closest<HTMLElement>('[data-folder-row]')
  if (!tree || !row) return () => {}
  const rows = () => [...tree.querySelectorAll<HTMLElement>('[data-folder-row]')]
  const at = rows().indexOf(row)
  return () => {
    let frames = 60
    const look = () => {
      if (row.isConnected) { if (frames-- > 0) requestAnimationFrame(look) }
      else if (document.activeElement === document.body) (rows()[at] ?? rows().at(-1))?.focus()
    }
    requestAnimationFrame(look)
  }
}

/**
 * Puts folders in the trash. An empty folder or a smart one just goes. With assets in it, somebody has to say whether they go
 * along, and is asked right where the folder was.
 */
export function useTrashFolders() {
  const trash = useTrash()
  return useCallback(async (folders: readonly CollectionDTO[], near: HTMLElement | null) => {
    const holds = folders.some((c) => c.kind !== 'smart' && (c.deep_count ?? c.item_count) > 0)
    if (holds) return useTrashQuestion.setState({ asking: { folders: [...folders], near } })
    const back = keepPlace(near)
    if (await trash.put({ folder_ids: folders.map((c) => c.id) }, folders.length === 1 ? folders[0].name : undefined)) back()
  }, [trash])
}
