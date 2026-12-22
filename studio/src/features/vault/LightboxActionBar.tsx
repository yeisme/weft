import type { ReactNode } from 'react'
import { Minus, Plus, RotateCcw, Star } from 'lucide-react'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { hasLightboxActionBar } from './lightboxLayout'

export interface LightboxZoomControls {
  percent: number
  onReset: () => void
  onZoomIn: () => void
  onZoomOut: () => void
}

interface LightboxActionBarProps {
  asset: AssetDTO
  readOnly: boolean
  zoom: LightboxZoomControls | null
  onQuickQA: (asset: AssetDTO, qa: QAStatus) => Promise<void> | void
  onQuickRate?: (asset: AssetDTO, rating: number) => Promise<void> | void
}

const inlineBtn =
  'flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-2)] transition-colors duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] max-md:h-11 max-md:w-11'
const QA_ORDER = [
  ['approved', 'inspector.qaApproved'],
  ['rejected', 'inspector.qaRejected'],
  ['pending', 'inspector.qaPending'],
] as const

function ZoomButton({
  label,
  onClick,
  testId,
  children,
}: {
  label: string
  onClick: () => void
  testId?: string
  children: ReactNode
}) {
  return (
    <Tooltip label={label}>
      <button type="button" data-testid={testId} aria-label={label} onClick={onClick} className={inlineBtn}>
        {children}
      </button>
    </Tooltip>
  )
}

/**
 * Quick Look bottom bar (#16): zoom out · zoom pill · zoom in · explicit zoom reset, then the
 * 1–5 rating and the QA state. The bare `0` key only clears the rating, so zoom reset keeps its own
 * labelled, tooltip-backed control next to the zoom steppers.
 */
export function LightboxActionBar({ asset, readOnly, zoom, onQuickQA, onQuickRate }: LightboxActionBarProps) {
  const { t } = useI18n()
  const g = useGalleryT()

  if (!hasLightboxActionBar(Boolean(zoom), readOnly)) return null

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[var(--lightbox-action-bottom,0.75rem)] z-10 flex justify-center px-3">
      <div className="weft-lightbox-bar weft-glass at-float pointer-events-auto flex h-9 max-w-full items-center gap-1 overflow-hidden rounded-[10px] px-1.5 text-[11px] max-md:h-12">
        {zoom && (
          <>
            <ZoomButton label={g('lightbox.zoomOut')} onClick={zoom.onZoomOut}>
              <Minus className="h-3 w-3" />
            </ZoomButton>
            <button
              type="button"
              data-testid="lightbox-zoom-pill"
              aria-label={g('lightbox.zoomPill', { percent: zoom.percent })}
              title={g('lightbox.zoomResetAria')}
              onClick={zoom.onReset}
              className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] px-2 font-medium tabular-nums text-[var(--ink)] transition-colors duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:bg-[var(--bg-hover)] max-md:h-11"
            >
              {zoom.percent === 100 && <span className="text-[var(--ink-2)]">{g('lightbox.zoomFit')}</span>}
              <span data-testid="image-zoom-readout" className="font-mono text-[10px]">
                {zoom.percent}%
              </span>
            </button>
            <ZoomButton label={g('lightbox.zoomIn')} onClick={zoom.onZoomIn}>
              <Plus className="h-3 w-3" />
            </ZoomButton>
            <ZoomButton label={g('lightbox.zoomResetAria')} testId="lightbox-zoom-reset" onClick={zoom.onReset}>
              <RotateCcw className="h-3 w-3" />
            </ZoomButton>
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
  )
}
