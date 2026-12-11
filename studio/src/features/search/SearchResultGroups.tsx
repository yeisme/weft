import { useMemo } from 'react'
import {
  normalizeSearchEntityKind,
  type SearchEntityKind,
  type SearchHitDTO,
} from '../../api/endpoints/search'
import { useI18n } from '../../i18n'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { SearchResultCard } from './SearchResultCard'

const GROUP_ORDER: readonly SearchEntityKind[] = [
  'asset',
  'task',
  'topic',
  'project',
  'digest',
  'tag',
]

interface SearchResultGroupsProps {
  hits: SearchHitDTO[]
  query: string
  activeId: string | null
  onOpen: (hit: SearchHitDTO) => void
  onHover: (id: string) => void
}

export function SearchResultGroups({
  hits,
  query,
  activeId,
  onOpen,
  onHover,
}: SearchResultGroupsProps) {
  const { t } = useI18n()
  const spt = useM18SpacesT()

  const kindLabel = (kind: SearchEntityKind): string => {
    switch (kind) {
      case 'task':
        return t('search.entityTask')
      case 'topic':
        return t('search.entityTopic')
      case 'project':
        return t('search.entityProject')
      case 'digest':
        return t('search.entityDigest')
      case 'tag':
        return t('search.entityTag')
      default:
        return t('search.entityAsset')
    }
  }

  const groups = useMemo(() => {
    const buckets = new Map<SearchEntityKind, SearchHitDTO[]>()
    for (const hit of hits) {
      const kind = normalizeSearchEntityKind(hit.entity_kind)
      const bucket = buckets.get(kind)
      if (bucket) bucket.push(hit)
      else buckets.set(kind, [hit])
    }
    return GROUP_ORDER.filter((kind) => (buckets.get(kind)?.length ?? 0) > 0).map((kind) => ({
      kind,
      items: buckets.get(kind) ?? [],
    }))
  }, [hits])

  return (
    <div
      role="listbox"
      aria-label={spt('searchResultsAria')}
      data-testid="search-results-list"
      className="space-y-3"
    >
      {groups.map((group, groupIdx) => (
        <div key={group.kind} className="space-y-1.5">
          <div
            className={`sticky top-0 z-10 bg-[var(--bg-canvas)]/95 px-1 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)] ${
              groupIdx === 0 ? '' : 'pt-2'
            }`}
          >
            {kindLabel(group.kind)}
            <span className="ml-1.5 font-medium normal-case tracking-normal text-[var(--ink-3)]/80">
              · {spt('searchGroupCount', { count: group.items.length })}
            </span>
          </div>

          {group.items.map((hit) => {
            const active = activeId === hit.id
            return (
              <div
                key={`${group.kind}-${hit.id}`}
                role="option"
                id={`search-option-${hit.id}`}
                aria-selected={active}
                data-active={active ? 'true' : undefined}
                onMouseEnter={() => onHover(hit.id)}
                className="rounded-[13px]"
              >
                <SearchResultCard hit={hit} query={query} onOpen={onOpen} active={active} />
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
