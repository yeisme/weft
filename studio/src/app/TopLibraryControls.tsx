import { useCallback, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { LayoutGrid, List, Minus, Plus, Rows3, SlidersHorizontal } from 'lucide-react'
import type { AssetSortMode } from '../api/types.gen'
import { SegmentedPill } from '../components/ui/SegmentedPill'
import {
  clearLibraryFilterPredicates,
  countActiveLibraryFilters,
  LibraryFilterPopover,
} from '../features/vault/LibraryFilterPopover'
import { useI18n } from '../i18n'
import { useM13SpatialT } from '../i18n/m13SpatialCopy'
import {
  getTileDensity,
  TILE_SIZE_MAX,
  TILE_SIZE_MIN,
  tileSizeToCardScale,
  useLibraryZoomStore,
} from '../state/libraryZoom'
import { useUIStore, type LibraryViewMode } from '../state/ui'
import { buildLibraryUrl, parseLibraryUrlParams } from './router'

const DENSITY_PRESETS = [
  { scale: 'sm', px: 148, testId: 'card-scale-sm' },
  { scale: 'md', px: 236, testId: 'card-scale-md' },
  { scale: 'lg', px: 340, testId: 'card-scale-lg' },
] as const

export function TopLibraryControls() {
  const { t } = useI18n()
  const { st } = useM13SpatialT()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const urlParams = useMemo(() => parseLibraryUrlParams(searchParams), [searchParams])

  const filterStripOpen = useUIStore((s) => s.filterStripOpen)
  const toggleFilterStrip = useUIStore((s) => s.toggleFilterStrip)
  const viewMode = useUIStore((s) => s.viewMode)
  const setViewMode = useUIStore((s) => s.setViewMode)

  const tileSizePx = useLibraryZoomStore((s) => s.tileSizePx)
  const setTileSizePx = useLibraryZoomStore((s) => s.setTileSizePx)
  const stepZoom = useLibraryZoomStore((s) => s.stepZoom)

  const filterBtnRef = useRef<HTMLButtonElement>(null)
  const [sliderHovered, setSliderHovered] = useState(false)
  const [sliderDragging, setSliderDragging] = useState(false)

  const query = urlParams.q ?? ''
  const sort: AssetSortMode = urlParams.sort ?? 'newest'
  const activeFilterCount = useMemo(
    () => countActiveLibraryFilters(query, sort),
    [query, sort],
  )

  const updateUrl = useCallback(
    (patch: Partial<ReturnType<typeof parseLibraryUrlParams>>) => {
      navigate(buildLibraryUrl({ ...urlParams, ...patch }), { replace: true })
    },
    [navigate, urlParams],
  )

  const closeFilterPopover = useCallback(() => {
    if (useUIStore.getState().filterStripOpen) {
      useUIStore.getState().toggleFilterStrip()
    }
  }, [])

  const density = getTileDensity(tileSizePx)
  const activeScale = tileSizeToCardScale(tileSizePx)
  const densityLabel =
    density === 'compact'
      ? st('zoom.densityCompact')
      : density === 'hero'
        ? st('zoom.densityHero')
        : st('zoom.densityStandard')
  const zoomPct = ((tileSizePx - TILE_SIZE_MIN) / (TILE_SIZE_MAX - TILE_SIZE_MIN)) * 100
  const showTooltip = sliderHovered || sliderDragging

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
      {/* Zero-shift downward floating Filter trigger + badge */}
      <button
        ref={filterBtnRef}
        type="button"
        data-testid="toggle-filter-strip"
        aria-pressed={filterStripOpen}
        aria-haspopup="dialog"
        aria-expanded={filterStripOpen}
        title={t('query.filter')}
        onClick={toggleFilterStrip}
        className={`relative inline-flex h-7 items-center gap-1 rounded-[9px] border px-2 text-xs transition-all active:scale-[0.98] cursor-pointer ${
          filterStripOpen || activeFilterCount > 0
            ? 'border-[var(--line-strong)] bg-[var(--bg-surface)] font-medium text-[var(--ink)] shadow-2xs'
            : 'border-[var(--line)] bg-[var(--bg-surface)]/80 text-[var(--ink-2)] hover:text-[var(--ink)]'
        }`}
      >
        <SlidersHorizontal className="h-3 w-3" />
        <span className="hidden xl:inline">{t('query.filter')}</span>
        {activeFilterCount > 0 && (
          <span
            data-testid="filter-active-count"
            className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--signal)] px-1 font-mono text-[9.5px] font-semibold tabular-nums text-white"
          >
            {activeFilterCount}
          </span>
        )}
      </button>

      <LibraryFilterPopover
        open={filterStripOpen}
        anchorRef={filterBtnRef}
        query={query}
        sort={sort}
        activeCount={activeFilterCount}
        onChangeQuery={(nextQ) => updateUrl({ q: nextQ || undefined })}
        onChangeSort={(nextSort) => updateUrl({ sort: nextSort })}
        onReset={() => {
          const cleared = clearLibraryFilterPredicates(query)
          updateUrl({ q: cleared || undefined, sort: undefined })
        }}
        onClose={closeFilterPopover}
      />

      {/* Apple Photos Continuous Adaptive Zoom Slider (−  ━━●━━  +) */}
      {viewMode !== 'list' && (
        <div
          data-testid="library-zoom-control"
          onMouseEnter={() => setSliderHovered(true)}
          onMouseLeave={() => setSliderHovered(false)}
          className="relative hidden h-7 items-center gap-0.5 rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] px-1 sm:inline-flex"
        >
          <button
            type="button"
            data-testid="library-zoom-out"
            title={st('zoom.zoomOut')}
            aria-label={st('zoom.zoomOut')}
            disabled={tileSizePx <= TILE_SIZE_MIN}
            onClick={() => stepZoom(-28)}
            className="flex h-4.5 w-4.5 items-center justify-center rounded-[5px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
          >
            <Minus className="h-2.5 w-2.5" />
          </button>

          <div className="relative flex w-14 items-center 2xl:w-20">
            <div className="pointer-events-none h-[3px] w-full overflow-hidden rounded-full bg-[var(--line-strong)]">
              <div
                className="h-full rounded-full bg-[var(--ink)] transition-[width] duration-75"
                style={{ width: `${zoomPct}%` }}
              />
            </div>
            <div
              className="pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-xs transition-[left] duration-75"
              style={{ left: `${zoomPct}%` }}
            />
            <input
              type="range"
              min={TILE_SIZE_MIN}
              max={TILE_SIZE_MAX}
              step={4}
              value={tileSizePx}
              aria-label={st('zoom.sliderAria')}
              data-testid="library-zoom-slider"
              onMouseDown={() => setSliderDragging(true)}
              onMouseUp={() => setSliderDragging(false)}
              onBlur={() => setSliderDragging(false)}
              onChange={(e) => setTileSizePx(Number(e.target.value))}
              className="absolute inset-0 h-5 w-full cursor-pointer opacity-0"
            />
          </div>

          <button
            type="button"
            data-testid="library-zoom-in"
            title={st('zoom.zoomIn')}
            aria-label={st('zoom.zoomIn')}
            disabled={tileSizePx >= TILE_SIZE_MAX}
            onClick={() => stepZoom(28)}
            className="flex h-4.5 w-4.5 items-center justify-center rounded-[5px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
          >
            <Plus className="h-2.5 w-2.5" />
          </button>

          {/* Accessible density preset shortcuts (screen-reader only; slider is visual control) */}
          <div className="sr-only" role="group" aria-label={t('query.cardScale')}>
            {DENSITY_PRESETS.map((preset) => (
              <button
                key={preset.scale}
                type="button"
                data-testid={preset.testId}
                aria-pressed={activeScale === preset.scale}
                onClick={() => setTileSizePx(preset.px)}
              >
                {preset.px}px
              </button>
            ))}
          </div>

          {showTooltip && (
            <div
              role="tooltip"
              data-testid="library-zoom-tooltip"
              className="pointer-events-none absolute top-full left-1/2 z-[75] mt-2 -translate-x-1/2 whitespace-nowrap rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-[10px] font-medium tabular-nums text-[var(--ink)] shadow-[var(--shadow-float)]"
            >
              {st('zoom.pxTooltip', { px: tileSizePx, density: densityLabel })}
            </div>
          )}
        </div>
      )}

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
