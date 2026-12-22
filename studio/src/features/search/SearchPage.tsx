import { useCallback, useMemo } from 'react'
import './searchCraft.css'
import { useNavigate } from 'react-router-dom'
import { Clock, FolderPlus, Search, X } from 'lucide-react'
import type { SearchHitDTO, SearchScope } from '../../api/endpoints/search'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { Skeleton } from '../../components/ui/Skeleton'
import { useI18n } from '../../i18n'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useUIStore } from '../../state/ui'
import { EMPTY_SEARCH_FILTERS, SearchFilterPopover } from './SearchFilterPopover'
import { SearchPreviewPane } from './SearchPreviewPane'
import { SearchResultGroups } from './SearchResultGroups'
import { useSearchCopyT } from './searchCopy'
import { useGlobalSearch } from './useGlobalSearch'
import { useSearchKeyboard } from './useSearchKeyboard'

export function SearchPage() {
  const { locale, t } = useI18n()
  const v = useM20VaultT()
  const sc = useSearchCopyT()
  const navigate = useNavigate()
  const daemonReadonly = useUIStore((s) => s.daemonReadonly)
  const openSmartFolderModal = useUIStore((s) => s.openSmartFolderModal)

  const {
    urlQuery,
    urlScope,
    draft,
    setDraft,
    filters,
    setFilters,
    recent,
    clearRecent,
    removeRecent,
    commitSearch,
    recordRecent,
    runSearch,
    searchQuery,
    hits,
    counts,
    total,
    shouldFetch,
    activeFilterCount,
    paletteColors,
    buildSmartFolderExpr,
    setScope,
  } = useGlobalSearch()

  const activeQuery = urlQuery.trim()

  const handleOpenHit = useCallback(
    (hit: SearchHitDTO) => {
      // Opening a result is a commit: remember the query that led here.
      if (activeQuery) recordRecent(activeQuery)
      if (hit.route) navigate(hit.route)
    },
    [activeQuery, navigate, recordRecent],
  )

  const flatIds = useMemo(() => hits.map((hit) => hit.id), [hits])
  const handleOpenId = useCallback(
    (id: string) => {
      const hit = hits.find((h) => h.id === id)
      if (hit) handleOpenHit(hit)
    },
    [hits, handleOpenHit],
  )

  const { activeId, setActiveId, onKeyDown } = useSearchKeyboard({
    flatIds,
    onOpen: handleOpenId,
    enabled: hits.length > 0,
    onEscape: () => {
      if (draft.trim()) {
        setDraft('')
        runSearch('', urlScope)
        return
      }
      if (activeFilterCount > 0) setFilters(EMPTY_SEARCH_FILTERS)
    },
  })

  const activeHit = useMemo(
    () => hits.find((hit) => hit.id === activeId) ?? hits[0] ?? null,
    [hits, activeId],
  )

  const scopeOptions = useMemo(
    () =>
      [
        { value: 'all' as SearchScope, label: t('search.scopeAll'), count: shouldFetch ? total : undefined, testId: 'search-scope-all' },
        { value: 'assets' as SearchScope, label: t('search.scopeAssets'), count: counts?.assets, testId: 'search-scope-assets' },
        { value: 'tasks' as SearchScope, label: t('search.scopeTasks'), count: counts?.tasks, testId: 'search-scope-tasks' },
        { value: 'topics' as SearchScope, label: t('search.scopeTopics'), count: counts?.topics, testId: 'search-scope-topics' },
        { value: 'projects' as SearchScope, label: t('search.scopeProjects'), count: counts?.projects, testId: 'search-scope-projects' },
        { value: 'prototypes' as SearchScope, label: locale === 'zh-CN' ? '原型' : 'Prototypes', count: counts?.prototypes, testId: 'search-scope-prototypes' },
        { value: 'digests' as SearchScope, label: t('search.scopeDigests'), count: counts?.digests, testId: 'search-scope-digests' },
        { value: 'tags' as SearchScope, label: t('search.scopeTags'), count: counts?.tags, testId: 'search-scope-tags' },
      ] as const,
    [counts, locale, shouldFetch, t, total],
  )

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
        <div className="l8-search-toolbar flex w-full flex-col gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              commitSearch(draft, urlScope)
            }}
            className="flex w-full items-center gap-2"
          >
            <div className="l8-search-input flex h-10 min-w-0 flex-1 items-center gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] px-3.5 shadow-2xs transition-colors focus-within:border-[var(--line-strong)]">
              <Search className="h-4 w-4 shrink-0 text-[var(--ink-3)]" />
              <input
                data-testid="search-page-input"
                value={draft}
                onChange={(e) => {
                  const val = e.target.value
                  setDraft(val)
                  runSearch(val, urlScope)
                }}
                onKeyDown={onKeyDown}
                placeholder={t('search.inputPlaceholder')}
                className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-3)]"
              />
              {draft && (
                <button
                  type="button"
                  aria-label={sc('searchCopy.clearQuery')}
                  onClick={() => {
                    setDraft('')
                    runSearch('', urlScope)
                  }}
                  className="rounded-full p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer max-md:min-h-11 max-md:min-w-11"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <SearchFilterPopover
              filters={filters}
              paletteColors={paletteColors}
              onChange={setFilters}
              onReset={() => setFilters(EMPTY_SEARCH_FILTERS)}
            />
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="overflow-x-auto">
              <SegmentedPill
                size="xs"
                value={urlScope}
                onChange={setScope}
                options={scopeOptions}
                ariaLabel={t('search.scopeAria')}
              />
            </div>
            {shouldFetch && !searchQuery.isFetching && (
              <span className="inline-flex items-center gap-2 font-mono text-[11px] text-[var(--ink-3)] tabular-nums">
                {activeQuery && hits.length > 0 && (
                  <span className="rounded-full bg-[var(--bg-well)] px-2 py-0.5 font-sans text-[10px] text-[var(--ink-2)]">
                    {v('search.fuzzyHint')}
                  </span>
                )}
                <span>{t('search.resultsCount', { count: hits.length })}</span>
              </span>
            )}
          </div>
        </div>
      }
    >
      <div className="mx-auto max-w-5xl space-y-4">
        {recent.length > 0 && (
          <div data-testid="search-recent-bar" className="l8-search-recent flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-3)]">
              <Clock className="h-3 w-3" />
              <span>{t('search.recentTitle')}</span>
            </span>
            {recent.map((term) => (
              <span
                key={term}
                className="inline-flex items-center rounded-full border border-[var(--line)] bg-[var(--bg-surface)] text-[11px] text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)]"
              >
                <button
                  type="button"
                  data-testid={`search-recent-pill-${term}`}
                  onClick={() => {
                    setDraft(term)
                    commitSearch(term, urlScope)
                  }}
                  className="cursor-pointer py-0.5 pl-2.5 pr-1.5"
                >
                  {term}
                </button>
                <button
                  type="button"
                  aria-label={v('searchExt.removeRecent', { term })}
                  onClick={() => removeRecent(term)}
                  className="cursor-pointer rounded-full p-1 text-[var(--ink-3)] hover:text-[var(--ink)]"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
            <button
              type="button"
              data-testid="search-recent-clear"
              onClick={clearRecent}
              className="px-1.5 text-[11px] text-[var(--ink-3)] hover:text-[var(--ink)] cursor-pointer"
            >
              {t('search.clearRecent')}
            </button>
          </div>
        )}

        <div className="l8-search-results @container">
          <div className="grid grid-cols-1 gap-4 pb-24 @min-[800px]:grid-cols-[minmax(0,1fr)_380px]">
            <div className="min-w-0 space-y-3">
              {!shouldFetch ? (
                <EmptyState
                  variant="first-run"
                  icon={<Search className="h-4 w-4" />}
                  title={t('search.emptyPrompt')}
                  body={sc('searchCopy.noQueryBody')}
                />
              ) : searchQuery.isError && !searchQuery.isFetching ? (
                <EmptyState
                  variant="error"
                  testId="search-error"
                  icon={<Search className="h-4 w-4" />}
                  title={sc('searchCopy.errorTitle')}
                  body={sc('searchCopy.errorBody')}
                  action={{
                    label: sc('searchCopy.retry'),
                    onClick: () => void searchQuery.refetch(),
                  }}
                />
              ) : searchQuery.isFetching && hits.length === 0 ? (
                <div
                  data-testid="search-loading"
                  aria-busy="true"
                  className="space-y-3 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
                >
                  <span className="sr-only">{sc('searchCopy.loading')}</span>
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="flex items-start gap-3">
                      <Skeleton shape="circle" w={32} />
                      <div className="min-w-0 flex-1 space-y-2">
                        <Skeleton shape="line" w="55%" h={12} />
                        <Skeleton shape="line" lines={2} h={10} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : hits.length === 0 ? (
                <EmptyState
                  variant="filtered"
                  testId="search-empty-results"
                  title={t('search.emptyResults')}
                  body={sc('searchCopy.noResultsBody')}
                  action={{
                    label: activeFilterCount > 0 ? sc('searchCopy.clearFilters') : t('search.clearRecent'),
                    onClick: () => {
                      if (activeFilterCount > 0) setFilters(EMPTY_SEARCH_FILTERS)
                      else clearRecent()
                    },
                    variant: 'secondary',
                  }}
                />
              ) : (
                <SearchResultGroups
                  hits={hits}
                  query={activeQuery}
                  activeId={activeId}
                  onOpen={handleOpenHit}
                  onHover={setActiveId}
                />
              )}
            </div>

            <SearchPreviewPane
              hit={activeHit}
              query={activeQuery}
              onOpen={handleOpenHit}
              t={t}
            />
          </div>
        </div>
      </div>
    </PageFrame>
  )
}
