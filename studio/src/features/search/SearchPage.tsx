import { useEffect, useMemo, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Clock, FolderPlus, Loader2, Search, X } from 'lucide-react'
import {
  globalSearch,
  searchQueryKeys,
  type SearchHitDTO,
  type SearchScope,
} from '../../api/endpoints/search'
import { getVaultFacets } from '../../api/endpoints/vault'
import { Button } from '../../components/ui/Button'
import { PageFrame } from '../../components/ui/PageFrame'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import {
  countActiveSearchFilters,
  EMPTY_SEARCH_FILTERS,
  SearchFilterPopover,
  type SearchFilterState,
} from './SearchFilterPopover'
import { SearchResultCard } from './SearchResultCard'

const RECENT_STORAGE_KEY = 'weft-recent-searches'
const MAX_RECENT = 8

function loadRecentSearches(): string[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(RECENT_STORAGE_KEY) : null
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : []
  } catch {
    return []
  }
}

function saveRecentSearches(items: string[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_RECENT)))
    }
  } catch {
    // Ignore storage quota errors.
  }
}

function parseScope(raw: string | null): SearchScope {
  const valid: readonly SearchScope[] = [
    'all',
    'assets',
    'tasks',
    'topics',
    'projects',
    'digests',
    'tags',
  ]
  return raw && valid.includes(raw as SearchScope) ? (raw as SearchScope) : 'all'
}

