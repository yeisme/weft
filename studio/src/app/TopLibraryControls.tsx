import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { useM13SpatialT } from '../i18n/m13SpatialCopy'
import {
  getTileDensity,
  TILE_SIZE_MAX,
  TILE_SIZE_MIN,
  useLibraryZoomStore,
} from '../state/libraryZoom'

/** Compact inline continuous zoom slider for visual library views (hidden on narrow workspaces via CSS). */
export function LibraryZoomSlider() {
  const { st: spatialT } = useM13SpatialT()
  const tileSizePx = useLibraryZoomStore((s) => s.tileSizePx)
  const setTileSizePx = useLibraryZoomStore((s) => s.setTileSizePx)
  const stepZoom = useLibraryZoomStore((s) => s.stepZoom)
  const [sliderHovered, setSliderHovered] = useState(false)
  const [sliderDragging, setSliderDragging] = useState(false)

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
    <div
      data-testid="library-zoom-control"
      onMouseEnter={() => setSliderHovered(true)}
      onMouseLeave={() => setSliderHovered(false)}
      className="library-zoom-inline relative inline-flex h-7 items-center gap-1 px-1"
    >
      <button
        type="button"
        data-testid="library-zoom-out"
        aria-label={spatialT('zoom.zoomOut')}
        disabled={tileSizePx <= TILE_SIZE_MIN}
        onClick={() => stepZoom(-28)}
        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35"
      >
        <Minus className="h-2.5 w-2.5" />
      </button>

      <div className="relative flex w-[68px] items-center">
        <div className="pointer-events-none h-[3px] w-full overflow-hidden rounded-full bg-[var(--line-strong)]">
          <div
            className="h-full origin-left rounded-full bg-[var(--ink)] transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)]"
            style={{ transform: `scaleX(${zoomPct / 100})` }}
          />
        </div>
        <div
          className="pointer-events-none absolute inset-x-0 top-1/2 transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)]"
          style={{ transform: `translateX(${zoomPct}%)` }}
        >
          <div className="h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[var(--line-control)] bg-[var(--bg-surface)] shadow-xs" />
        </div>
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
        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35"
      >
        <Plus className="h-2.5 w-2.5" />
      </button>

      {showTooltip && (
        <div
          role="tooltip"
          data-testid="library-zoom-tooltip"
          className="pointer-events-none absolute left-1/2 top-full z-[80] mt-2 -translate-x-1/2 whitespace-nowrap rounded-[var(--radius-control-sm,8px)] border border-[var(--line-strong)] bg-[var(--bg-elevated)] px-2 py-1 font-mono text-[10px] font-medium tabular-nums text-[var(--ink)] shadow-[var(--shadow-popover)]"
        >
          {spatialT('zoom.pxTooltip', { px: tileSizePx, density: densityLabel })}
        </div>
      )}
    </div>
  )
}
