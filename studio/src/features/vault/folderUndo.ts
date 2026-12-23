import type { QueryClient } from '@tanstack/react-query'
import { isWeftAPIError } from '../../api/client'
import { redoChange, undoChange } from '../../api/endpoints/changes'
import { addCollectionItem, deleteCollection, getCollection, removeCollectionItem } from '../../api/endpoints/vault'
import { queryKeys } from '../../state/queryClient'
import { dispatchRegisterUndo } from '../../state/undoStore'

function refreshFolderViews(qc: QueryClient, assetIds: readonly string[] = []): void {
  for (const queryKey of [
    queryKeys.vaultCollectionsAll,
    queryKeys.vaultFacets,
    queryKeys.vaultAssetsAll,
    queryKeys.changes,
    ...assetIds.map((id) => queryKeys.vaultAsset(id)),
  ]) {
    void qc.invalidateQueries({ queryKey })
  }
}

/**
 * Delete a folder or smart folder. The daemon keeps a snapshot and answers with `change_id`, which undo
 * and redo replay. Without one (an older daemon) no undo is registered: creating a folder of the same
 * name would look like a restore while its members and subfolders stayed gone.
 */
export async function deleteFolderWithUndo(qc: QueryClient, folderId: string, label: string): Promise<void> {
  const { change_id: changeId } = await deleteCollection(folderId)
  refreshFolderViews(qc)
  if (!changeId) return
  dispatchRegisterUndo({
    label,
    scope: 'vault',
    serverChangeId: changeId,
    undo: async () => {
      await undoChange(changeId)
      refreshFolderViews(qc)
    },
    redo: async () => {
      await redoChange(changeId)
      refreshFolderViews(qc)
    },
  })
}

/** Taking out an asset the creator already removed is not a failure. */
function ignoreMissing(err: unknown): void {
  if (!isWeftAPIError(err) || err.status !== 404) throw err
}

/**
 * File dropped assets into a folder as one undo step. Assets the folder already holds are skipped:
 * adding one again would reset its position, and undo must never take it out. If some additions fail,
 * the ones that landed stay undoable and the first failure is thrown.
 */
export async function fileAssetsIntoFolder(
  qc: QueryClient,
  folderId: string,
  assetIds: readonly string[],
  label: string,
): Promise<void> {
  // Read from the daemon, not the cache: a stale member list would let undo remove an older member.
  const held = new Set((await getCollection(folderId)).items?.map((item) => item.asset_id))
  const wanted = [...new Set(assetIds)].filter((id) => !held.has(id))
  const results = await Promise.allSettled(wanted.map((id) => addCollectionItem(folderId, id)))
  const added = wanted.filter((_, index) => results[index]?.status === 'fulfilled')
  refreshFolderViews(qc, added)
  if (added.length > 0) {
    dispatchRegisterUndo({
      label,
      scope: 'vault',
      undo: async () => {
        await Promise.all(added.map((id) => removeCollectionItem(folderId, id).catch(ignoreMissing)))
        refreshFolderViews(qc, added)
      },
      redo: async () => {
        await Promise.all(added.map((id) => addCollectionItem(folderId, id)))
        refreshFolderViews(qc, added)
      },
    })
  }
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) throw failed.reason
}
