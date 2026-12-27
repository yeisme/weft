import { useCallback, useMemo } from 'react'
import { FolderPlus, Search, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { SearchHitDTO, SearchScope } from '../../api/endpoints/search'
import { Kinds } from '../../components/page/PageBar'
import { Part, Sheet } from '../../components/page/Part'
import { AsyncState } from '../../components/ui/AsyncState'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18n } from '../../i18n'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { useUIStore } from '../../state/ui'
import { useSearchCopyT } from './searchCopy'
import { SearchFilterSheet } from './SearchFilterSheet'
import { EMPTY_SEARCH_FILTERS } from './searchFilters'
import { SEARCH_KINDS } from './searchKinds'
import { SearchPreviewPane } from './SearchPreviewPane'
import { inOrder, SearchResults } from './SearchResults'
import { useGlobalSearch } from './useGlobalSearch'
import { useSearchKeyboard } from './useSearchKeyboard'
import './search.css'

/** Everything that has the words in it. They are typed in the top bar, as everywhere, and the arrow keys go through what is found. */
export function SearchPage() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const v = useM20VaultT()
  const sc = useSearchCopyT()
  const navigate = useNavigate()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const openRules = useUIStore((s) => s.openSmartFolderModal)
  const search = useGlobalSearch()
  const { urlScope, draft, setDraft, filters, setFilters, recent, commitSearch, recordRecent, runSearch, searchQuery, hits, counts, total, shouldFetch, activeFilterCount } = search
  const words = search.urlQuery.trim()

  const open = useCallback((hit: SearchHitDTO) => {
    // Whoever opens a result meant the words that led to it: they are remembered.
    if (words) recordRecent(words)
    if (hit.route) navigate(hit.route)
  }, [navigate, recordRecent, words])
  const found = useMemo(() => inOrder(hits, words), [hits, words])
  const ids = useMemo(() => found.map(({ hit }) => hit.id), [found])
  const openId = useCallback((id: string) => { const hit = hits.find((item) => item.id === id); if (hit) open(hit) }, [hits, open])
  const type = (next: string) => { setDraft(next); runSearch(next, urlScope) }
  const { activeId, setActiveId, onKeyDown } = useSearchKeyboard({
    flatIds: ids, onOpen: openId, enabled: hits.length > 0,
    onEscape: () => { if (!draft.trim() && activeFilterCount > 0) setFilters(EMPTY_SEARCH_FILTERS) },
  })
  const active = (found.find(({ hit }) => hit.id === activeId) ?? found[0])?.hit
  const scopes = SEARCH_KINDS.filter(({ scope }) => (counts?.[scope] ?? 0) > 0 || urlScope === scope)

  return (
    <PageFrame testId="search-page" title={t('search.title')} count={shouldFetch ? total : undefined}
      search={{
        value: draft, onChange: type, label: zh ? '搜素材、任务、话题、文档' : 'Search assets, tasks, topics, documents', testId: 'search-page-input', autoFocus: true,
        onKeyDown: (e) => { onKeyDown(e); if (e.key === 'Enter' && !e.defaultPrevented) commitSearch(draft, urlScope) },
      }}
      toolbar={shouldFetch && scopes.length > 0 && (
        <Kinds<SearchScope> label={t('search.scopeAria')} value={urlScope} onChange={search.setScope}
          options={[{ value: 'all', label: t('search.scopeAll'), count: total, testId: 'search-scope-all' }, ...scopes.map(({ scope, ...name }) => ({ value: scope, label: zh ? name.zh : name.en, count: counts?.[scope], testId: `search-scope-${scope}` }))]} />
      )}
      actions={(
        <>
          <SearchFilterSheet filters={filters} paletteColors={search.paletteColors} onChange={setFilters} />
          {!readOnly && (words || activeFilterCount > 0) && (
            <button type="button" className="weft-tool" data-testid="search-save-smart-folder" aria-label={t('search.saveAsSmartFolder')} onClick={() => openRules({ kind: 'smart', initialName: words || undefined, initialQuery: search.buildSmartFolderExpr() })}><FolderPlus size={16} strokeWidth={1.8} /><span>{t('search.saveAsSmartFolder')}</span></button>
          )}
        </>
      )}>
      {!shouldFetch ? (
        recent.length > 0 ? (
          <Sheet narrow>
            <Part name={t('search.recentTitle')} testId="search-recent-bar" note={sc('searchCopy.noQueryBody')}>
              {recent.map((term) => (
                <div key={term} className="weft-line">
                  <button type="button" className="weft-line-name" data-testid={`search-recent-pill-${term}`} onClick={() => { setDraft(term); commitSearch(term, urlScope) }}>{term}</button>
                  <span className="weft-line-acts"><button type="button" className="weft-icon-btn" data-size="sm" aria-label={v('searchExt.removeRecent', { term })} onClick={() => search.removeRecent(term)}><X size={15} /></button></span>
                </div>
              ))}
              <button type="button" className="weft-more" data-testid="search-recent-clear" onClick={search.clearRecent}>{t('search.clearRecent')}</button>
            </Part>
          </Sheet>
        ) : <EmptyState variant="region" icon={<Search className="h-7 w-7" strokeWidth={1.5} />} title={t('search.emptyPrompt')} body={sc('searchCopy.noQueryBody')} />
      ) : searchQuery.isError && !searchQuery.isFetching ? (
        <EmptyState variant="error" testId="search-error" icon={<Search className="h-7 w-7" strokeWidth={1.5} />} title={sc('searchCopy.errorTitle')} body={sc('searchCopy.errorBody')} action={{ label: sc('searchCopy.retry'), onClick: () => void searchQuery.refetch() }} />
      ) : (
        <AsyncState isLoading={searchQuery.isFetching && !hits.length}>
          {!hits.length ? (
            <EmptyState testId="search-empty-results" icon={<Search className="h-7 w-7" strokeWidth={1.5} />} title={words ? (zh ? `没有找到「${words}」` : `Nothing found for “${words}”`) : t('search.emptyResults')} body={sc('searchCopy.noResultsBody')} action={activeFilterCount > 0 ? { label: sc('searchCopy.clearFilters'), onClick: () => setFilters(EMPTY_SEARCH_FILTERS) } : undefined} />
          ) : (
            <div className="weft-find">
              <SearchResults found={found} query={words} activeId={activeId} onOpen={open} onHover={setActiveId} />
              {active && <SearchPreviewPane hit={active} query={words} onOpen={open} />}
            </div>
          )}
        </AsyncState>
      )}
    </PageFrame>
  )
}
