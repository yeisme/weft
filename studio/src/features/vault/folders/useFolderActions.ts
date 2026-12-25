import { useMemo } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { redoChange, undoChange } from '../../../api/endpoints/changes'
import { moveCollections, pinCollections, placeQueryKeys } from '../../../api/endpoints/folders'
import { putInTrash, restoreTrash, trashQueryKeys } from '../../../api/endpoints/trash'
import { batchAssets, createCollection, patchCollection } from '../../../api/endpoints/vault'
import { formatActionError } from '../../../api/errorMessage'
import type { CollectionDTO, ListCollectionsResponse, UpdateCollectionRequest } from '../../../api/types.gen'
import { useI18n } from '../../../i18n'
import { queryKeys } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { StepGone, useUndoStore, type UndoEntryInput } from '../../../state/undoStore'
import { undoTrouble } from '../../../state/undoTrouble'
import { moved, pinned, topmost } from './folderOrder'
import { useFolderTree } from './folderStore'

/** Everything that shows folders, their numbers or what lies in them. */
export function refreshFolders(qc: QueryClient, assetIds: readonly string[] = []): void {
  for (const queryKey of [
    queryKeys.vaultCollectionsAll, queryKeys.vaultFacets, queryKeys.vaultAssetsAll, queryKeys.changes, placeQueryKeys.all, trashQueryKeys.all,
    ...assetIds.map((id) => queryKeys.vaultAsset(id)),
  ]) void qc.invalidateQueries({ queryKey })
}

const remember = (step: UndoEntryInput) => useUndoStore.getState().push({ scope: 'vault', ...step })

/** One step that the server can take back and do again. Gives the button that takes it back. */
export function rememberChange(qc: QueryClient, zh: boolean, label: string, changeId: string | undefined, assetIds: readonly string[] = []) {
  if (!changeId) return
  const step = (run: typeof undoChange | typeof redoChange) => async () => {
    const res = await run(changeId)
    refreshFolders(qc, assetIds)
    if (res?.restored_count === 0) throw new StepGone(zh ? '没有可以恢复的：之后被永久删除，或者又改过了' : 'Nothing is left to bring back: it was deleted for good or changed since')
  }
  const id = remember({ label, serverChangeId: changeId, undo: step(undoChange), redo: step(redoChange) })
  return {
    label: zh ? '撤销' : 'Undo',
    run: () => void useUndoStore.getState().undoStep(id).catch((err: unknown) =>
      useUIStore.getState().pushToast(undoTrouble(err, zh ? '没能撤销' : 'Could not undo that'))),
  }
}

