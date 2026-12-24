import { useMemo } from 'react'
import { keepPreviousData, useInfiniteQuery, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import { listAssets, type ListAssetsParams } from '../api/endpoints/vault'
import type { AssetDTO, ListAssetsResponse } from '../api/types.gen'
import { queryKeys } from './queryClient'

/** The first page fills the first screen. The server sends 200 at most, however many are asked for. */
const FIRST_PAGE = 120
const NEXT_PAGE = 200

/** Pages are cut by position, so an asset that moves down between two requests turns up in both. */
const once = (assets: AssetDTO[]): AssetDTO[] => [...new Map(assets.map((asset) => [asset.id, asset])).values()]

/** A list of assets of any length. Further pages come when somebody asks for them, and the previous list stays until the next one is there. */
export function useAssetPages(params: Omit<ListAssetsParams, 'limit' | 'cursor'>) {
  const query = useInfiniteQuery({
    queryKey: queryKeys.vaultAssetPages(params),
    queryFn: ({ pageParam, signal }) =>
      listAssets({ ...params, limit: pageParam ? NEXT_PAGE : FIRST_PAGE, cursor: pageParam || undefined }, signal),
    initialPageParam: '',
    getNextPageParam: (last) => last.next_cursor || undefined,
    placeholderData: keepPreviousData,
  })
  const pages = query.data?.pages
  const items = useMemo(() => once((pages ?? []).flatMap((page) => page.items ?? [])), [pages])
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query
  return {
    query,
    items,
    total: pages?.at(-1)?.total ?? items.length,
    hasMore: hasNextPage,
    /** What a button does. After an error this tries again. */
    loadMore: () => { if (hasNextPage && !isFetchingNextPage) void fetchNextPage() },
    /** What happens by itself near the end of the list. After an error it waits for somebody to press the button. */
    loadAhead: () => { if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage() },
  }
}

/** Every asset that a list in the cache holds, each of them once. */
export function cachedAssets(client: QueryClient): AssetDTO[] {
  return once(client
    .getQueriesData<ListAssetsResponse | InfiniteData<ListAssetsResponse>>({ queryKey: queryKeys.vaultAssetsAll })
    .flatMap(([, data]) => (!data ? [] : 'pages' in data ? data.pages : [data]))
    .flatMap((list) => list.items ?? []))
}
