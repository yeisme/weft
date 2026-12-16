import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { RotateCcw, Star } from 'lucide-react'
import { getVaultFacets } from '../../api/endpoints/vault'
import type {
  AssetSortMode,
  AssetStage,
  MediaKind,
  SourceType,
  VaultFacetsResponse,
} from '../../api/types.gen'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import { hasQueryPredicate, parseQueryTokens, toggleQueryPredicate } from './querySyntax'

export interface LibraryFilterPopoverProps {
  open: boolean
  anchorRef: RefObject<HTMLButtonElement | null>
  query: string
  sort: AssetSortMode
  facets?: VaultFacetsResponse
  activeCount: number
  onChangeQuery: (nextQ: string) => void
  onChangeSort: (nextSort: AssetSortMode) => void
  onReset: () => void
  onClose: () => void
}

const STAGES: readonly AssetStage[] = ['spark', 'curated', 'building', 'realized', 'monetized']
const TYPES: readonly MediaKind[] = ['image', 'document', 'video', 'audio', 'interactive']
const SOURCES: readonly SourceType[] = ['local', 'web', 'ai_chat', 'cli']
const FILTER_FIELDS = new Set(['stage', 'type', 'source', 'rating', 'color'])

export function countActiveLibraryFilters(query: string, sort: AssetSortMode): number {
  const predicateCount = parseQueryTokens(query).filter(
    (tok) => tok.isPredicate && FILTER_FIELDS.has(tok.field),
  ).length
  return predicateCount + (sort !== 'newest' ? 1 : 0)
}

export function clearLibraryFilterPredicates(query: string): string {
  return parseQueryTokens(query)
    .filter((tok) => !(tok.isPredicate && FILTER_FIELDS.has(tok.field)))
    .map((tok) => tok.raw)
    .join(' ')
    .trim()
}

