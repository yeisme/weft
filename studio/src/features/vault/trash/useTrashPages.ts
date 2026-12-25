import { useMemo } from 'react'
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { listTrash, trashQueryKeys, type TrashAssetDTO } from '../../../api/endpoints/trash'

/** What lies in the trash, or inside a folder that lies there, page by page. */
export function useTrashPages(inside?: string) {
  const query = useInfiniteQuery({
    queryKey: trashQueryKeys.pages(inside),
    queryFn: ({ pageParam, signal }) => listTrash({ in: inside, limit: pageParam ? 200 : 120, cursor: pageParam || undefined }, signal),
    initialPageParam: '',
    getNextPageParam: (last) => last.next_cursor || undefined,
    placeholderData: keepPreviousData,
  })
  const pages = query.data?.pages
  const items = useMemo(() => [...new Map((pages ?? []).flatMap((page) => page.items ?? []).map((item): [string, TrashAssetDTO] => [item.id, item])).values()], [pages])
  return {
    query, items, folders: pages?.[0]?.folders ?? [], about: pages?.[0],
    loadAhead: () => { if (query.hasNextPage && !query.isFetchingNextPage && !query.isFetchNextPageError) void query.fetchNextPage() },
  }
}
