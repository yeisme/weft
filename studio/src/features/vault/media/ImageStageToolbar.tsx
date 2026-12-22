import { Columns2, MapPinPlus, Minus, Pipette, Plus, RotateCcw } from 'lucide-react'
import { Tooltip } from '../../../components/ui/Tooltip'
import { useI18n } from '../../../i18n'
import { useGalleryT } from '../../../i18n/m18GalleryCopy'
import { useRegionCompanionT } from '../../../i18n/regionCompanionCopy'
import type { ImageStageToolMode, LightboxBackdrop } from './ImageStage'

const zoomBtn =
  'flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'

interface ImageStageToolbarProps {
  backdrop: LightboxBackdrop
  onChangeBackdrop: (next: LightboxBackdrop) => void
  toolMode: ImageStageToolMode
  onToolModeChange: (next: ImageStageToolMode) => void
  compareUrl?: string
  compareMode: boolean
  onToggleCompare: () => void
  controlled: boolean
  zoom: number
  onAdjustZoom: (delta: number) => void
  onResetView: () => void
}

export function ImageStageToolbar({
  backdrop,
  onChangeBackdrop,
  toolMode,
  onToolModeChange,
  compareUrl,
  compareMode,
  onToggleCompare,
  controlled,
  zoom,
  onAdjustZoom,
  onResetView,
}: ImageStageToolbarProps) {
  const { t } = useI18n()
  const g = useGalleryT()
  const rc = useRegionCompanionT()
  const inCompare = Boolean(compareMode && compareUrl)

  return (
    <div
      role="group"
      aria-label={g('lightbox.backdropAria')}
      className={`weft-glass absolute z-30 flex flex-wrap items-center gap-1 rounded-[8px] p-1 text-[11px] ${
        controlled ? 'right-3 top-[60px]' : 'right-[84px] top-3'
      }`}
    >
      <div className="flex items-center gap-0.5">
        {(
          [
            ['ambient', g('lightbox.backdropAmbient')],
            ['checker', t('lightbox.backdropChecker')],
            ['dark', t('lightbox.backdropDark')],
            ['light', t('lightbox.backdropLight')],
          ] as const
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            aria-pressed={backdrop === mode}
            onClick={() => onChangeBackdrop(mode)}
            className={`cursor-pointer rounded-[6px] px-2 py-1 transition-colors ${
              backdrop === mode
                ? 'bg-[var(--accent)] font-medium text-[var(--accent-fg)]'
                : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {!inCompare && (
        <>
          <span className="h-3.5 w-px bg-[var(--line-strong)]" />
          <div className="flex items-center gap-0.5">
            <Tooltip label={rc('tools.regionToggle')}>
              <button
                type="button"
                data-testid="image-region-mode-btn"
                aria-label={rc('tools.regionToggle')}
                aria-pressed={toolMode === 'region'}
                onClick={() => onToolModeChange(toolMode === 'region' ? 'view' : 'region')}
                className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] transition-colors ${
                  toolMode === 'region'
                    ? 'bg-[var(--signal)] text-[var(--signal-fg)]'
                    : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                }`}
              >
                <MapPinPlus className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
            <Tooltip label={rc('tools.loupeToggle')}>
              <button
                type="button"
                data-testid="image-loupe-mode-btn"
                aria-label={rc('tools.loupeToggle')}
                aria-pressed={toolMode === 'loupe'}
                onClick={() => onToolModeChange(toolMode === 'loupe' ? 'view' : 'loupe')}
                className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] transition-colors ${
                  toolMode === 'loupe'
                    ? 'bg-[var(--signal)] text-[var(--signal-fg)]'
                    : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                }`}
              >
                <Pipette className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          </div>
        </>
      )}

      {compareUrl && (
        <>
          <span className="h-3.5 w-px bg-[var(--line-strong)]" />
          <button
            type="button"
            data-testid="image-compare-toggle"
            aria-pressed={compareMode}
            onClick={onToggleCompare}
            className={`inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-2 py-1 transition-colors ${
              compareMode
                ? 'bg-[var(--accent)] font-medium text-[var(--accent-fg)]'
                : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
            }`}
          >
            <Columns2 className="h-3 w-3" />
            <span>{t('lightbox.compareSlider')}</span>
          </button>
        </>
      )}

      {!controlled && (
        <>
          <span className="h-3.5 w-px bg-[var(--line-strong)]" />
          <div className="flex items-center gap-0.5 px-0.5">
            <button type="button" aria-label={g('lightbox.zoomOut')} onClick={() => onAdjustZoom(-0.25)} className={zoomBtn}>
              <Minus className="h-3 w-3" />
            </button>
            <span data-testid="image-zoom-readout" className="w-10 text-center font-mono text-[10px] tabular-nums text-[var(--ink)]">
              {Math.round(zoom * 100)}%
            </span>
            <button type="button" aria-label={g('lightbox.zoomIn')} onClick={() => onAdjustZoom(0.25)} className={zoomBtn}>
              <Plus className="h-3 w-3" />
            </button>
            <Tooltip label={g('lightbox.zoomResetAria')}>
              <button type="button" aria-label={g('lightbox.zoomResetAria')} onClick={onResetView} className={zoomBtn}>
                <RotateCcw className="h-3 w-3" />
              </button>
            </Tooltip>
          </div>
        </>
      )}
    </div>
  )
}
