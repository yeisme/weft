import { useEffect, useMemo, useRef, useState } from 'react'
import { LayoutGrid, Rows3 } from 'lucide-react'
import type { CollectionDTO, VaultFacetsResponse } from '../../api/types.gen'
import type { VaultUrlParams } from '../../app/router'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { VaultBulkDock } from './VaultBulkDock'
import { VaultFilterPopover } from './VaultFilterPopover'
import type { VaultCardDensity, VaultGalleryLayout } from './VaultMasonry'

const DEFAULT_DOT_COLORS = ['#E5E2DB', '#34D399', '#9A9CA6', '#D9A45B']

interface VaultDockProps {
  filters: VaultUrlParams
  facets?: VaultFacetsResponse
  collections: CollectionDTO[]
  totalFallback: number
  layout: VaultGalleryLayout
  density: VaultCardDensity
  selectedIds: string[]
  hasActiveFilters: boolean
  readOnly: boolean
  onUpdateUrl: (patch: Partial<VaultUrlParams>) => void
  onClearAllFilters: () => void
  onChangeLayout: (layout: VaultGalleryLayout) => void
  onChangeDensity: (density: VaultCardDensity) => void
  onClearSelection: () => void
  onBulkCompleted: () => void
}

export function VaultDock({
  filters,
  facets,
  collections,
  totalFallback,
  layout,
  density,
  selectedIds,
  hasActiveFilters,
  readOnly,
  onUpdateUrl,
  onClearAllFilters,
  onChangeLayout,
  onChangeDensity,
  onClearSelection,
  onBulkCompleted,
}: VaultDockProps) {
  const { t } = useI18n()
  const dockRef = useRef<HTMLDivElement>(null)
  const [filterOpen, setFilterOpen] = useState(false)

  useEffect(() => {
    if (!filterOpen) return
    const onMouseDown = (e: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setFilterOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFilterOpen(false)
    }
    window.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [filterOpen])

  const totalCount = facets?.total ?? totalFallback
  const quickCollections = collections.slice(0, 3)
  const extraCollections = collections.slice(3)

  const extraCollectionOptions = useMemo<CustomSelectOption[]>(
    () =>
      extraCollections.map((c) => ({
        value: c.id,
        label: c.name,
        badge: c.items ? String(c.items.length) : undefined,
      })),
    [extraCollections],
  )

  const paletteDots = useMemo(() => {
    if (filters.color) return [filters.color]
    const top = (facets?.top_colors ?? []).slice(0, 4)
    return top.length > 0 ? top : DEFAULT_DOT_COLORS
  }, [facets?.top_colors, filters.color])

  const cycleDensity = () => {
    const order: VaultCardDensity[] = ['sm', 'md', 'lg']
    onChangeDensity(order[(order.indexOf(density) + 1) % order.length])
  }

  const densityLabel =
    density === 'sm'
      ? t('vault.densitySm')
      : density === 'lg'
        ? t('vault.densityLg')
        : t('vault.densityMd')

  return (
    <div ref={dockRef} className="fixed bottom-6 left-1/2 z-30 max-w-[94vw] -translate-x-1/2">
      {filterOpen && selectedIds.length === 0 && (
        <VaultFilterPopover
          filters={filters}
          facets={facets}
          hasActiveFilters={hasActiveFilters}
          onUpdateUrl={onUpdateUrl}
          onClearAll={onClearAllFilters}
          onClose={() => setFilterOpen(false)}
        />
      )}

      {selectedIds.length > 0 ? (
        <VaultBulkDock
          selectedIds={selectedIds}
          collections={collections}
          readOnly={readOnly}
          onClearSelection={onClearSelection}
          onCompleted={onBulkCompleted}
        />
      ) : (
        <div
          data-testid="vault-floating-dock"
          className="weft-glass weft-float flex items-center gap-1 rounded-full p-1.5 text-xs whitespace-nowrap"
        >
          <button
            type="button"
            data-testid="vault-dock-all"
            onClick={() => onUpdateUrl({ collection: undefined })}
            className={`rounded-full px-3.5 py-1.5 font-medium transition-all duration-150 cursor-pointer ${
              !filters.collection
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/50 hover:text-[var(--text-primary)]'
            }`}
          >
            {t('vault.allAssets')} <span className="tabular-nums opacity-80">{totalCount}</span>
          </button>

          {quickCollections.map((col) => {
            const active = filters.collection === col.id
            return (
              <button
                key={col.id}
                type="button"
                onClick={() => onUpdateUrl({ collection: active ? undefined : col.id })}
                className={`max-w-[140px] truncate rounded-full px-3.5 py-1.5 font-medium transition-all duration-150 cursor-pointer ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/50 hover:text-[var(--text-primary)]'
                }`}
              >
                {col.name}
              </button>
            )
          })}

          {extraCollections.length > 0 && (
            <CustomSelect
              variant="compact"
              placement="top"
              value={
                extraCollections.some((c) => c.id === filters.collection)
                  ? filters.collection ?? ''
                  : ''
              }
              options={extraCollectionOptions}
              placeholder={t('vault.moreCollections')}
              ariaLabel={t('vault.moreCollections')}
              onChange={(id) => onUpdateUrl({ collection: id || undefined })}
              className="w-28"
            />
          )}

          <span className="mx-1 h-4 w-px bg-[var(--border-strong)]" />

          <button
            type="button"
            data-testid="vault-filter-trigger"
            aria-expanded={filterOpen}
            onClick={() => setFilterOpen((v) => !v)}
            className={`relative inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 font-medium transition-all duration-150 cursor-pointer ${
              filterOpen || hasActiveFilters
                ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]/50 hover:text-[var(--text-primary)]'
            }`}
          >
            <span className="flex items-center -space-x-1">
              {paletteDots.map((hex, i) => (
                <span
                  key={`${hex}-${i}`}
                  className="h-2.5 w-2.5 rounded-full ring-1 ring-[var(--bg-panel)]"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </span>
            <span>{t('vault.colorAndFilter')}</span>
            {hasActiveFilters && <span className="h-1.5 w-1.5 rounded-full bg-[var(--amber)]" />}
          </button>

          <span className="mx-1 h-4 w-px bg-[var(--border-strong)]" />

          <div className="flex items-center gap-0.5 pr-0.5">
            <button
              type="button"
              aria-label={layout === 'masonry' ? t('vault.viewGrid') : t('vault.viewMasonry')}
              title={layout === 'masonry' ? t('vault.viewGrid') : t('vault.viewMasonry')}
              onClick={() => onChangeLayout(layout === 'masonry' ? 'grid' : 'masonry')}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--bg-hover)]/65 text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-active)] cursor-pointer"
            >
              {layout === 'masonry' ? (
                <Rows3 className="h-3.5 w-3.5" />
              ) : (
                <LayoutGrid className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              aria-label={t('vault.density')}
              title={`${t('vault.density')}: ${densityLabel}`}
              onClick={cycleDensity}
              className="flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)] cursor-pointer"
            >
              {densityLabel}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
