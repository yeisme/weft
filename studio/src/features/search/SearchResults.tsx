import { normalizeSearchEntityKind, type SearchHitDTO } from '../../api/endpoints/search'
import { Part, Sheet } from '../../components/page/Part'
import { useI18n } from '../../i18n'
import { rankHitsWithFuse, type RankedSearchHit } from './fuseSearch'
import { Marked, searchedWords } from './Marked'
import { SEARCH_KINDS } from './searchKinds'
import { formatReadableSnippet, formatSearchMetaChips } from './searchMetaFormat'

const isKind = (kind: string) => ({ hit }: RankedSearchHit) => normalizeSearchEntityKind(hit.entity_kind) === kind

/** The best of each kind first, kind after kind: the order in which they stand on the page, and in which the arrow keys go. */
export function inOrder(hits: readonly SearchHitDTO[], query: string): RankedSearchHit[] {
  const ranked = rankHitsWithFuse([...hits], query)
  return SEARCH_KINDS.flatMap(({ kind }) => ranked.filter(isKind(kind)))
}

/** What was found, by what it is. The line under the pointer, or under the arrow keys, is the one that is shown beside. */
export function SearchResults({ found, query, activeId, onOpen, onHover }: {
  found: readonly RankedSearchHit[]
  query: string
  activeId: string | null
  onOpen: (hit: SearchHitDTO) => void
  onHover: (id: string) => void
}) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  return (
    <div role="listbox" aria-label={zh ? '搜索结果' : 'Results'} data-testid="search-results-list">
      <Sheet>
        {SEARCH_KINDS.map(({ kind, icon, ...name }) => {
          const mine = found.filter(isKind(kind))
          return mine.length > 0 && (
            <Part key={kind} name={zh ? name.zh : name.en} count={mine.length}>
              {mine.map(({ hit, titleIndices, snippetIndices }) => {
                const active = activeId === hit.id
                const words = searchedWords(hit, query)
                const snippet = formatReadableSnippet(hit.snippet)
                const picture = typeof hit.meta?.thumb_url === 'string' ? hit.meta.thumb_url : ''
                const facts = formatSearchMetaChips(kind, hit.meta, t, locale)
                return (
                  <div key={hit.id} role="option" id={`search-option-${hit.id}`} aria-selected={active} data-current={active || undefined} data-tall="" className="weft-line weft-found" onPointerEnter={() => onHover(hit.id)}>
                    {picture ? <img src={picture} alt="" loading="lazy" className="weft-line-thumb" /> : <span className="weft-line-thumb weft-found-sign">{icon}</span>}
                    <span className="weft-line-words">
                      <button type="button" className="weft-line-reach" data-testid={`search-result-card-${hit.id}`} onClick={() => onOpen(hit)}><Marked text={hit.title || hit.id} words={words} ranges={titleIndices} /></button>
                      {snippet && <p><Marked text={snippet} words={words} ranges={snippet === hit.snippet ? snippetIndices : undefined} /></p>}
                    </span>
                    {facts.length > 0 && <span className="weft-line-facts">{facts.join(' · ')}</span>}
                  </div>
                )
              })}
            </Part>
          )
        })}
      </Sheet>
    </div>
  )
}
