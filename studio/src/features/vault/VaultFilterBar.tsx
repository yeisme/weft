import { Columns3, Grid2X2, Search, X } from 'lucide-react'
import type { VaultUrlParams } from '../../app/router'
import { useI18n } from '../../i18n'
import { ColorSwatchFilter } from './ColorSwatchFilter'
import { CANONICAL_SLOTS, QA_STATUSES } from './vaultConstants'

export type VaultGalleryLayout = 'grid' | 'masonry'
export type VaultCardDensity = 'sm' | 'md' | 'lg'

interface VaultFilterBarProps {
  filters: VaultUrlParams
  layout: VaultGalleryLayout
  density: VaultCardDensity
  onUpdateUrl: (patch: Partial<VaultUrlParams>) => void
  onChangeLayout: (layout: VaultGalleryLayout) => void
  onChangeDensity: (density: VaultCardDensity) => void
}

export function VaultFilterBar({
  filters,
  layout,
  density,
  onUpdateUrl,
  onChangeLayout,
  onChangeDensity,
}: VaultFilterBarProps) {
  const { t } = useI18n()

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-panel)]/70 px-4 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        {/* Natural search input */}
        <div className="relative w-56">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            value={filters.q ?? ''}
            onChange={(e) => onUpdateUrl({ q: e.target.value || undefined })}
            placeholder={t('vault.searchPlaceholder')}
            className="h-7 w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] pl-8 pr-6 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {filters.q && (
            <button
              type="button"
              aria-label={t('vault.clearSearch')}
              onClick={() => onUpdateUrl({ q: undefined })}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Slot Filter */}
        <select
          aria-label="Filter by slot"
          value={filters.slot ?? ''}
          onChange={(e) => onUpdateUrl({ slot: e.target.value || undefined })}
          className="h-7 rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
        >
          <option value="">{t('vault.allSlots')}</option>
          {CANONICAL_SLOTS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.id}
            </option>
          ))}
        </select>

        {/* Aspect Ratio Filter */}
        <select
          aria-label="Filter by aspect ratio"
          value={filters.aspect ?? ''}
          onChange={(e) => onUpdateUrl({ aspect: e.target.value || undefined })}
          className="h-7 rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
        >
          <option value="">{t('vault.aspectAll')}</option>
          <option value="square">{t('vault.aspectSquare')}</option>
          <option value="landscape">{t('vault.aspectLandscape')}</option>
          <option value="wide">{t('vault.aspectWide')}</option>
          <option value="portrait">{t('vault.aspectPortrait')}</option>
        </select>

        {/* Alpha QA Filter */}
        <select
          aria-label="Filter by alpha"
          value={filters.alpha ?? ''}
          onChange={(e) => onUpdateUrl({ alpha: e.target.value || undefined })}
          className="h-7 rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
        >
          <option value="">{t('vault.alphaAll')}</option>
          <option value="true">{t('vault.alphaRgba')}</option>
          <option value="false">{t('vault.alphaOpaque')}</option>
          <option value="fake">{t('vault.alphaFake')}</option>
        </select>

        {/* Color Swatch Similarity Filter */}
        <ColorSwatchFilter
          value={filters.color}
          onChange={(hex) => onUpdateUrl({ color: hex })}
        />

        {/* QA Status Segmented Pills */}
        <div className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => onUpdateUrl({ qa: undefined })}
            className={`rounded px-2 py-0.5 cursor-pointer ${
              !filters.qa
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            {t('vault.allQA')}
          </button>
          {QA_STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => onUpdateUrl({ qa: filters.qa === status ? undefined : status })}
              className={`rounded px-2 py-0.5 capitalize cursor-pointer ${
                filters.qa === status
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {/* Layout (Grid / Masonry) & Card Density (S / M / L) */}
      <div className="flex items-center gap-1.5">
        <div className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5 text-[11px]">
          <button
            type="button"
            aria-pressed={layout === 'grid'}
            onClick={() => onChangeLayout('grid')}
            title={t('vault.viewGrid')}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 cursor-pointer ${
              layout === 'grid'
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <Grid2X2 className="h-3 w-3" />
            <span className="hidden xl:inline">{t('vault.viewGrid')}</span>
          </button>
          <button
            type="button"
            aria-pressed={layout === 'masonry'}
            onClick={() => onChangeLayout('masonry')}
            title={t('vault.viewMasonry')}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 cursor-pointer ${
              layout === 'masonry'
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <Columns3 className="h-3 w-3" />
            <span className="hidden xl:inline">{t('vault.viewMasonry')}</span>
          </button>
        </div>

        <div
          aria-label={t('vault.density')}
          className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-0.5 font-mono text-[10px]"
        >
          {(['sm', 'md', 'lg'] as const).map((sz) => (
            <button
              key={sz}
              type="button"
              aria-pressed={density === sz}
              onClick={() => onChangeDensity(sz)}
              className={`rounded px-1.5 py-0.5 uppercase cursor-pointer ${
                density === sz
                  ? 'bg-[var(--bg-active)] font-semibold text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {sz === 'sm' ? 'S' : sz === 'md' ? 'M' : 'L'}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
