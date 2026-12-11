import { useCallback, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronDown, Minus, Plus, SlidersHorizontal } from 'lucide-react'
import type { AssetSortMode } from '../api/types.gen'
import { Tooltip } from '../components/ui/Tooltip'
import {
  clearLibraryFilterPredicates,
  countActiveLibraryFilters,
  LibraryFilterPopover,
} from '../features/vault/LibraryFilterPopover'
import { useI18n } from '../i18n'
import { useM13SpatialT } from '../i18n/m13SpatialCopy'
import { useShellT } from '../i18n/m18ShellCopy'
import {
  getTileDensity,
  TILE_SIZE_MAX,
  TILE_SIZE_MIN,
  useLibraryZoomStore,
} from '../state/libraryZoom'
import { useUIStore } from '../state/ui'
import { buildLibraryUrl, parseLibraryUrlParams } from './router'
import { TopDisplayPopover } from './TopDisplayPopover'

export function TopLibraryControls() {
  const { t } = useI18n()
  const { st: spatialT } = useM13SpatialT()
  const st = useShellT()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const urlParams = useMemo(() => parseLibraryUrlParams(searchParams), [searchParams])

  const filterStripOpen = useUIStore((s) => s.filterStripOpen)
  const toggleFilterStrip = useUIStore((s) => s.toggleFilterStrip)
  const viewMode = useUIStore((s) => s.viewMode)

  const tileSizePx = useLibraryZoomStore((s) => s.tileSizePx)
  const setTileSizePx = useLibraryZoomStore((s) => s.setTileSizePx)
  const stepZoom = useLibraryZoomStore((s) => s.stepZoom)

  const filterBtnRef = useRef<HTMLButtonElement>(null)
  const displayBtnRef = useRef<HTMLButtonElement>(null)
  const [displayOpen, setDisplayOpen] = useState(false)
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
  const densityLabel =
    density === 'compact'
      ? spatialT('zoom.densityCompact')
      : density === 'hero'
        ? spatialT('zoom.densityHero')
        : spatialT('zoom.densityStandard')
  const zoomPct = ((tileSizePx - TILE_SIZE_MIN) / (TILE_SIZE_MAX - TILE_SIZE_MIN)) * 100
  const showTooltip = sliderHovered || sliderDragging

  return (
    <>
      <Tooltip label={t('query.filter')} side="bottom">
        <button
          ref={filterBtnRef}
          type="button"
          data-testid="toggle-filter-strip"
          aria-label={t('query.filter')}
          aria-pressed={filterStripOpen}
          aria-haspopup="dialog"
          aria-expanded={filterStripOpen}
          onClick={toggleFilterStrip}
          className={`relative inline-flex h-7 items-center gap-1 rounded-[var(--radius-control-sm,8px)] px-2 text-xs transition-colors duration-[var(--dur-micro)] active:scale-[0.98] cursor-pointer ${
            filterStripOpen || activeFilterCount > 0
              ? 'bg-[var(--bg-active)] font-medium text-[var(--ink)]'
              : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
          }`}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          {activeFilterCount > 0 && (
            <span
              data-testid="filter-active-count"
              className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--signal)] px-1 font-mono text-[10px] font-semibold tabular-nums text-[var(--signal-fg)]"
            >
              {activeFilterCount}
            </span>
          )}
        </button>
      </Tooltip>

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

      {viewMode !== 'list' && (
        <div
          data-testid="library-zoom-control"
          onMouseEnter={() => setSliderHovered(true)}
          onMouseLeave={() => setSliderHovered(false)}
          className="relative hidden h-7 items-center gap-1 px-1 sm:inline-flex"
        >
          <button
            type="button"
            data-testid="library-zoom-out"
            aria-label={spatialT('zoom.zoomOut')}
            disabled={tileSizePx <= TILE_SIZE_MIN}
            onClick={() => stepZoom(-28)}
            className="flex h-5 w-5 items-center justify-center rounded-[5px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
          >
            <Minus className="h-2.5 w-2.5" />
          </button>

          <div className="relative flex w-[72px] items-center">
            <div className="pointer-events-none h-[3px] w-full overflow-hidden rounded-full bg-[var(--line-strong)]">
              <div
                className="h-full rounded-full bg-[var(--ink)] transition-[width] duration-75"
                style={{ width: `${zoomPct}%` }}
              />
            </div>
            <div
              className="pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[var(--line-control)] bg-[var(--bg-surface)] shadow-xs transition-[left] duration-75"
              style={{ left: `${zoomPct}%` }}
            />
            <input
              type="range"
              min={TILE_SIZE_MIN}
              max={TILE_SIZE_MAX}
              step={4}
              value={tileSizePx}
              aria-label={spatialT('zoom.sliderAria')}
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
            aria-label={spatialT('zoom.zoomIn')}
            disabled={tileSizePx >= TILE_SIZE_MAX}
            onClick={() => stepZoom(28)}
            className="flex h-5 w-5 items-center justify-center rounded-[5px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
          >
            <Plus className="h-2.5 w-2.5" />
          </button>

          {showTooltip && (
            <div
              role="tooltip"
              data-testid="library-zoom-tooltip"
              className="pointer-events-none absolute top-full left-1/2 z-[80] mt-2 -translate-x-1/2 whitespace-nowrap rounded-[var(--radius-control-sm,8px)] border border-[var(--line-strong)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[10px] font-medium tabular-nums text-[var(--ink)] shadow-[var(--shadow-popover)]"
            >
              {spatialT('zoom.pxTooltip', { px: tileSizePx, density: densityLabel })}
            </div>
          )}
        </div>
      )}

      <div className="relative">
        <Tooltip label={st('displayButton')} side="bottom">
          <button
            ref={displayBtnRef}
            type="button"
            data-testid="top-display-btn"
            aria-haspopup="dialog"
            aria-expanded={displayOpen}
            onClick={() => setDisplayOpen((v) => !v)}
            className={`inline-flex h-7 items-center gap-1 rounded-[var(--radius-control-sm,8px)] px-2 text-xs transition-colors duration-[var(--dur-micro)] cursor-pointer ${
              displayOpen
                ? 'bg-[var(--bg-active)] font-medium text-[var(--ink)]'
                : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
            }`}
          >
            <span className="hidden lg:inline">{st('displayButton')}</span>
            <ChevronDown className="h-3 w-3" />
          </button>
        </Tooltip>

        <TopDisplayPopover
          open={displayOpen}
          anchorRef={displayBtnRef}
          onClose={() => setDisplayOpen(false)}
        />
      </div>
    </>
  )
}
