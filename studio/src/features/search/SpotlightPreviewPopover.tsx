import { useQuery } from '@tanstack/react-query'
import {
  ArrowRight,
  BookOpen,
  CheckSquare,
  Hammer,
  Hash,
  Layers,
  LayoutGrid,
  Loader2,
  Search,
} from 'lucide-react'
import {
  globalSearch,
  normalizeSearchEntityKind,
  searchQueryKeys,
  type SearchEntityKind,
  type SearchHitDTO,
} from '../../api/endpoints/search'
import { Badge } from '../../components/ui/Badge'
import { useI18n } from '../../i18n'
import { formatReadableSnippet } from './searchMetaFormat'

interface SpotlightPreviewPopoverProps {
  query: string
  onSelectHit: (hit: SearchHitDTO) => void
  onViewAll: () => void
}

function renderEntityIcon(kind: SearchEntityKind) {
  switch (kind) {
    case 'task':
      return <CheckSquare className="h-3.5 w-3.5 text-[var(--ok)]" />
    case 'topic':
      return <LayoutGrid className="h-3.5 w-3.5 text-[var(--star)]" />
    case 'project':
      return <Hammer className="h-3.5 w-3.5 text-[var(--signal)]" />
    case 'digest':
      return <BookOpen className="h-3.5 w-3.5 text-[var(--ink-2)]" />
    case 'tag':
      return <Hash className="h-3.5 w-3.5 text-[var(--ink-3)]" />
    default:
      return <Layers className="h-3.5 w-3.5 text-[var(--ink-2)]" />
  }
}

export function SpotlightPreviewPopover({
  query,
  onSelectHit,
  onViewAll,
}: SpotlightPreviewPopoverProps) {
  const { t } = useI18n()
  const clean = query.trim()

  const searchQuery = useQuery({
    queryKey: searchQueryKeys.query({ q: clean, limit: 6 }),
    queryFn: ({ signal }) => globalSearch({ q: clean, limit: 6 }, signal),
    enabled: clean.length > 0,
    staleTime: 10_000,
    retry: false,
  })

  if (!clean) return null

  const hits = (searchQuery.data?.hits ?? []).slice(0, 5)
  const total = searchQuery.data?.total ?? hits.length

  const kindLabel = (kind: SearchEntityKind) => {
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

  return (
    <div
      data-testid="spotlight-preview-popover"
      data-popover-open="true"
      onMouseDown={(e) => e.preventDefault()}
      className="absolute left-1/2 top-full z-[75] mt-2 w-full max-w-[560px] -translate-x-1/2 overflow-hidden rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-float)]"
    >
      <div className="p-1.5">
        {searchQuery.isFetching && hits.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-5 text-xs text-[var(--ink-3)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>{t('search.instantSearching')}</span>
          </div>
        ) : hits.length === 0 ? (
          <div className="px-3 py-4 text-center text-xs text-[var(--ink-3)]">
            {t('search.noInstantHits')}
          </div>
        ) : (
          <div className="space-y-0.5">
            {hits.map((hit) => {
              const kind = normalizeSearchEntityKind(hit.entity_kind)
              return (
                <button
                  key={`${kind}-${hit.id}`}
                  type="button"
                  data-testid={`spotlight-hit-${hit.id}`}
                  onClick={() => onSelectHit(hit)}
                  className="flex w-full items-start gap-2.5 rounded-[10px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border border-[var(--line)] bg-[var(--bg-canvas)]">
                    {renderEntityIcon(kind)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-[var(--ink)]">
                        {hit.title}
                      </span>
                      <Badge tone="neutral" className="shrink-0 text-[10px]">
                        {kindLabel(kind)}
                      </Badge>
                    </span>
                    {hit.snippet && (
                      <span className="mt-0.5 block truncate text-[11px] text-[var(--ink-3)]">
                        {formatReadableSnippet(hit.snippet)}
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      <div className="border-t border-[var(--line)] bg-[var(--bg-canvas)]/70 p-1.5">
        <button
          type="button"
          data-testid="spotlight-view-all-btn"
          onClick={onViewAll}
          className="flex w-full items-center justify-between rounded-[9px] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--ink-3)]" />
            <span>
              {t('search.viewAllInSearch')}
              {total > 0 ? ` (${total})` : ''}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--ink-3)]">
            <span>↵</span>
            <ArrowRight className="h-3 w-3" />
          </span>
        </button>
      </div>
    </div>
  )
}
