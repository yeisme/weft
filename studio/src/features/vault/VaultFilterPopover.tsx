import { useMemo, useState } from 'react'
import { FilterX, Search, X } from 'lucide-react'
import type { VaultFacetsResponse } from '../../api/types.gen'
import type { VaultUrlParams } from '../../app/router'
import { Button } from '../../components/ui/Button'
import { CustomSelect, type CustomSelectOption } from '../../components/ui/CustomSelect'
import { useI18n } from '../../i18n'
import { CANONICAL_SLOTS, getSlotLabel } from './vaultConstants'

const FALLBACK_COLORS = [
  '#1C1F26',
  '#C9A68B',
  '#3B5949',
  '#526071',
  '#A64B3E',
  '#D9A45B',
  '#E5E2DB',
  '#6E5C7E',
]

function normalizeHex(raw: string): string | null {
  const cleaned = raw.trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`
  }
  return null
}

interface VaultFilterPopoverProps {
  filters: VaultUrlParams
  facets?: VaultFacetsResponse
  hasActiveFilters: boolean
  onUpdateUrl: (patch: Partial<VaultUrlParams>) => void
  onClearAll: () => void
  onClose: () => void
}

export function VaultFilterPopover({
  filters,
  facets,
  hasActiveFilters,
  onUpdateUrl,
  onClearAll,
  onClose,
}: VaultFilterPopoverProps) {
  const { locale, t } = useI18n()
  const [customHex, setCustomHex] = useState(filters.color ?? '')

  const swatches = useMemo(() => {
    const merged = new Set<string>()
    for (const c of facets?.top_colors ?? []) {
      const norm = normalizeHex(c)
      if (norm) merged.add(norm)
    }
    for (const c of FALLBACK_COLORS) {
      if (merged.size >= 10) break
      merged.add(c)
    }
    return Array.from(merged)
  }, [facets?.top_colors])

  const slotCountMap = useMemo(() => {
    const map = new Map<string, number>()
    for (const b of facets?.by_slot ?? []) map.set(b.value, b.count)
    return map
  }, [facets?.by_slot])

  const slotOptions = useMemo<CustomSelectOption[]>(
    () => [
      { value: '', label: t('vault.allSlots') },
      ...CANONICAL_SLOTS.map((s) => {
        const count = slotCountMap.get(s.id)
        return {
          value: s.id,
          label: getSlotLabel(s.id, locale),
          badge: count !== undefined ? String(count) : undefined,
        }
      }),
    ],
    [locale, slotCountMap, t],
  )

  const aspectPills = [
    { value: '', label: t('vault.allQA'), count: facets?.total },
    { value: 'square', label: t('vault.aspectSquare'), count: facets?.by_aspect?.square },
    { value: 'landscape', label: t('vault.aspectLandscape'), count: facets?.by_aspect?.landscape },
    { value: 'wide', label: t('vault.aspectWide'), count: facets?.by_aspect?.wide },
    { value: 'portrait', label: t('vault.aspectPortrait'), count: facets?.by_aspect?.portrait },
  ]

  const alphaPills = [
    { value: '', label: t('vault.allQA'), count: facets?.total },
    { value: 'true', label: t('vault.alphaRgba'), count: facets?.by_alpha?.rgba },
    { value: 'false', label: t('vault.alphaOpaque'), count: facets?.by_alpha?.opaque },
    { value: 'fake', label: t('vault.alphaFake'), count: facets?.by_alpha?.fake },
  ]

  const qaPills = [
    { value: '', label: t('vault.allQA'), count: facets?.total },
    { value: 'approved', label: t('vault.qaApproved'), count: facets?.by_qa?.approved },
    { value: 'pending', label: t('vault.qaPending'), count: facets?.by_qa?.pending },
    { value: 'rejected', label: t('vault.qaRejected'), count: facets?.by_qa?.rejected },
  ]

  const pillClass = (active: boolean) =>
    `inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
      active
        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
        : 'bg-[var(--bg-well)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
    }`

  return (
    <div
      data-testid="vault-filter-popover"
      role="dialog"
      aria-label={t('vault.colorAndFilter')}
      className="weft-glass weft-float absolute bottom-full left-1/2 z-40 mb-3 w-[min(92vw,440px)] -translate-x-1/2 rounded-3xl p-5 text-xs"
    >
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">
          {t('vault.colorAndFilter')}
        </span>
        <div className="flex items-center gap-1.5">
          {hasActiveFilters && (
            <Button size="xs" variant="ghost" onClick={onClearAll}>
              <FilterX className="h-3 w-3" />
              {t('library.reset')}
            </Button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close filters"
            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="space-y-4">
        {/* Search Input */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            value={filters.q ?? ''}
            onChange={(e) => onUpdateUrl({ q: e.target.value || undefined })}
            placeholder={t('vault.searchPlaceholder')}
            className="weft-well h-9 w-full rounded-xl pl-9 pr-8 text-xs placeholder:text-[var(--text-muted)]"
          />
          {filters.q && (
            <button
              type="button"
              onClick={() => onUpdateUrl({ q: undefined })}
              aria-label={t('vault.clearSearch')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Color Swatches */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              {t('vault.filterPalette')}
            </span>
            {filters.color && (
              <button
                type="button"
                onClick={() => {
                  setCustomHex('')
                  onUpdateUrl({ color: undefined })
                }}
                className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {t('vault.colorClear')}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {swatches.map((hex) => {
              const selected = filters.color?.toUpperCase() === hex
              return (
                <button
                  key={hex}
                  type="button"
                  title={hex}
                  data-testid={`vault-swatch-${hex}`}
                  onClick={() => {
                    setCustomHex(selected ? '' : hex)
                    onUpdateUrl({ color: selected ? undefined : hex })
                  }}
                  className={`h-6 w-6 rounded-full transition-transform hover:scale-110 cursor-pointer ${
                    selected
                      ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-panel)]'
                      : 'ring-1 ring-white/20'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              )
            })}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const norm = normalizeHex(customHex)
                if (norm) onUpdateUrl({ color: norm })
              }}
              className="flex items-center gap-1"
            >
              <input
                value={customHex}
                onChange={(e) => setCustomHex(e.target.value)}
                placeholder="#C9A68B"
                aria-label={t('vault.colorCustom')}
                className="weft-well h-7 w-24 rounded-full px-2.5 font-mono text-[11px] placeholder:text-[var(--text-muted)]"
              />
            </form>
          </div>
        </div>

        {/* Aspect Ratio Pills */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
            {t('vault.filterAspect')}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {aspectPills.map((item) => (
              <button
                key={item.value || 'all'}
                type="button"
                onClick={() => onUpdateUrl({ aspect: item.value || undefined })}
                className={pillClass((filters.aspect ?? '') === item.value)}
              >
                <span>{item.label}</span>
                {item.count !== undefined && (
                  <span className="tabular-nums opacity-65">{item.count}</span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* Alpha Pills */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
            {t('vault.filterAlpha')}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {alphaPills.map((item) => (
              <button
                key={item.value || 'all'}
                type="button"
                onClick={() => onUpdateUrl({ alpha: item.value || undefined })}
                className={pillClass((filters.alpha ?? '') === item.value)}
              >
                <span>{item.label}</span>
                {item.count !== undefined && (
                  <span className="tabular-nums opacity-65">{item.count}</span>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* QA Status + Slot CustomSelect */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
              {t('vault.filterQa')}
            </span>
            <div className="flex flex-wrap gap-1">
              {qaPills.map((item) => (
                <button
                  key={item.value || 'all'}
                  type="button"
                  onClick={() => onUpdateUrl({ qa: item.value || undefined })}
                  className={pillClass((filters.qa ?? '') === item.value)}
                >
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--text-secondary)]">
              {t('vault.filterSlot')}
            </span>
            <CustomSelect
              variant="compact"
              placement="top"
              value={filters.slot ?? ''}
              options={slotOptions}
              onChange={(val) => onUpdateUrl({ slot: val || undefined })}
              ariaLabel={t('vault.filterSlot')}
              className="w-full"
            />
          </div>
        </div>
      </div>
    </div>
  )
}
