import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight, PanelRightClose, PanelRightOpen, QrCode, SlidersHorizontal, X } from 'lucide-react'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { Tooltip } from '../../components/ui/Tooltip'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useM20VaultT } from '../../i18n/m20VaultCopy'
import { LightboxActionBar, type LightboxZoomControls } from './LightboxActionBar'
import { LightboxMetaBar } from './LightboxMetaBar'

export type { LightboxZoomControls }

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
  /**
   * The lightbox sits inside the shell stage (below the window title bar), so it needs neither the
   * drag band nor the traffic-light / caption-button clearance of the full-window overlay.
   */
  docked?: boolean
}

const glassBtn =
  'weft-glass at-float cursor-pointer rounded-[8px] text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)]'

/** Icon-only glass control: one localized accessible name plus the shared Tooltip. */
function ChromeButton({
  label,
  onClick,
  className = '',
  testId,
  pressed,
  children,
}: {
  label: string
  onClick: () => void
  className?: string
  testId?: string
  pressed?: boolean
  children: ReactNode
}) {
  return (
    <Tooltip label={label}>
      <button
        type="button"
        data-testid={testId}
        aria-label={label}
        aria-pressed={pressed}
        onClick={onClick}
        className={`${glassBtn} flex items-center justify-center ${className}`}
      >
        {children}
      </button>
    </Tooltip>
  )
}

/**
 * Quick Look chrome (#16): top glass bar with the position counter, the side steppers and the
 * icon-only top-right controls. Every control carries a localized accessible name and the shared
 * Tooltip; the zoom / rating / QA bar lives in LightboxActionBar.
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
  docked = false,
}: LightboxChromeProps) {
  const g = useGalleryT()
  const v = useM20VaultT()
  const chromeBtn = 'h-9 w-9 md:h-8 md:w-8'
  const stepperBtn = 'absolute top-1/2 z-10 h-11 w-11 -translate-y-1/2 md:h-9 md:w-9'

  return (
    <>
      {/* Invisible top drag band so desktop users can reposition the window in full-window Lightbox mode. */}
      {!docked && (
        <div
          aria-hidden="true"
          data-testid="lightbox-top-drag-strip"
          className="weft-titlebar-drag absolute inset-x-0 top-0 z-[5] h-9"
        />
      )}

      <LightboxMetaBar asset={asset} mediaKindLabel={mediaKindLabel} position={position} docked={docked} />

      {/* Top-right controls */}
      <div
        data-testid="lightbox-actions-bar"
        className={`${docked ? '' : 'weft-lightbox-actions '}weft-titlebar-nodrag absolute right-3 top-3 z-10 flex items-center gap-1`}
      >
        {onOpenAdjust && (
          <ChromeButton label={v('adjust.trigger')} testId="lightbox-adjust-btn" onClick={onOpenAdjust} className={chromeBtn}>
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </ChromeButton>
        )}
        {onOpenQr && (
          <ChromeButton label={v('qr.trigger')} testId="lightbox-qr-btn" onClick={onOpenQr} className={chromeBtn}>
            <QrCode className="h-3.5 w-3.5" />
          </ChromeButton>
        )}
        <ChromeButton
          label={inspectorLabel}
          testId="lightbox-toggle-inspector"
          pressed={inspectorOpen}
          onClick={onToggleInspector}
          className={chromeBtn}
        >
          {inspectorOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
        </ChromeButton>
        <ChromeButton label={g('lightbox.close')} onClick={onClose} className={chromeBtn}>
          <X className="h-3.5 w-3.5" />
        </ChromeButton>
      </div>

      {/* Side steppers (44px on phones) */}
      {hasPrev && (
        <ChromeButton label={g('lightbox.prev')} onClick={onPrev} className={`left-3 ${stepperBtn}`}>
          <ChevronLeft className="h-4 w-4" />
        </ChromeButton>
      )}
      {hasNext && (
        <ChromeButton label={g('lightbox.next')} onClick={onNext} className={`right-3 ${stepperBtn}`}>
          <ChevronRight className="h-4 w-4" />
        </ChromeButton>
      )}

      <LightboxActionBar
        asset={asset}
        readOnly={readOnly}
        zoom={zoom}
        onQuickQA={onQuickQA}
        onQuickRate={onQuickRate}
      />
    </>
  )
}
