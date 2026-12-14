import type { QueryClient } from '@tanstack/react-query'
import { redoChange, undoChange } from '../../api/endpoints/changes'
import { queryKeys } from '../../state/queryClient'
import { dispatchRegisterUndo } from '../../state/undoStore'

/**
 * Register one undo entry per server change produced by `POST /api/v1/tags:apply-classify`
 * (group creation, rename, merge, colour assignment). The server change log is authoritative, so a
 * single ⌘Z runs `changes:undo` for the most recent applied item and a ⇧⌘Z re-runs `changes:redo`.
 * Invalidating the tag/asset caches afterwards keeps every surface in sync with the revert.
 */
export function registerClassifyUndo(
  qc: QueryClient,
  changeIds: readonly string[],
  label: string,
): void {
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: queryKeys.tags })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
    void qc.invalidateQueries({ queryKey: queryKeys.vaultFacets })
    void qc.invalidateQueries({ queryKey: queryKeys.changes })
  }

  for (const changeId of changeIds) {
    if (!changeId) continue
    dispatchRegisterUndo({
      label,
      scope: 'system',
      serverChangeId: changeId,
      undo: async () => {
        await undoChange(changeId)
        invalidate()
      },
      redo: async () => {
        await redoChange(changeId)
        invalidate()
      },
    })
  }
}
