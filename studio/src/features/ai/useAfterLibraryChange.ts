import { useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '../../state/queryClient'

/** A suggestion was applied or a change undone: everything that shows the library reads it again. */
export function useAfterLibraryChange() {
  const qc = useQueryClient()
  return () => {
    for (const queryKey of [queryKeys.skillRunsAll, queryKeys.changes, queryKeys.vaultAssetsAll, queryKeys.vaultFacets, queryKeys.vaultCollectionsAll, queryKeys.tags, queryKeys.projectsAll, queryKeys.insights]) {
      void qc.invalidateQueries({ queryKey })
    }
  }
}
