import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  globalSearch,
  searchQueryKeys,
  type SearchScope,
} from '../../api/endpoints/search'
import { getVaultFacets } from '../../api/endpoints/vault'
import { queryKeys } from '../../state/queryClient'
import {
  countActiveSearchFilters,
  EMPTY_SEARCH_FILTERS,
  type SearchFilterState,
} from './searchFilters'

export const RECENT_STORAGE_KEY = 'weft-recent-searches'
export const MAX_RECENT = 8

export function loadRecentSearches(): string[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(RECENT_STORAGE_KEY) : null
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : []
  } catch {
    return []
  }
}

export function saveRecentSearches(items: string[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_RECENT)))
    }
  } catch {
    // Ignore storage quota errors.
  }
}

export function parseScope(raw: string | null): SearchScope {
  const valid: readonly SearchScope[] = [
    'all',
    'assets',
    'tasks',
    'topics',
    'projects',
    'prototypes',
    'digests',
    'tags',
  ]
  return raw && valid.includes(raw as SearchScope) ? (raw as SearchScope) : 'all'
}

function buildParams(q: string, scope: SearchScope): URLSearchParams {
  const sp = new URLSearchParams()
  if (q) sp.set('q', q)
  if (scope !== 'all') sp.set('scope', scope)
  return sp
}

export function useGlobalSearch() {
  const [searchParams, setSearchParams] = useSearchParams()

  const urlQuery = searchParams.get('q') ?? ''
  const urlScope = parseScope(searchParams.get('scope'))

  const [draft, setDraft] = useState(urlQuery)
  const [filters, setFilters] = useState<SearchFilterState>(EMPTY_SEARCH_FILTERS)
  const [recentCleared, setRecentCleared] = useState(false)
  const [storedRecent, setStoredRecent] = useState<string[]>(() => loadRecentSearches())

  // Tracks the value last produced by live typing so the URL-sync effect can tell
  // a committed/mount query apart from a keystroke and only record the former.
  const lastTypedRef = useRef<string | null>(null)

  const activeQuery = urlQuery.trim()
  const activeFilterCount = countActiveSearchFilters(filters)
  const shouldFetch = Boolean(activeQuery || activeFilterCount > 0 || urlScope !== 'all')

  const upsertRecent = useCallback((term: string) => {
    const clean = term.trim()
    if (!clean) return
    setStoredRecent((prev) => {
      const next = [clean, ...prev.filter((item) => item !== clean)].slice(0, MAX_RECENT)
      saveRecentSearches(next)
      return next
    })
  }, [])

  // Record recents only for committed queries: mount URL `q`, history navigation,
  // Enter submit, or a recent-pill click. Live typing skips this branch.
  useEffect(() => {
    if (!activeQuery) return
    if (lastTypedRef.current === activeQuery) return
    upsertRecent(activeQuery)
  }, [activeQuery, upsertRecent])

  // Keep the draft in sync when the URL changes from a non-typing source.
  useEffect(() => {
    if (lastTypedRef.current === urlQuery.trim()) return
    setDraft(urlQuery)
  }, [urlQuery])

  const recent = useMemo(() => {
    if (recentCleared && !activeQuery) return []
    if (!activeQuery) return storedRecent
    return [activeQuery, ...storedRecent.filter((item) => item !== activeQuery)].slice(
      0,
      MAX_RECENT,
    )
  }, [activeQuery, recentCleared, storedRecent])

  const paletteQuery = useQuery({
    queryKey: queryKeys.vaultFacets,
    queryFn: ({ signal }) => getVaultFacets(signal),
    staleTime: 30_000,
  })

  const searchParamsObj = useMemo(
    () => ({
      q: activeQuery || undefined,
      scope: urlScope,
      stage: filters.stage || undefined,
      media_kind: filters.media_kind || undefined,
      source: filters.source || undefined,
      min_rating: filters.min_rating > 0 ? filters.min_rating : undefined,
      color: filters.color || undefined,
      limit: 40,
    }),
    [activeQuery, filters, urlScope],
  )

  const searchQuery = useQuery({
    queryKey: searchQueryKeys.query(searchParamsObj),
    queryFn: ({ signal }) => globalSearch(searchParamsObj, signal),
    enabled: shouldFetch,
    placeholderData: keepPreviousData,
    staleTime: 8_000,
    retry: false,
  })

  const runSearch = useCallback(
    (nextQ: string, nextScope: SearchScope = urlScope) => {
      const clean = nextQ.trim()
      lastTypedRef.current = clean
      setSearchParams(buildParams(clean, nextScope), { replace: true })
    },
    [setSearchParams, urlScope],
  )

  const commitSearch = useCallback(
    (nextQ: string, nextScope: SearchScope = urlScope) => {
      const clean = nextQ.trim()
      if (clean) {
        lastTypedRef.current = clean
        setRecentCleared(false)
        upsertRecent(clean)
      }
      setSearchParams(buildParams(clean, nextScope), { replace: true })
    },
    [setSearchParams, upsertRecent, urlScope],
  )

  const clearRecent = useCallback(() => {
    setRecentCleared(true)
    setStoredRecent([])
    saveRecentSearches([])
  }, [])

  const removeRecent = useCallback((term: string) => {
    setStoredRecent((prev) => {
      const next = prev.filter((item) => item !== term)
      saveRecentSearches(next)
      return next
    })
  }, [])

  const setScope = useCallback(
    (next: SearchScope) => commitSearch(draft, next),
    [commitSearch, draft],
  )

  const buildSmartFolderExpr = useCallback((): string => {
    const parts: string[] = []
    if (activeQuery) parts.push(activeQuery)
    if (filters.stage) parts.push(`stage:${filters.stage}`)
    if (filters.media_kind) parts.push(`type:${filters.media_kind}`)
    if (filters.source) parts.push(`source:${filters.source}`)
    if (filters.min_rating > 0) parts.push(`rating:>=${filters.min_rating}`)
    if (filters.color) parts.push(`color:${filters.color}`)
    return parts.join(' ').trim()
  }, [activeQuery, filters])

  return {
    urlQuery,
    urlScope,
    draft,
    setDraft,
    filters,
    setFilters,
    recent,
    recentCleared,
    clearRecent,
    removeRecent,
    commitSearch,
    recordRecent: upsertRecent,
    runSearch,
    searchQuery,
    hits: searchQuery.data?.hits ?? [],
    counts: searchQuery.data?.counts,
    total: searchQuery.data?.total ?? 0,
    shouldFetch,
    activeFilterCount,
    paletteColors: paletteQuery.data?.top_colors,
    buildSmartFolderExpr,
    setScope,
  }
}

export type GlobalSearchState = ReturnType<typeof useGlobalSearch>