export function SearchPage() {
  const { t } = useI18n()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const openSmartFolderModal = useUIStore((s) => s.openSmartFolderModal)

  const urlQuery = searchParams.get('q') ?? ''
  const urlScope = parseScope(searchParams.get('scope'))

  const [draft, setDraft] = useState(urlQuery)
  const [lastUrlQuery, setLastUrlQuery] = useState(urlQuery)
  if (urlQuery !== lastUrlQuery) {
    setLastUrlQuery(urlQuery)
    setDraft(urlQuery)
  }

  const [filters, setFilters] = useState<SearchFilterState>(EMPTY_SEARCH_FILTERS)
  const [recentCleared, setRecentCleared] = useState(false)
  const [storedRecent, setStoredRecent] = useState<string[]>(() => loadRecentSearches())

  const facetsQuery = useQuery({
    queryKey: queryKeys.vaultFacets,
    queryFn: ({ signal }) => getVaultFacets(signal),
    staleTime: 30_000,
  })

  const activeQuery = urlQuery.trim()
  const activeFilterCount = countActiveSearchFilters(filters)
  const shouldFetch = Boolean(activeQuery || activeFilterCount > 0 || urlScope !== 'all')

  const recent = useMemo(() => {
    if (recentCleared && !activeQuery) return []
    if (!activeQuery) return storedRecent
    return [activeQuery, ...storedRecent.filter((item) => item !== activeQuery)].slice(
      0,
      MAX_RECENT,
    )
  }, [activeQuery, recentCleared, storedRecent])

  useEffect(() => {
    if (!activeQuery) return
    saveRecentSearches(recent)
  }, [activeQuery, recent])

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

  const commitSearch = (nextQ: string, nextScope: SearchScope = urlScope) => {
    const clean = nextQ.trim()
    if (clean) {
      setRecentCleared(false)
      setStoredRecent((prev) => {
        const next = [clean, ...prev.filter((item) => item !== clean)].slice(0, MAX_RECENT)
        saveRecentSearches(next)
        return next
      })
    }
    const sp = new URLSearchParams()
    if (clean) sp.set('q', clean)
    if (nextScope !== 'all') sp.set('scope', nextScope)
    setSearchParams(sp, { replace: true })
  }

  const buildSmartFolderExpr = (): string => {
    const parts: string[] = []
    if (activeQuery) parts.push(activeQuery)
    if (filters.stage) parts.push(`stage:${filters.stage}`)
    if (filters.media_kind) parts.push(`type:${filters.media_kind}`)
    if (filters.source) parts.push(`source:${filters.source}`)
    if (filters.min_rating > 0) parts.push(`rating:>=${filters.min_rating}`)
    if (filters.color) parts.push(`color:${filters.color}`)
    return parts.join(' ').trim()
  }

  const counts = searchQuery.data?.counts
  const hits = searchQuery.data?.hits ?? []
  const total = searchQuery.data?.total ?? 0

  const scopeOptions = useMemo(
    () =>
      [
        { value: 'all' as SearchScope, label: t('search.scopeAll'), count: shouldFetch ? total : undefined, testId: 'search-scope-all' },
        { value: 'assets' as SearchScope, label: t('search.scopeAssets'), count: counts?.assets, testId: 'search-scope-assets' },
        { value: 'tasks' as SearchScope, label: t('search.scopeTasks'), count: counts?.tasks, testId: 'search-scope-tasks' },
        { value: 'topics' as SearchScope, label: t('search.scopeTopics'), count: counts?.topics, testId: 'search-scope-topics' },
        { value: 'projects' as SearchScope, label: t('search.scopeProjects'), count: counts?.projects, testId: 'search-scope-projects' },
        { value: 'digests' as SearchScope, label: t('search.scopeDigests'), count: counts?.digests, testId: 'search-scope-digests' },
        { value: 'tags' as SearchScope, label: t('search.scopeTags'), count: counts?.tags, testId: 'search-scope-tags' },
      ] as const,
    [counts, shouldFetch, t, total],
  )

  const handleOpenHit = (hit: SearchHitDTO) => {
    if (hit.route) navigate(hit.route)
  }

  return (
    <PageFrame
      testId="search-page"
      title={t('search.title')}
      subtitle={t('search.subtitle')}
      bottomClearance
      actions={
        !daemonReadonly && (activeQuery || activeFilterCount > 0) ? (
          <Button
            size="sm"
            variant="secondary"
            data-testid="search-save-smart-folder"
            onClick={() =>
              openSmartFolderModal({
                kind: 'smart',
                initialName: activeQuery || undefined,
                initialQuery: buildSmartFolderExpr(),
              })
            }
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>{t('search.saveAsSmartFolder')}</span>
          </Button>
        ) : undefined
      }
      toolbar={
        <div className="flex w-full flex-col gap-2.5">
          {/* Large Spotlight Input + Zero-Shift Downward Filter Popover */}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              commitSearch(draft, urlScope)
            }}
            className="flex w-full items-center gap-2"
          >
            <div className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] px-3.5 shadow-2xs transition-colors focus-within:border-[var(--line-strong)]">
              <Search className="h-4 w-4 shrink-0 text-[var(--ink-3)]" />
              <input
                data-testid="search-page-input"
                value={draft}
                onChange={(e) => {
                  const val = e.target.value
                  setDraft(val)
                  commitSearch(val, urlScope)
                }}
                placeholder={t('search.inputPlaceholder')}
                className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
              />
              {draft && (
                <button
                  type="button"
                  aria-label={t('common.clear')}
                  onClick={() => {
                    setDraft('')
                    commitSearch('', urlScope)
                  }}
                  className="rounded-full p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <SearchFilterPopover
              filters={filters}
              paletteColors={facetsQuery.data?.top_colors}
              onChange={setFilters}
              onReset={() => setFilters(EMPTY_SEARCH_FILTERS)}
            />
          </form>

          {/* Entity Scope SegmentedPill with live counts */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="overflow-x-auto">
              <SegmentedPill
                size="xs"
                value={urlScope}
                onChange={(next) => commitSearch(draft, next)}
                options={scopeOptions}
                ariaLabel={t('search.scopeAria')}
              />
            </div>
            {shouldFetch && !searchQuery.isFetching && (
              <span className="font-mono text-[11px] text-[var(--ink-3)] tabular-nums">
                {t('search.resultsCount', { count: hits.length })}
              </span>
            )}
          </div>
        </div>
      }
    >
      <div className="mx-auto max-w-4xl space-y-4 pb-24">
        {/* Recent Searches */}
        {recent.length > 0 && (
          <div data-testid="search-recent-bar" className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-3)]">
              <Clock className="h-3 w-3" />
              <span>{t('search.recentTitle')}</span>
            </span>
            {recent.map((term) => (
              <button
                key={term}
                type="button"
                data-testid={`search-recent-pill-${term}`}
                onClick={() => {
                  setDraft(term)
                  commitSearch(term, urlScope)
                }}
                className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
              >
                {term}
              </button>
            ))}
            <button
              type="button"
              data-testid="search-recent-clear"
              onClick={() => {
                setRecentCleared(true)
                setStoredRecent([])
                saveRecentSearches([])
              }}
              className="px-1.5 text-[11px] text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
            >
              {t('search.clearRecent')}
            </button>
          </div>
        )}

        {/* Results */}
        {!shouldFetch ? (
          <div className="rounded-[14px] border border-dashed border-[var(--line)] bg-[var(--bg-surface)]/50 px-6 py-14 text-center text-xs text-[var(--ink-3)]">
            {t('search.emptyPrompt')}
          </div>
        ) : searchQuery.isFetching && hits.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-14 text-xs text-[var(--ink-3)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{t('search.instantSearching')}</span>
          </div>
        ) : hits.length === 0 ? (
          <div
            data-testid="search-empty-results"
            className="rounded-[14px] border border-dashed border-[var(--line)] bg-[var(--bg-surface)]/50 px-6 py-14 text-center text-xs text-[var(--ink-3)]"
          >
            {t('search.emptyResults')}
          </div>
        ) : (
          <div data-testid="search-results-list" className="space-y-2">
            {hits.map((hit) => (
              <SearchResultCard
                key={`${hit.entity_kind}-${hit.id}`}
                hit={hit}
                query={activeQuery}
                onOpen={handleOpenHit}
              />
            ))}
          </div>
        )}
      </div>
    </PageFrame>
  )
}
