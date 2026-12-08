import { Star } from 'lucide-react'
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
import { hasQueryPredicate, toggleQueryPredicate } from './querySyntax'

interface LibraryFilterStripProps {
  query: string
  sort: AssetSortMode
  facets?: VaultFacetsResponse
  onChangeQuery: (nextQ: string) => void
  onChangeSort: (nextSort: AssetSortMode) => void
}

const STAGES: readonly AssetStage[] = ['spark', 'curated', 'building', 'realized', 'monetized']
const TYPES: readonly MediaKind[] = ['image', 'document', 'video', 'audio', 'interactive']
const SOURCES: readonly SourceType[] = ['local', 'web', 'ai_chat', 'cli']

export function LibraryFilterStrip({
  query,
  sort,
  facets,
  onChangeQuery,
  onChangeSort,
}: LibraryFilterStripProps) {
  const { t } = useI18n()
  const { lct } = useLibraryCraftT()

  const sortOptions: CustomSelectOption[] = [
    { value: 'newest', label: t('query.sortNewest') },
    { value: 'updated', label: t('query.sortUpdated') },
    { value: 'rating', label: t('query.sortRating') },
    { value: 'title', label: t('query.sortTitle') },
    { value: 'recent', label: t('query.sortRecent') },
  ]

  const topColors = facets?.top_colors?.slice(0, 7) ?? []

  return (
    <div
      data-testid="library-filter-strip"
      className="weft-glass mx-5 mt-3 flex flex-wrap items-center gap-2 rounded-[14px] px-3.5 py-2 text-[11px]"
    >
      {/* Stage pills */}
      <div className="flex flex-wrap items-center gap-1">
        {STAGES.map((stage) => {
          const active = hasQueryPredicate(query, 'stage', stage)
          return (
            <button
              key={stage}
              type="button"
              onClick={() => onChangeQuery(toggleQueryPredicate(query, 'stage', stage))}
              className={`rounded-full border px-2.5 py-0.5 transition-all active:scale-[0.98] cursor-pointer ${
                active
                  ? 'border-[var(--ink)] bg-[var(--ink)] font-medium text-[var(--accent-fg)] shadow-2xs'
                  : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
              }`}
            >
              {t(`stage.${stage}` as const)}
            </button>
          )
        })}
      </div>

      <span className="h-3.5 w-px bg-[var(--line)]" />

      {/* Media kind pills */}
      <div className="flex flex-wrap items-center gap-1">
        {TYPES.map((mk) => {
          const active = hasQueryPredicate(query, 'type', mk)
          return (
            <button
              key={mk}
              type="button"
              onClick={() => onChangeQuery(toggleQueryPredicate(query, 'type', mk))}
              className={`rounded-full border px-2.5 py-0.5 transition-all active:scale-[0.98] cursor-pointer ${
                active
                  ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] font-medium text-[var(--signal)]'
                  : 'border-transparent text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
              }`}
            >
              {t(`media.${mk}` as const)}
            </button>
          )
        })}
      </div>

      <span className="h-3.5 w-px bg-[var(--line)]" />

      {/* Source pills */}
      <div className="flex flex-wrap items-center gap-1">
        {SOURCES.map((src) => {
          const active = hasQueryPredicate(query, 'source', src)
          return (
            <button
              key={src}
              type="button"
              onClick={() => onChangeQuery(toggleQueryPredicate(query, 'source', src))}
              className={`rounded-full border px-2 py-0.5 transition-all active:scale-[0.98] cursor-pointer ${
                active
                  ? 'border-[var(--line-strong)] bg-[var(--bg-active)] font-medium text-[var(--ink)]'
                  : 'border-transparent text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
              }`}
            >
              {t(`source.${src}` as const)}
            </button>
          )
        })}
      </div>

      {/* Rating >= 4 shortcut */}
      <button
        type="button"
        onClick={() => onChangeQuery(toggleQueryPredicate(query, 'rating', '>=4'))}
        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 transition-all active:scale-[0.98] cursor-pointer ${
          hasQueryPredicate(query, 'rating', '>=4')
            ? 'border-[var(--star-border)] bg-[var(--star-bg)] font-medium text-[var(--star)]'
            : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
        }`}
      >
        <Star className="h-3 w-3 fill-current text-[var(--star)]" />
        <span>4+</span>
      </button>

      {/* Dominant color swatches */}
      {topColors.length > 0 && (
        <>
          <span className="h-3.5 w-px bg-[var(--line)]" />
          <div className="flex items-center gap-1.5">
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
                  className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                    active
                      ? 'border-[var(--ink)] ring-2 ring-[var(--signal)] ring-offset-1 ring-offset-[var(--bg-canvas)]'
                      : 'border-black/15'
                  }`}
                />
              )
            })}
          </div>
        </>
      )}

      {/* Sort dropdown via CustomSelect */}
      <div className="ml-auto w-32">
        <CustomSelect
          value={sort}
          options={sortOptions}
          onChange={(v) => onChangeSort(v as AssetSortMode)}
          variant="compact"
          ariaLabel={lct('library.sortAssetsAria')}
          dataTestId="library-sort-select"
        />
      </div>
    </div>
  )
}
