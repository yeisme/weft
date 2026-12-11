import { useEffect, useRef, useState } from 'react'
import { RotateCcw, SlidersHorizontal, Star } from 'lucide-react'
import { findPaperSwatch, getSwatchLabel, PAPER_SWATCH_HEXES } from '../../design/swatches'
import { useI18n } from '../../i18n'

export interface SearchFilterState {
  stage: string
  media_kind: string
  source: string
  min_rating: number
  color: string
}

export const EMPTY_SEARCH_FILTERS: SearchFilterState = {
  stage: '',
  media_kind: '',
  source: '',
  min_rating: 0,
  color: '',
}

export function countActiveSearchFilters(filters: SearchFilterState): number {
  let n = 0
  if (filters.stage) n += 1
  if (filters.media_kind) n += 1
  if (filters.source) n += 1
  if (filters.min_rating > 0) n += 1
  if (filters.color) n += 1
  return n
}

interface SearchFilterPopoverProps {
  filters: SearchFilterState
  paletteColors?: string[]
  onChange: (next: SearchFilterState) => void
  onReset: () => void
}

export function SearchFilterPopover({
  filters,
  paletteColors,
  onChange,
  onReset,
}: SearchFilterPopoverProps) {
  const { t, locale } = useI18n()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const activeCount = countActiveSearchFilters(filters)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const stages = [
    ['', t('search.filterAny')],
    ['spark', t('stage.spark')],
    ['curated', t('stage.curated')],
    ['building', t('stage.building')],
    ['realized', t('stage.realized')],
    ['monetized', t('stage.monetized')],
  ] as const

  const mediaKinds = [
    ['', t('search.filterAny')],
    ['image', t('media.image')],
    ['document', t('media.document')],
    ['video', t('media.video')],
    ['audio', t('media.audio')],
    ['interactive', t('media.interactive')],
  ] as const

  const sources = [
    ['', t('search.filterAny')],
    ['local', t('source.local')],
    ['web', t('source.web')],
    ['ai_chat', t('source.ai_chat')],
    ['cli', t('source.cli')],
  ] as const

  const ratings = [0, 3, 4, 5] as const
  const colors = paletteColors && paletteColors.length > 0 ? paletteColors.slice(0, 8) : PAPER_SWATCH_HEXES

  const pillCls = (active: boolean) =>
    `inline-flex h-6 items-center gap-1 rounded-[7px] border px-2 text-[11px] transition-colors cursor-pointer ${
      active
        ? 'border-[var(--line-strong)] bg-[var(--bg-active)] font-medium text-[var(--ink)]'
        : 'border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
    }`

  return (
    <div ref={wrapRef} className="relative inline-flex shrink-0">
      <button
        type="button"
        data-testid="search-filter-trigger"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-3 text-xs font-medium transition-colors cursor-pointer ${
          open || activeCount > 0
            ? 'border-[var(--line-strong)] bg-[var(--bg-surface)] text-[var(--ink)] shadow-2xs'
            : 'border-[var(--line)] bg-[var(--bg-surface)]/80 text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
        }`}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
        <span>{t('search.filterBtn')}</span>
        {activeCount > 0 && (
          <span
            data-testid="search-filter-badge"
            className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 font-mono text-[10px] text-[var(--accent-fg)] tabular-nums"
          >
            {activeCount}
          </span>
        )}
      </button>

      {open && (
        <div
          data-testid="search-filter-popover"
          data-popover-open="true"
          className="absolute right-0 top-full z-[80] mt-2 w-[340px] space-y-3 rounded-[14px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-3.5 text-xs shadow-[var(--shadow-float)]"
        >
          <div className="flex items-center justify-between border-b border-[var(--line)] pb-2">
            <span className="font-semibold text-[var(--ink)]">{t('search.filterBtn')}</span>
            <button
              type="button"
              data-testid="search-filter-reset"
              disabled={activeCount === 0}
              onClick={onReset}
              className="inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[11px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-35 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{t('search.filterReset')}</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
              {t('search.filterStage')}
            </div>
            <div className="flex flex-wrap gap-1">
              {stages.map(([val, label]) => (
                <button
                  key={val || 'any'}
                  type="button"
                  data-testid={`search-filter-stage-${val || 'any'}`}
                  onClick={() => onChange({ ...filters, stage: val })}
                  className={pillCls(filters.stage === val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
              {t('search.filterMedia')}
            </div>
            <div className="flex flex-wrap gap-1">
              {mediaKinds.map(([val, label]) => (
                <button
                  key={val || 'any'}
                  type="button"
                  data-testid={`search-filter-media-${val || 'any'}`}
                  onClick={() => onChange({ ...filters, media_kind: val })}
                  className={pillCls(filters.media_kind === val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
              {t('search.filterSource')}
            </div>
            <div className="flex flex-wrap gap-1">
              {sources.map(([val, label]) => (
                <button
                  key={val || 'any'}
                  type="button"
                  data-testid={`search-filter-source-${val || 'any'}`}
                  onClick={() => onChange({ ...filters, source: val })}
                  className={pillCls(filters.source === val)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
                {t('search.filterMinRating')}
              </div>
              <div className="flex flex-wrap gap-1">
                {ratings.map((r) => (
                  <button
                    key={r}
                    type="button"
                    data-testid={`search-filter-rating-${r}`}
                    onClick={() => onChange({ ...filters, min_rating: r })}
                    className={pillCls(filters.min_rating === r)}
                  >
                    {r === 0 ? (
                      t('search.filterAny')
                    ) : (
                      <>
                        <Star className="h-2.5 w-2.5 fill-current text-[var(--star)]" />
                        <span>{r}+</span>
                      </>
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
                {t('search.filterColor')}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  data-testid="search-filter-color-any"
                  onClick={() => onChange({ ...filters, color: '' })}
                  className={pillCls(!filters.color)}
                >
                  {t('search.filterAny')}
                </button>
                {colors.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    data-testid={`search-filter-color-${findPaperSwatch(hex)?.id ?? hex}`}
                    aria-label={getSwatchLabel(hex, locale) || hex}
                    onClick={() =>
                      onChange({ ...filters, color: filters.color === hex ? '' : hex })
                    }
                    className={`h-5 w-5 rounded-full border cursor-pointer ${
                      filters.color === hex
                        ? 'ring-2 ring-[var(--focus-ring)] border-transparent'
                        : 'border-black/15'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
