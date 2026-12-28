import { useCallback, useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { getAsset, listCollections } from '../../api/endpoints/vault'
import type { AssetSortMode } from '../../api/types.gen'
import { UNSORTED } from '../../app/rail/RailThumbs'
import { buildLibraryUrl, parseLibraryUrlParams } from '../../app/router'
import { useAssetPages } from '../../state/assetLists'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

/**
 * Data layer of the Library route: URL params, the asset list (loaded page by page), folders,
 * and the asset Quick Look should show (list position or a deep-linked `?asset=` fetch).
 */
export function useLibraryPageData() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const urlParams = useMemo(() => parseLibraryUrlParams(searchParams), [searchParams])
  const setLastQueryMs = useUIStore((s) => s.setLastQueryMs)

  const query = urlParams.q ?? ''
  const sort: AssetSortMode = urlParams.sort ?? 'newest'
  const listParams = useMemo(
    () => ({
      q: [urlParams.view === 'unsorted' && UNSORTED, query].filter(Boolean).join(' ') || undefined,
      collection_id: urlParams.folder || undefined,
      deep: (urlParams.folder && urlParams.deep) || undefined,
      sort,
      reverse: urlParams.reverse,
    }),
    [query, sort, urlParams.deep, urlParams.folder, urlParams.reverse, urlParams.view],
  )

  const { query: assetsQuery, items, total, hasMore, loadMore, loadAhead } = useAssetPages(listParams)

  const foldersQuery = useQuery({
    queryKey: queryKeys.vaultCollections('folder'),
    queryFn: ({ signal }) => listCollections({ kind: 'folder' }, signal),
    staleTime: 30_000,
    retry: false,
  })

  const queryMs = assetsQuery.data?.pages[0]?.query_ms
  useEffect(() => {
    if (queryMs !== undefined) setLastQueryMs(queryMs)
  }, [queryMs, setLastQueryMs])

  const folders = foldersQuery.data?.items ?? []
  const assetListBlocked = assetsQuery.isError && items.length === 0

  const updateUrl = useCallback(
    (patch: Partial<ReturnType<typeof parseLibraryUrlParams>>) => {
      navigate(buildLibraryUrl({ ...urlParams, ...patch }), { replace: true })
    },
    [navigate, urlParams],
  )

  const lightboxIndex = urlParams.asset ? items.findIndex((a) => a.id === urlParams.asset) : -1
  const deepLinkAssetQuery = useQuery({
    queryKey: queryKeys.vaultAsset(urlParams.asset ?? ''),
    queryFn: ({ signal }) => getAsset(urlParams.asset!, signal),
    enabled: Boolean(urlParams.asset && lightboxIndex < 0),
    retry: false,
  })
  const lightboxAsset = lightboxIndex >= 0 ? items[lightboxIndex] : deepLinkAssetQuery.data

  // Quick Look goes on where the loaded pages end.
  const nearEnd = hasMore && lightboxIndex >= 0 && lightboxIndex > items.length - 12
  useEffect(() => { if (nearEnd) loadAhead() })

  return {
    urlParams,
    query,
    updateUrl,
    items,
    total,
    folders,
    isLoading: assetsQuery.isLoading,
    isError: assetListBlocked,
    error: assetsQuery.error ?? foldersQuery.error,
    isPartialError: assetsQuery.isError && items.length > 0,
    isFoldersError: foldersQuery.isError,
    refetch: () => {
      void assetsQuery.refetch()
      void foldersQuery.refetch()
    },
    retryAssets: () => {
      void (assetsQuery.isFetchNextPageError ? assetsQuery.fetchNextPage() : assetsQuery.refetch())
    },
    retryFolders: () => {
      void foldersQuery.refetch()
    },
    lightboxAsset,
    lightboxIndex,
    hasMore,
    loadMore,
    loadAhead,
  }
}
