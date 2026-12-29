import { useCallback, useMemo } from 'react'
import { useQueries, type UseQueryResult } from '@tanstack/react-query'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { getAsset } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { queryKeys } from '../../state/queryClient'

/** Every asset that lies on the board. The page only knows the newest ones, a board keeps what was put on it long ago. */
export function useBoardAssets(nodes: readonly CanvasNodeDTO[], known: readonly AssetDTO[]): Map<string, AssetDTO> {
  const listed = useMemo(() => new Map(known.map((asset) => [asset.id, asset])), [known])
  const missing = useMemo(
    () => [...new Set(nodes.flatMap((node) => (node.kind === 'asset' && node.ref_id && !listed.has(node.ref_id) ? [node.ref_id] : [])))],
    [listed, nodes],
  )
  // Kept, so that the map stays the same one as long as nothing has changed in it.
  const combine = useCallback((results: UseQueryResult<AssetDTO>[]) => {
    const found = results.flatMap((result) => (result.data ? [result.data] : []))
    return found.length ? new Map([...listed, ...found.map((asset) => [asset.id, asset] as const)]) : listed
  }, [listed])
  return useQueries({
    queries: missing.map((id) => ({ queryKey: queryKeys.vaultAsset(id), queryFn: ({ signal }: { signal: AbortSignal }) => getAsset(id, signal), staleTime: 30_000, retry: false })),
    combine,
  })
}
