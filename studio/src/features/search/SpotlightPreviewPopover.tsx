import { useRef, useState, type ComponentType, type RefObject } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { globalSearch, normalizeSearchEntityKind, searchQueryKeys, type SearchHitDTO, type SearchScope } from '../../api/endpoints/search'
import { MAIN_PAGES, MORE_PAGES } from '../../app/rail/pages'
import { TagsIcon, TrashGlyph } from '../../components/icons/places'
import { Kinds } from '../../components/page/PageBar'
import { stepThrough } from '../../components/page/useArrowFocus'
import { Popover } from '../../components/ui/Popover'
import { useI18n } from '../../i18n'
import { Marked, searchedWords } from './Marked'
import { useSearchCopyT } from './searchCopy'
import { SEARCH_KINDS, searchKind } from './searchKinds'
import { formatReadableSnippet } from './searchMetaFormat'
import '../../components/ui/picker.css'
import './search.css'

interface QuickRoute { id: string; route: string; zh: string; en: string; Icon: ComponentType<{ size?: number }> }

const ROUTES: readonly QuickRoute[] = [
  ...[...MAIN_PAGES, ...MORE_PAGES].map(({ path, zh, en, Icon }) => ({ id: path.slice(1), route: path, zh, en, Icon })),
  { id: 'tags', route: '/tags', zh: '标签', en: 'Tags', Icon: TagsIcon },
  { id: 'trash', route: '/trash', zh: '回收站', en: 'Trash', Icon: TrashGlyph },
  { id: 'search', route: '/search', zh: '搜索', en: 'Search', Icon: Search },
]

/** After a slash stands the name of a page. */
export function matchQuickRoutes(raw: string): QuickRoute[] {
  const typed = raw.trim()
  if (!typed.startsWith('/')) return []
  const word = typed.slice(1).trim().toLowerCase()
  return ROUTES.filter(({ route, zh, en }) => `${route} ${zh} ${en}`.toLowerCase().includes(word))
}

/** Under the search field while somebody types: the first few things that fit. After `@` of one kind only, after `/` the pages. */
export function SpotlightPreviewPopover({ query, listId, anchorRef, onSelectHit, onViewAll, onClose, onLeave }: {
  query: string
  listId?: string
  anchorRef?: RefObject<HTMLElement | null>
  onSelectHit: (hit: SearchHitDTO) => void
  onViewAll: () => void
  onClose?: () => void
  /** The keyboard goes back to the field. */
  onLeave?: () => void
}) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const sc = useSearchCopyT()
  const nowhere = useRef<HTMLElement>(null)
  const [scope, setScope] = useState<SearchScope>('all')
  const typed = query.trim()
  const pages = typed.startsWith('/')
  const byKind = typed.startsWith('@')
  const q = byKind ? typed.slice(1).trim() : typed
  const params = byKind ? { q, scope, limit: 12 } : { q, limit: 6 }
  const found = useQuery({
    queryKey: searchQueryKeys.query(params), queryFn: ({ signal }) => globalSearch(params, signal),
    enabled: !pages && (byKind || Boolean(q)), placeholderData: keepPreviousData, staleTime: 10_000, retry: false,
  })
  if (!typed) return null

  const kind = SEARCH_KINDS.find((item) => item.scope === scope)?.kind
  const hits = (found.data?.hits ?? []).filter((hit) => !byKind || !kind || normalizeSearchEntityKind(hit.entity_kind) === kind).slice(0, 6)
  const routes = pages ? matchQuickRoutes(typed) : []

  return (
    <Popover open anchorRef={anchorRef ?? nowhere} onClose={() => onClose?.()} name="search-suggestions" label={zh ? '搜索建议' : 'Suggestions'} align="start" width={520} testId="spotlight-preview-popover" className="weft-suggest">
      <div id={listId} onMouseDown={(e) => e.preventDefault()} onKeyDown={(e) => {
        const first = e.key === 'ArrowUp' && document.activeElement === e.currentTarget.querySelector('button')
        if (e.key !== 'Escape' && !(first && onLeave)) return stepThrough(e)
        e.preventDefault()
        e.stopPropagation()
        if (!first) onClose?.()
        onLeave?.()
      }}>
        {byKind && (
          <div data-testid="spotlight-at-filters" className="weft-suggest-kinds">
            <Kinds<SearchScope> label={zh ? '只看哪一类' : 'Which kind'} value={scope} onChange={setScope}
              options={[{ value: 'all', label: t('search.scopeAll'), testId: 'spotlight-at-filter-all' }, ...SEARCH_KINDS.map((item) => ({ value: item.scope, label: zh ? item.zh : item.en, testId: `spotlight-at-filter-${item.scope}` }))]} />
          </div>
        )}
        {pages ? (
          <div data-testid="spotlight-slash-routes">
            {routes.map(({ id, route, Icon, ...name }) => (
              <button key={id} type="button" data-testid={`spotlight-route-${id}`} className="weft-picker-row" onClick={() => onSelectHit({ entity_kind: 'project', id: `route-${id}`, title: zh ? name.zh : name.en, snippet: route, route })}>
                <em aria-hidden="true"><Icon size={18} /></em><span><b>{zh ? name.zh : name.en}</b></span><i>{route}</i>
              </button>
            ))}
            {!routes.length && <p>{zh ? '没有这个页面' : 'There is no such page'}</p>}
          </div>
        ) : found.isError ? (
          <p data-testid="spotlight-query-error" role="status">{sc('searchCopy.errorBody')}<button type="button" onClick={() => void found.refetch()}>{sc('searchCopy.retry')}</button></p>
        ) : !hits.length ? (
          <p role="status">{found.isFetching ? sc('searchCopy.loading') : zh ? '没有找到。换个词试试。' : 'Nothing found. Try another word.'}</p>
        ) : hits.map((hit) => {
          const is = normalizeSearchEntityKind(hit.entity_kind)
          const { icon, ...name } = searchKind(is)
          const words = searchedWords(hit, q)
          const snippet = formatReadableSnippet(hit.snippet)
          const picture = typeof hit.meta?.thumb_url === 'string' ? hit.meta.thumb_url : ''
          return (
            <button key={`${is}-${hit.id}`} type="button" data-testid={`spotlight-hit-${hit.id}`} className="weft-picker-row" onClick={() => onSelectHit(hit)}>
              <em aria-hidden="true">{picture ? <img src={picture} alt="" /> : icon}</em>
              <span><b><Marked text={hit.title || hit.id} words={words} /></b>{snippet && <small><Marked text={snippet} words={words} /></small>}</span>
              <i>{zh ? name.zh : name.en}</i>
            </button>
          )
        })}
        {!pages && (
          <div className="weft-suggest-all">
            <button type="button" data-testid="spotlight-view-all-btn" className="weft-picker-row" onClick={onViewAll}>
              <em aria-hidden="true"><Search size={16} strokeWidth={1.9} /></em><span><b>{zh ? '看全部结果' : 'See all results'}</b></span><i>↵</i>
            </button>
          </div>
        )}
      </div>
    </Popover>
  )
}
