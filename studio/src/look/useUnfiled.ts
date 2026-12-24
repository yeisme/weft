import { useContext, useEffect, useMemo, useState } from 'react'
import { QueryClientContext } from '@tanstack/react-query'
import type { AssetDTO } from '../api/types.gen'
import { filterUnfiledSparkAssets } from '../features/vault/TriageCardDeck'
import { cachedAssets } from '../state/assetLists'
import { queryKeys } from '../state/queryClient'

/** Loose things among the assets this window has loaded. Follows the cache, which a plain read of it does not. */
export function useUnfiled(enabled: boolean): AssetDTO[] | undefined {
  const client = useContext(QueryClientContext)
  const [assets, setAssets] = useState<AssetDTO[]>([])
  useEffect(() => {
    if (!enabled || !client) return
    let frame = 0
    const read = () => {
      frame = 0
      setAssets(cachedAssets(client))
    }
    read()
    const off = client.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'success' || event.query.queryKey[0] !== queryKeys.vaultAssetsAll[0]) return
      frame ||= requestAnimationFrame(read)
    })
    return () => { off(); cancelAnimationFrame(frame) }
  }, [client, enabled])
  return useMemo(() => (assets.length ? filterUnfiledSparkAssets(assets) : undefined), [assets])
}
