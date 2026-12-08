import { useMemo } from 'react'
import { LayoutGrid, List, Rows3, SlidersHorizontal } from 'lucide-react'
import { SegmentedPill } from '../components/ui/SegmentedPill'
import { useI18n } from '../i18n'
import { useUIStore, type CardScale, type LibraryViewMode } from '../state/ui'

export function TopLibraryControls() {
  const { t } = useI18n()
  const filterStripOpen = useUIStore((s) => s.filterStripOpen)
  const toggleFilterStrip = useUIStore((s) => s.toggleFilterStrip)
  const viewMode = useUIStore((s) => s.viewMode)
  const setViewMode = useUIStore((s) => s.setViewMode)
  const cardScale = useUIStore((s) => s.cardScale)
  const setCardScale = useUIStore((s) => s.setCardScale)

  const cardScaleOptions = useMemo(
    () =>
      [
        { value: 'sm' as CardScale, label: t('query.scaleSm'), testId: 'card-scale-sm' },
        { value: 'md' as CardScale, label: t('query.scaleMd'), testId: 'card-scale-md' },
        { value: 'lg' as CardScale, label: t('query.scaleLg'), testId: 'card-scale-lg' },
      ] as const,
    [t],
  )

  const viewModeOptions = useMemo(
    () =>
      [
        {
          value: 'justified' as LibraryViewMode,
          testId: 'view-mode-justified',
          label: (
            <span title={t('query.viewJustified')} className="inline-flex items-center">
              <Rows3 className="h-3.5 w-3.5" />
              <span className="sr-only">{t('query.viewJustified')}</span>
            </span>
          ),
        },
        {
          value: 'grid' as LibraryViewMode,
          testId: 'view-mode-grid',
          label: (
            <span title={t('query.viewGrid')} className="inline-flex items-center">
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="sr-only">{t('query.viewGrid')}</span>
            </span>
          ),
        },
        {
          value: 'list' as LibraryViewMode,
          testId: 'view-mode-list',
          label: (
            <span title={t('query.viewList')} className="inline-flex items-center">
              <List className="h-3.5 w-3.5" />
              <span className="sr-only">{t('query.viewList')}</span>
            </span>
          ),
        },
      ] as const,
    [t],
  )

  return (
    <>
      <button
        type="button"
        data-testid="toggle-filter-strip"
        aria-pressed={filterStripOpen}
        title={t('query.filter')}
        onClick={toggleFilterStrip}
        className={`inline-flex h-7 items-center gap-1 rounded-[9px] border px-2 text-xs transition-all active:scale-[0.98] cursor-pointer ${
          filterStripOpen
            ? 'border-[var(--line-strong)] bg-[var(--bg-surface)] font-medium text-[var(--ink)] shadow-2xs'
            : 'border-[var(--line)] bg-[var(--bg-surface)]/80 text-[var(--ink-2)] hover:text-[var(--ink)]'
        }`}
      >
        <SlidersHorizontal className="h-3 w-3" />
        <span className="hidden xl:inline">{t('query.filter')}</span>
      </button>

      <SegmentedPill
        value={cardScale}
        onChange={setCardScale}
        options={cardScaleOptions}
        size="xs"
        ariaLabel={t('query.cardScale')}
      />

      <SegmentedPill
        value={viewMode}
        onChange={setViewMode}
        options={viewModeOptions}
        size="xs"
        ariaLabel="Gallery view mode"
      />
    </>
  )
}
