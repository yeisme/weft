import { useCallback, useEffect, useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { getAsset, listAssets, listCollections } from '../../api/endpoints/vault'
import type { AssetSortMode } from '../../api/types.gen'
import { buildLibraryUrl, parseLibraryUrlParams } from '../../app/router'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

const PAGE_SIZE = 120

/**
 * Data layer of the Library route: URL params, the asset list (paged, 120 at a time), folders,
 * and the asset Quick Look should show (list position or a deep-linked `?asset=` fetch).
 */
export function useLibraryPageData() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const urlParams = useMemo(() => parseLibraryUrlParams(searchParams), [searchParams])
  const setLastQueryMs = useUIStore((s) => s.setLastQueryMs)
  const [limit, setLimit] = useState(PAGE_SIZE)

  const query = urlParams.q ?? ''
  const sort: AssetSortMode = urlParams.sort ?? 'newest'
  const listParams = useMemo(
    () => ({
      q: query || undefined,
      collection_id: urlParams.folder || undefined,
      sort,
      limit,
    }),
    [limit, query, sort, urlParams.folder],
  )

  const assetsQuery = useQuery({
    queryKey: queryKeys.vaultAssets(listParams),
    queryFn: ({ signal }) => listAssets(listParams, signal),
    placeholderData: keepPreviousData,
  })

  const foldersQuery = useQuery({
    queryKey: queryKeys.vaultCollections('folder'),
    queryFn: ({ signal }) => listCollections({ kind: 'folder' }, signal),
    staleTime: 30_000,
    retry: false,
  })

  useEffect(() => {
    if (assetsQuery.data?.query_ms !== undefined) {
      setLastQueryMs(assetsQuery.data.query_ms)
    }
  }, [assetsQuery.data?.query_ms, setLastQueryMs])

  const items = useMemo(() => assetsQuery.data?.items ?? [], [assetsQuery.data?.items])
  const total = assetsQuery.data?.total ?? items.length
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
      void assetsQuery.refetch()
    },
    retryFolders: () => {
      void foldersQuery.refetch()
    },
    lightboxAsset,
    lightboxIndex,
    loadMore: () => setLimit((n) => n + PAGE_SIZE),
  }
}