function makeActions(qc: QueryClient, zh: boolean) {
  const { pushToast } = useUIStore.getState()
  const failed = (err: unknown) => pushToast({ tone: 'error', ...formatActionError(err, zh ? '没有成功，请再试一次' : 'That did not work. Please try again.') })
  const lists = { queryKey: queryKeys.vaultCollectionsAll }

  /** Shows the outcome at once and goes back to what the server says when it says no. */
  async function apply<T>(guess: (all: CollectionDTO[]) => CollectionDTO[], run: () => Promise<T>): Promise<T | undefined> {
    const before = qc.getQueriesData<ListCollectionsResponse>(lists)
    await qc.cancelQueries(lists)
    qc.setQueriesData<ListCollectionsResponse>(lists, (old) => old && { ...old, items: guess(old.items) })
    try {
      return await run()
    } catch (err) {
      for (const [key, data] of before) qc.setQueryData(key, data)
      failed(err)
    }
  }

  const patch = async (folder: CollectionDTO, change: UpdateCollectionRequest, label: string) => {
    const was: UpdateCollectionRequest = Object.fromEntries(Object.keys(change).map((key) => [key, folder[key as 'name'] ?? '']))
    const write = async (body: UpdateCollectionRequest) => { await patchCollection(folder.id, body); refreshFolders(qc) }
    const done = await apply((all) => all.map((c) => (c.id === folder.id ? { ...c, ...change } : c)), () => patchCollection(folder.id, change))
    if (!done) return
    refreshFolders(qc)
    remember({ label, undo: () => write(was), redo: () => write(change) })
  }

  return {
    async create(name: string, parentId = ''): Promise<CollectionDTO | undefined> {
      try {
        const made = await createCollection({ name, kind: 'folder', parent_id: parentId || undefined })
        qc.setQueriesData<ListCollectionsResponse>(lists, (old) => old && { ...old, items: [...old.items, made] })
        refreshFolders(qc)
        remember({
          label: zh ? `新建「${name}」` : `New folder “${name}”`,
          undo: async () => { await putInTrash({ folder_ids: [made.id] }); refreshFolders(qc) },
          redo: async () => { await restoreTrash({ folder_ids: [made.id] }); refreshFolders(qc) },
        })
        return made
      } catch (err) {
        failed(err)
      }
    },

    rename: (folder: CollectionDTO, name: string) => patch(folder, { name }, zh ? `改名为「${name}」` : `Rename to “${name}”`),
    describe: (folder: CollectionDTO, note: string) => patch(folder, { note }, zh ? `改「${folder.name}」的说明` : `Edit the note of “${folder.name}”`),

    async recolor(folders: readonly CollectionDTO[], color: string) {
      for (const folder of folders) {
        await patch(folder, { color }, zh ? `改「${folder.name}」的颜色` : `Colour “${folder.name}”`)
      }
    },

    async move(all: readonly CollectionDTO[], ids: readonly string[], parentId: string, beforeId?: string) {
      const going = topmost(all, ids)
      if (!going.length) return
      const res = await apply((list) => moved(list, going, parentId, beforeId), () => moveCollections({ ids: going, parent_id: parentId, before_id: beforeId }))
      if (!res) return
      const name = all.find((c) => c.id === going[0])?.name ?? ''
      rememberChange(qc, zh, going.length > 1 ? (zh ? `移动 ${going.length} 个文件夹` : `Move ${going.length} folders`) : zh ? `移动「${name}」` : `Move “${name}”`, res.change_id)
      refreshFolders(qc)
    },

    async pin(ids: readonly string[], on: boolean, beforeId?: string) {
      const res = await apply((list) => pinned(list, ids, on, beforeId), () => pinCollections({ ids: [...ids], pinned: on, before_id: beforeId }))
      if (!res) return
      rememberChange(qc, zh, on ? (zh ? '置顶' : 'Pin') : zh ? '取消置顶' : 'Unpin', res.change_id)
      refreshFolders(qc)
    },

    /** Files assets. Coming from another folder they leave it, unless `keep` says that they stay in both. */
    async file(assetIds: readonly string[], to: CollectionDTO, from?: string, keep = false) {
      const leave = from && from !== to.id && !keep ? from : undefined
      try {
        const res = await batchAssets({ asset_ids: [...assetIds], add_collection_id: to.id, remove_collection_id: leave })
        useFolderTree.getState().used(to.id)
        refreshFolders(qc, assetIds)
        const many = assetIds.length > 1
        const title = zh ? `${leave ? '已移到' : '已放进'}「${to.name}」${many ? ` · ${assetIds.length} 项` : ''}` : `${leave ? 'Moved to' : 'Added to'} “${to.name}”${many ? ` · ${assetIds.length} items` : ''}`
        pushToast({ tone: 'success', title, action: rememberChange(qc, zh, title, res.change_id, assetIds) })
      } catch (err) {
        failed(err)
      }
    },

    /** They stay in the library and in their other folders. */
    async takeOut(assetIds: readonly string[], from: CollectionDTO) {
      try {
        const res = await batchAssets({ asset_ids: [...assetIds], remove_collection_id: from.id })
        refreshFolders(qc, assetIds)
        const many = assetIds.length > 1 ? ` · ${assetIds.length}` : ''
        const title = zh ? `已移出「${from.name}」${many && `${many} 项`}` : `Taken out of “${from.name}”${many && `${many} items`}`
        pushToast({ tone: 'success', title, action: rememberChange(qc, zh, title, res.change_id, assetIds) })
      } catch (err) {
        failed(err)
      }
    },
  }
}

export type FolderActions = ReturnType<typeof makeActions>

/** What can be done to folders, in one place: at once on screen, on the server, and as one step to undo. */
export function useFolderActions(): FolderActions {
  const qc = useQueryClient()
  const zh = useI18n().locale === 'zh-CN'
  return useMemo(() => makeActions(qc, zh), [qc, zh])
}