export function LibraryFilterPopover({
  open,
  anchorRef,
  query,
  sort,
  facets,
  activeCount,
  onChangeQuery,
  onChangeSort,
  onReset,
  onClose,
}: LibraryFilterPopoverProps) {
  const { t } = useI18n()
  const { lct } = useLibraryCraftT()
  const { st } = useM13SpatialT()
  const panelRef = useRef<HTMLDivElement>(null)
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 56, left: 24 })
  const [loadedFacets, setLoadedFacets] = useState<VaultFacetsResponse | undefined>(facets)

  useEffect(() => {
    if (!open || facets) return
    const controller = new AbortController()
    void getVaultFacets(controller.signal)
      .then((res) => setLoadedFacets(res))
      .catch(() => {})
    return () => controller.abort()
  }, [facets, open])

  const effectiveFacets = facets ?? loadedFacets

  const sortOptions: CustomSelectOption[] = [
    { value: 'newest', label: t('query.sortNewest') },
    { value: 'updated', label: t('query.sortUpdated') },
    { value: 'rating', label: t('query.sortRating') },
    { value: 'title', label: t('query.sortTitle') },
    { value: 'recent', label: t('query.sortRecent') },
  ]

  useLayoutEffect(() => {
    if (!open || typeof window === 'undefined') return
    const updatePosition = () => {
      const anchor = anchorRef.current
      const vw = window.innerWidth || 1280
      const panelWidth = Math.min(368, vw - 16)
      if (!anchor) {
        setCoords({ top: 56, left: Math.max(8, vw - panelWidth - 16) })
        return
      }
      const rect = anchor.getBoundingClientRect()
      const left = Math.max(8, Math.min(rect.left, vw - panelWidth - 8))
      const top = Math.max(8, rect.bottom + 8)
      setCoords({ top, left })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    return () => window.removeEventListener('resize', updatePosition)
  }, [anchorRef, open])

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (panelRef.current?.contains(target)) return
      if (anchorRef.current?.contains(target)) return
      if (target instanceof Element && target.closest('[data-weft-select-listbox="true"]')) return
      onClose()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('mousedown', onMouseDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('mousedown', onMouseDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [anchorRef, onClose, open])

  if (!open || typeof document === 'undefined') return null

  const topColors = effectiveFacets?.top_colors?.slice(0, 8) ?? []

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={st('filter.popoverAria')}
      data-testid="library-filter-popover"
      style={{ top: coords.top, left: coords.left }}
      className="weft-popover-enter fixed z-[80] w-[min(368px,calc(100vw-16px))] rounded-[var(--radius-stage,16px)] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-3.5 text-xs shadow-[var(--specular-top),var(--shadow-float)]"
    >
      {/* Header */}
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--line)] pb-2.5">
        <div className="flex items-center gap-2">
          <span className="text-[12.5px] font-semibold text-[var(--ink)]">
            {st('filter.title')}
          </span>
          {activeCount > 0 && (
            <span
              data-testid="filter-popover-active-badge"
              className="rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--signal)]"
            >
              {st('filter.activeCount', { count: activeCount })}
            </span>
          )}
        </div>
        <button
          type="button"
          data-testid="filter-popover-reset"
          disabled={activeCount === 0}
          onClick={onReset}
          className="inline-flex items-center gap-1 rounded-[7px] px-2 py-1 text-[11px] font-medium text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
        >
          <RotateCcw className="h-3 w-3" />
          <span>{st('filter.reset')}</span>
        </button>
      </div>

      <div className="space-y-3">
        {/* Stage */}
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-medium text-[var(--ink-3)]">{st('filter.stage')}</div>
          <div className="flex flex-wrap gap-1">
            {STAGES.map((stage) => {
              const active = hasQueryPredicate(query, 'stage', stage)
              return (
                <button
                  key={stage}
                  type="button"
                  data-testid={`filter-stage-${stage}`}
                  onClick={() => onChangeQuery(toggleQueryPredicate(query, 'stage', stage))}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] transition-all active:scale-[0.98] cursor-pointer ${
                    active
                      ? 'border-[var(--ink)] bg-[var(--ink)] font-medium text-[var(--accent-fg)] shadow-2xs'
                      : 'border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
                  }`}
                >
                  {t(`stage.${stage}` as const)}
                </button>
              )
            })}
          </div>
        </div>

        {/* Media kind */}
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-medium text-[var(--ink-3)]">
            {st('filter.mediaKind')}
          </div>
          <div className="flex flex-wrap gap-1">
            {TYPES.map((mk) => {
              const active = hasQueryPredicate(query, 'type', mk)
              return (
                <button
                  key={mk}
                  type="button"
                  data-testid={`filter-type-${mk}`}
                  onClick={() => onChangeQuery(toggleQueryPredicate(query, 'type', mk))}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] transition-all active:scale-[0.98] cursor-pointer ${
                    active
                      ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] font-medium text-[var(--signal)]'
                      : 'border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
                  }`}
                >
                  {t(`media.${mk}` as const)}
                </button>
              )
            })}
          </div>
        </div>

        {/* Source & Rating */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_auto]">
          <div className="space-y-1.5">
            <div className="text-[10.5px] font-medium text-[var(--ink-3)]">
              {st('filter.source')}
            </div>
            <div className="flex flex-wrap gap-1">
              {SOURCES.map((src) => {
                const active = hasQueryPredicate(query, 'source', src)
                return (
                  <button
                    key={src}
                    type="button"
                    data-testid={`filter-source-${src}`}
                    onClick={() => onChangeQuery(toggleQueryPredicate(query, 'source', src))}
                    className={`rounded-full border px-2 py-0.5 text-[11px] transition-all active:scale-[0.98] cursor-pointer ${
                      active
                        ? 'border-[var(--line-strong)] bg-[var(--bg-active)] font-medium text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {t(`source.${src}` as const)}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[10.5px] font-medium text-[var(--ink-3)]">
              {st('filter.rating')}
            </div>
            <button
              type="button"
              data-testid="filter-rating-4plus"
              onClick={() => onChangeQuery(toggleQueryPredicate(query, 'rating', '>=4'))}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-all active:scale-[0.98] cursor-pointer ${
                hasQueryPredicate(query, 'rating', '>=4')
                  ? 'border-[var(--star-border)] bg-[var(--star-bg)] font-medium text-[var(--star)]'
                  : 'border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
              }`}
            >
              <Star className="h-3 w-3 fill-current text-[var(--star)]" />
              <span>{st('filter.rating4Plus')}</span>
            </button>
          </div>
        </div>

        {/* Dominant colors */}
        {topColors.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10.5px] font-medium text-[var(--ink-3)]">
              {st('filter.colors')}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {topColors.map((hex) => {
                const active = hasQueryPredicate(query, 'color', hex)
                return (
                  <button
                    key={hex}
                    type="button"
                    title={hex}
                    aria-label={lct('library.filterColorAria', { hex })}
                    onClick={() => onChangeQuery(toggleQueryPredicate(query, 'color', hex))}
                    style={{ backgroundColor: hex }}
                    className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                      active
                        ? 'border-[var(--ink)] ring-2 ring-[var(--signal)] ring-offset-1 ring-offset-[var(--bg-surface)]'
                        : 'border-black/15'
                    }`}
                  />
                )
              })}
            </div>
          </div>
        )}

        {/* Sort */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] pt-2.5">
          <span className="text-[11px] font-medium text-[var(--ink-2)]">{st('filter.sort')}</span>
          <div className="w-36">
            <CustomSelect
              value={sort}
              options={sortOptions}
              onChange={(v) => onChangeSort(v as AssetSortMode)}
              variant="compact"
              align="right"
              ariaLabel={lct('library.sortAssetsAria')}
              dataTestId="library-sort-select"
            />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
