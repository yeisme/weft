import { ChevronLeft, ChevronRight, Minus, PanelRightClose, PanelRightOpen, Plus, QrCode, SlidersHorizontal, Star, X } from 'lucide-react'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useM20VaultT } from '../../i18n/m20VaultCopy'

export interface LightboxZoomControls {
  percent: number
  onReset: () => void
  onZoomIn: () => void
  onZoomOut: () => void
}

interface LightboxChromeProps {
  asset: AssetDTO
  mediaKindLabel: string
  position: { index: number; total: number } | null
  inspectorOpen: boolean
  inspectorLabel: string
  readOnly: boolean
  zoom: LightboxZoomControls | null
  onToggleInspector: () => void
  onClose: () => void
  hasPrev: boolean
  hasNext: boolean
  onPrev: () => void
  onNext: () => void
  onQuickQA: (asset: AssetDTO, qa: QAStatus) => Promise<void> | void
  onQuickRate?: (asset: AssetDTO, rating: number) => Promise<void> | void
  onOpenQr?: () => void
  onOpenAdjust?: () => void
}

const glassBtn =
  'weft-glass cursor-pointer rounded-[8px] text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)]'
const inlineBtn =
  'flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
const QA_ORDER = [
  ['approved', 'inspector.qaApproved'],
  ['rejected', 'inspector.qaRejected'],
  ['pending', 'inspector.qaPending'],
] as const

/**
 * Quick Look chrome (#16): top glass bar with the position counter, side steppers, and one bottom
 * bar holding the zoom pill, the rating and the QA state. Every label is localized.
 */
export function LightboxChrome({
  asset,
  mediaKindLabel,
  position,
  inspectorOpen,
  inspectorLabel,
  readOnly,
  zoom,
  onToggleInspector,
  onClose,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onQuickQA,
  onQuickRate,
  onOpenQr,
  onOpenAdjust,
}: LightboxChromeProps) {
  const { t } = useI18n()
  const g = useGalleryT()
  const v = useM20VaultT()

  return (
    <>
      {/* Top-left metadata bar */}
      <div className="weft-glass absolute left-3 top-3 z-10 flex h-9 max-w-[calc(100%-132px)] items-center gap-2 rounded-[8px] px-2.5 text-[11px] text-[var(--ink)] md:max-w-[min(38vw,440px)]">
        {position && (
          <span
            aria-label={g('lightbox.position', { index: position.index, total: position.total })}
            className="shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--ink-2)]"
          >
            {position.index} / {position.total}
          </span>
        )}
        <span className="min-w-0 truncate font-medium">{asset.title || asset.id}</span>
        {asset.blob?.width && asset.blob?.height && (
          <span className="hidden shrink-0 font-mono text-[10px] tabular-nums text-[var(--ink-2)] sm:inline">
            {asset.blob.width}×{asset.blob.height}
          </span>
        )}
        <span className="hidden shrink-0 rounded-[4px] bg-[var(--bg-rail)] px-1.5 py-0.5 text-[10px] text-[var(--ink-2)] sm:inline">
          {mediaKindLabel}
        </span>
      </div>

      {/* Top-right controls */}
      <div className="absolute right-3 top-3 z-10 flex items-center gap-1">
        {onOpenAdjust && (
          <button type="button" data-testid="lightbox-adjust-btn" title={v('adjust.trigger')} aria-label={v('adjust.trigger')} onClick={onOpenAdjust} className={`${glassBtn} flex h-9 w-9 items-center justify-center md:h-8 md:w-8`}>
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
        )}
        {onOpenQr && (
          <button type="button" data-testid="lightbox-qr-btn" title={v('qr.trigger')} aria-label={v('qr.trigger')} onClick={onOpenQr} className={`${glassBtn} flex h-9 w-9 items-center justify-center md:h-8 md:w-8`}>
            <QrCode className="h-3.5 w-3.5" />
          </button>
        )}
        <button type="button" data-testid="lightbox-toggle-inspector" title={inspectorLabel} aria-label={inspectorLabel} aria-pressed={inspectorOpen} onClick={onToggleInspector} className={`${glassBtn} flex h-9 w-9 items-center justify-center md:h-8 md:w-8`}>
          {inspectorOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
        </button>
        <button type="button" onClick={onClose} aria-label={g('lightbox.close')} title={g('lightbox.close')} className={`${glassBtn} flex h-9 w-9 items-center justify-center md:h-8 md:w-8`}>
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Side steppers (44px on phones) */}
      {hasPrev && (
        <button type="button" onClick={onPrev} aria-label={g('lightbox.prev')} className={`${glassBtn} absolute left-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center md:h-9 md:w-9`}>
          <ChevronLeft className="h-4 w-4" />
        </button>
      )}
      {hasNext && (
        <button type="button" onClick={onNext} aria-label={g('lightbox.next')} className={`${glassBtn} absolute right-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center md:h-9 md:w-9`}>
          <ChevronRight className="h-4 w-4" />
        </button>
      )}

      {/* Bottom bar: zoom pill · rating · QA */}
      {(zoom || !readOnly) && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-3">
          <div className="weft-glass pointer-events-auto flex h-9 max-w-full items-center gap-1 overflow-hidden rounded-[10px] px-1.5 text-[11px]">
            {zoom && (
              <>
                <button
                  type="button"
                  aria-label={g('lightbox.zoomOut')}
                  onClick={zoom.onZoomOut}
                  className={inlineBtn}
                >
                  <Minus className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  data-testid="lightbox-zoom-pill"
                  aria-label={g('lightbox.zoomPill', { percent: zoom.percent })}
                  title={g('lightbox.zoomResetAria')}
                  onClick={zoom.onReset}
                  className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] px-2 font-medium tabular-nums text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)]"
                >
                  {zoom.percent === 100 && <span className="text-[var(--ink-2)]">{g('lightbox.zoomFit')}</span>}
                  <span data-testid="image-zoom-readout" className="font-mono text-[10px]">
                    {zoom.percent}%
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={g('lightbox.zoomIn')}
                  onClick={zoom.onZoomIn}
                  className={inlineBtn}
                >
                  <Plus className="h-3 w-3" />
                </button>
                <span aria-hidden="true" className="h-3.5 w-px bg-[var(--line)]" />
              </>
            )}
            {!readOnly && (
              <>
                {onQuickRate && (
                  <div
                    role="group"
                    aria-label={g('inspector.rating')}
                    title={g('lightbox.rateShortcutHint')}
                    className="flex items-center gap-0.5 px-1"
                  >
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={asset.rating >= n}
                        aria-label={g('lightbox.rate', { rating: n })}
                        onClick={() => void onQuickRate(asset, asset.rating === n ? 0 : n)}
                        className={`cursor-pointer rounded p-0.5 ${
                          asset.rating >= n ? 'text-[var(--star)]' : 'text-[var(--ink-3)] hover:text-[var(--star)]'
                        }`}
                      >
                        <Star className={`h-3 w-3 ${asset.rating >= n ? 'fill-current' : ''}`} />
                      </button>
                    ))}
                  </div>
                )}
                {QA_ORDER.map(([status, labelKey]) => (
                  <button
                    key={status}
                    type="button"
                    aria-pressed={asset.qa_status === status}
                    onClick={() => void onQuickQA(asset, status)}
                    className={`cursor-pointer rounded-[6px] px-2.5 py-0.5 font-medium transition-colors ${
                      asset.qa_status === status
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {t(labelKey)}
                  </button>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </>
  )
}
