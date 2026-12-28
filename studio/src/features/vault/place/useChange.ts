import { useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { batchAssets } from '../../../api/endpoints/vault'
import { formatActionError } from '../../../api/errorMessage'
import type { BatchAssetsRequest } from '../../../api/types.gen'
import { useI18n } from '../../../i18n'
import { queryKeys } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { refreshFolders, rememberChange } from '../folders/useFolderActions'

export type AssetChange = Omit<BatchAssetsRequest, 'asset_ids' | 'delete'>

/** Changes one asset or many as a single step, with the button that takes it back. `quiet` is for changes that are seen where they are made. */
export function useChange() {
  const qc = useQueryClient()
  const zh = useI18n().locale === 'zh-CN'
  return useCallback(async (ids: readonly string[], change: AssetChange, label: string, quiet = false): Promise<boolean> => {
    const { pushToast } = useUIStore.getState()
    if (!ids.length) return false
    try {
      const res = await batchAssets({ asset_ids: [...ids], ...change })
      refreshFolders(qc, ids)
      void qc.invalidateQueries({ queryKey: queryKeys.tags })
      const many = ids.length > 1 ? (zh ? ` · ${ids.length} 项` : ` · ${ids.length} items`) : ''
      const action = rememberChange(qc, zh, label + many, res.change_id, ids)
      if (!quiet) pushToast({ tone: 'success', title: label + many, action })
      return true
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, zh ? '没有成功，请再试一次' : 'That did not work. Please try again.') })
      return false
    }
  }, [qc, zh])
}

/** Stars for one asset or for many. */
export function useRate() {
  const change = useChange()
  const zh = useI18n().locale === 'zh-CN'
  return useCallback((ids: readonly string[], stars: number) =>
    change(ids, { rating: stars }, stars ? (zh ? `评为 ${stars} 星` : `${stars} star${stars === 1 ? '' : 's'}`) : zh ? '取消评分' : 'Clear the rating'), [change, zh])
}
