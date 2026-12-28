import { useMemo } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { audioQueryKeys } from '../../../api/endpoints/audio'
import { emptyTrash, putInTrash, restoreTrash, setTrashSettings, trashQueryKeys, type AutoClearDays, type EmptyTrashRequest, type TrashRequest } from '../../../api/endpoints/trash'
import { formatActionError } from '../../../api/errorMessage'
import type { ListCollectionsResponse } from '../../../api/types.gen'
import { useI18n } from '../../../i18n'
import { queryKeys } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { refreshFolders, rememberChange } from '../folders/useFolderActions'
import { fileSize } from '../FileCover'

export const DROPPED_IN_TRASH = 'weft:dropped-in-trash'

function refresh(qc: QueryClient, assetIds: readonly string[] = []) {
  refreshFolders(qc, assetIds)
  for (const queryKey of [queryKeys.tags, queryKeys.insights, audioQueryKeys.all]) void qc.invalidateQueries({ queryKey })
}

/** What went or came back, the way somebody would say it. `name` is used when it was one thing, or one folder with what lay in it. */
function said(zh: boolean, assets: number, folders: number, name?: string): string {
  if (name && assets + folders === 1) return zh ? `「${name}」` : `“${name}”`
  if (name && folders === 1) return zh ? `「${name}」和里面的 ${assets} 个素材` : `“${name}” and the ${assets} item${assets === 1 ? '' : 's'} in it`
  const parts = [
    folders > 0 && (zh ? `${folders} 个文件夹` : `${folders} folder${folders === 1 ? '' : 's'}`),
    assets > 0 && (zh ? `${assets} 个素材` : `${assets} item${assets === 1 ? '' : 's'}`),
  ].filter(Boolean)
  return parts.join(zh ? '和 ' : ' and ')
}

function makeTrash(qc: QueryClient, zh: boolean) {
  const ui = useUIStore.getState
  const failed = (err: unknown) => ui().pushToast({ tone: 'error', ...formatActionError(err, zh ? '没有成功，请再试一次' : 'That did not work. Please try again.') })
  const letGo = (ids: readonly string[]) => {
    const { selectedAssetId, selectedAssetIds, setSelectedAssetId, setSelectedAssetIds } = ui()
    if (selectedAssetId && ids.includes(selectedAssetId)) setSelectedAssetId(null)
    const rest = selectedAssetIds.filter((id) => !ids.includes(id))
    if (rest.length !== selectedAssetIds.length) setSelectedAssetIds(rest)
  }

  return {
    /** Puts things in the trash. Nobody is asked: one press on undo, or a look into the trash, brings them back. */
    async put(what: TrashRequest, name?: string): Promise<boolean> {
      try {
        const res = await putInTrash(what)
        if (!res.asset_ids.length && !res.folder_ids.length) return false
        letGo(res.asset_ids)
        // They are gone from the side bar at once, not only when the list has been read again.
        if (res.folder_ids.length) qc.setQueriesData<ListCollectionsResponse>({ queryKey: queryKeys.vaultCollectionsAll }, (old) => old && { ...old, items: old.items.filter((c) => !res.folder_ids.includes(c.id)) })
        refresh(qc, res.asset_ids)
        // Subfolders go along with their folder, so the folders that were asked for are the ones to name.
        const what0 = said(zh, res.asset_ids.length, what.folder_ids?.length ?? 0, name)
        const title = zh ? `${what0}已移到回收站` : `Moved ${what0} to the trash`
        ui().pushToast({
          tone: 'success', title, action: rememberChange(qc, zh, title, res.change_id, res.asset_ids),
          description: res.kept_assets ? (zh ? `${res.kept_assets} 个素材还在别的文件夹里，留下了` : `${res.kept_assets} stayed because they are in another folder too`) : undefined,
        })
        return true
      } catch (err) {
        failed(err)
        return false
      }
    },

    /** Back to where it was, or into the folder it is dropped on. */
    async restore(what: { asset_ids?: string[]; folder_ids?: string[]; all?: boolean; into?: { id: string; name: string } }, name?: string) {
      try {
        const res = await restoreTrash({ asset_ids: what.asset_ids, folder_ids: what.folder_ids, all: what.all, into: what.into?.id })
        refresh(qc, res.restored_ids)
        const what0 = said(zh, res.restored_count, what.all ? res.restored_folder_ids.length : what.folder_ids?.length ?? 0, name)
        const title = what.into ? (zh ? `${what0}已放回，并放进「${what.into.name}」` : `Put ${what0} back into “${what.into.name}”`) : zh ? `${what0}已放回原处` : `Put ${what0} back`
        ui().pushToast({ tone: 'success', title, action: rememberChange(qc, zh, title, res.change_id, res.restored_ids) })
      } catch (err) {
        failed(err)
      }
    },

    /** For good. The caller has asked first. */
    async destroy(what: EmptyTrashRequest) {
      try {
        const res = await emptyTrash(what)
        refresh(qc)
        const what0 = said(zh, res.asset_count, res.folder_count)
        ui().pushToast({
          tone: 'success',
          title: what0 ? (zh ? `已永久删除${what0}` : `Deleted ${what0} for good`) : zh ? '没有可以删除的' : 'There was nothing to delete',
          description: [
            res.freed_bytes > 0 && (zh ? `腾出 ${fileSize(res.freed_bytes)}` : `Freed ${fileSize(res.freed_bytes)}`),
            res.kept.length > 0 && (zh ? `${res.kept.length} 个是成品的凭证，留在回收站` : `${res.kept.length} stay as evidence of a render`),
          ].filter(Boolean).join(zh ? '；' : '. ') || undefined,
        })
      } catch (err) {
        failed(err)
      }
    },

    async clearAfter(days: AutoClearDays) {
      try {
        await setTrashSettings(days)
        void qc.invalidateQueries({ queryKey: trashQueryKeys.all })
      } catch (err) {
        failed(err)
      }
    },
  }
}

export type TrashActions = ReturnType<typeof makeTrash>

export function useTrash(): TrashActions {
  const qc = useQueryClient()
  const zh = useI18n().locale === 'zh-CN'
  return useMemo(() => makeTrash(qc, zh), [qc, zh])
}
