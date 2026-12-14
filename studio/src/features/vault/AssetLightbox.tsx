import { useState } from 'react'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { useIsMobile } from '../../app/useIsMobile'
import { MobileBottomSheet } from '../../components/ui/MobileBottomSheet'
import { useI18n } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import type { BilingualViewMode } from '../../components/translation/BilingualBar'
import { AssetInspector } from './AssetInspector'
import { AssetShareQrModal } from './AssetShareQrModal'
import { ImageQuickAdjustModal } from './ImageQuickAdjustModal'
import { AudioStage } from './media/AudioStage'
import { DocumentStage } from './media/DocumentStage'
import { ImageStage, type LightboxBackdrop } from './media/ImageStage'
import { VideoStage } from './media/VideoStage'
import { isSandboxedHtmlOrSvg, resolveAssetMediaKind } from './media/mediaKind'
import { LightboxAmbient } from './LightboxAmbient'
import { LightboxChrome } from './LightboxChrome'
import { LightboxDocumentPane } from './LightboxDocumentPane'
import { LightboxFilmstrip } from './LightboxFilmstrip'
import { useLightboxShortcuts } from './useLightboxShortcuts'

interface AssetLightboxProps {
  asset?: AssetDTO
  compareUrl?: string
  hasPrev: boolean
  hasNext: boolean
  readOnly: boolean
  /** Listed siblings around `asset` (drives the filmstrip and the position counter). */
  siblings?: AssetDTO[]
  onClose: () => void
  onPrev: () => void
  onNext: () => void
  onQuickQA: (asset: AssetDTO, qa: QAStatus) => Promise<void> | void
  onQuickRate?: (asset: AssetDTO, rating: number) => Promise<void> | void
  onUpdated: (asset: AssetDTO) => void
  onDeleted: (assetId: string) => void
  onFindSimilarColor: (hex: string) => void
  onFilterByTag?: (tag: string) => void
  onSelectAssetId?: (assetId: string) => void
}

const ZOOM_STEP = 0.25

/**
 * Quick Look 2.0 (#16). Layer 65 — the named `--z-lightbox` lane: above the mini-player (55) and
 * the Agent bar (60), under the phone sheet (72) and Modal (75). On phones the inspector rail
 * becomes a collapsible bottom sheet so the media stage keeps most of the viewport.
 */
export function AssetLightbox({
  asset,
  compareUrl,
  hasPrev,
  hasNext,
  readOnly,
  siblings,
  onClose,
  onPrev,
  onNext,
  onQuickQA,
  onQuickRate,
  onUpdated,
  onDeleted,
  onFindSimilarColor,
  onFilterByTag,
  onSelectAssetId,
}: AssetLightboxProps) {
  const { t } = useI18n()
  const g = useGalleryT()
  const isMobile = useIsMobile()
  const [backdrop, setBackdrop] = useState<LightboxBackdrop>('ambient')
  const [inspectorOpen, setInspectorOpen] = useState(() => !isMobile)
  const [bilingualView, setBilingualView] = useState<BilingualViewMode>('original')
  const [zoomState, setZoomState] = useState({ id: '', zoom: 1 })
  const [resetToken, setResetToken] = useState(0)
  const [qrOpen, setQrOpen] = useState(false)
  const [adjustOpen, setAdjustOpen] = useState(false)

  const blob = asset?.blob
  const mediaKind = asset ? resolveAssetMediaKind(asset) : 'image'
  const isHtmlOrSvg = asset ? isSandboxedHtmlOrSvg(blob?.mime, mediaKind) : false
  const isPdf = (blob?.mime ?? '').toLowerCase() === 'application/pdf'
  const supportsBilingualDoc = Boolean(asset) && mediaKind === 'document' && !isHtmlOrSvg && !isPdf
  const useSandboxedDocument = mediaKind === 'document' || mediaKind === 'interactive' || isHtmlOrSvg
  const isImageStage = Boolean(asset) && mediaKind === 'image' && !isHtmlOrSvg

  const zoom = zoomState.id === asset?.id ? zoomState.zoom : 1
  const setZoom = (next: number) => {
    if (asset) setZoomState({ id: asset.id, zoom: Math.max(0.25, Math.min(4, Math.round(next * 100) / 100)) })
  }
  const resetZoom = () => {
    setZoomState({ id: asset?.id ?? '', zoom: 1 })
    setResetToken((token) => token + 1)
  }
  const toggleInspector = () => setInspectorOpen((open) => !open)

  const currentIndex = asset && siblings ? siblings.findIndex((item) => item.id === asset.id) : -1
  const position = currentIndex >= 0 && siblings ? { index: currentIndex + 1, total: siblings.length } : null

  useLightboxShortcuts({
    asset,
    hasPrev,
    hasNext,
    readOnly,
    onClose,
    onPrev,
    onNext,
    onToggleInspector: toggleInspector,
    onResetZoom: resetZoom,
    onQuickRate,
    // The phone sheet owns Escape / arrows while it is open.
    enabled: !(isMobile && inspectorOpen),
  })

  if (!asset) return null

  const originalUrl = asset.content_url || resolveAssetMediaUrl(asset.id, 'original')
  const imageUrl = asset.preview_url || resolveAssetMediaUrl(asset.id, 'preview1024')
  const mediaKindLabel = t(`media.${mediaKind}` as 'media.image')
  const inspector = inspectorOpen ? (
    <div data-testid="lightbox-inspector-body" className="pb-2">
      <AssetInspector
        assetId={asset.id}
        initialAsset={asset}
        readOnly={readOnly}
        onUpdated={onUpdated}
        onDeleted={onDeleted}
        onFilterByColor={onFindSimilarColor}
        onFilterByTag={onFilterByTag}
        onSelectAsset={onSelectAssetId}
      />
    </div>
  ) : null

  return (
    <div
      data-testid="asset-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={asset.title || asset.id}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      className="fixed inset-0 z-[65] flex items-stretch bg-black/80"
    >
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-[var(--bg-canvas)]">
        {isImageStage && <LightboxAmbient color={blob?.palette?.[0]} />}

        <div className="relative z-[1] flex h-full w-full min-w-0">
          {mediaKind === 'video' ? (
            <VideoStage src={originalUrl} title={asset.title || asset.id} readOnly={readOnly} />
          ) : mediaKind === 'audio' ? (
            <AudioStage src={originalUrl} title={asset.title || asset.id} mime={blob?.mime} durationMs={blob?.duration_ms} />
          ) : supportsBilingualDoc && bilingualView !== 'original' ? (
            <LightboxDocumentPane
              asset={asset}
              readOnly={readOnly}
              bilingualView={bilingualView}
              onViewChange={setBilingualView}
              onSelectAssetId={onSelectAssetId}
            />
          ) : useSandboxedDocument ? (
            <DocumentStage
              src={originalUrl}
              mime={blob?.mime}
              mediaKind={mediaKind}
              title={asset.title || asset.id}
              onAssetClick={onSelectAssetId}
            />
          ) : (
            <ImageStage
              key={asset.id}
              src={imageUrl}
              alt={asset.title || asset.id}
              compareUrl={compareUrl}
              backdrop={backdrop}
              onChangeBackdrop={setBackdrop}
              zoom={zoom}
              onZoomChange={setZoom}
              resetToken={resetToken}
            />
          )}
        </div>

        <LightboxChrome
          asset={asset}
          mediaKindLabel={mediaKindLabel}
          position={position}
          inspectorOpen={inspectorOpen}
          inspectorLabel={isMobile ? g('lightbox.inspectorSheet') : t('lightbox.toggleInspector')}
          readOnly={readOnly}
          zoom={isImageStage ? { percent: Math.round(zoom * 100), onReset: resetZoom, onZoomIn: () => setZoom(zoom + ZOOM_STEP), onZoomOut: () => setZoom(zoom - ZOOM_STEP) } : null}
          onToggleInspector={toggleInspector}
          onClose={onClose}
          hasPrev={hasPrev}
          hasNext={hasNext}
          onPrev={onPrev}
          onNext={onNext}
          onQuickQA={onQuickQA}
          onQuickRate={onQuickRate}
          onOpenQr={() => setQrOpen(true)}
          onOpenAdjust={isImageStage ? () => setAdjustOpen(true) : undefined}
        />

        {siblings && currentIndex >= 0 && (
          <LightboxFilmstrip
            items={siblings}
            currentIndex={currentIndex}
            onSelect={(id) => onSelectAssetId?.(id)}
          />
        )}
      </div>

      {isMobile ? (
        <MobileBottomSheet
          open={inspectorOpen}
          onClose={() => setInspectorOpen(false)}
          title={g('lightbox.inspectorSheet')}
          closeLabel={g('sheet.close')}
          testId="lightbox-inspector-sheet"
        >
          <div data-testid="lightbox-inspector-rail">{inspector}</div>
        </MobileBottomSheet>
      ) : (
        inspectorOpen && (
          <aside
            data-testid="lightbox-inspector-rail"
            className="h-full w-[296px] shrink-0 overflow-y-auto border-l border-[var(--line)] bg-[var(--bg-rail)]"
          >
            {inspector}
          </aside>
        )
      )}

      <AssetShareQrModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        assetId={asset.id}
        title={asset.title}
      />
      {isImageStage && (
        <ImageQuickAdjustModal
          open={adjustOpen}
          onClose={() => setAdjustOpen(false)}
          asset={asset}
          readOnly={readOnly}
          onSavedCopy={(next) => onUpdated(next)}
        />
      )}
    </div>
  )
}
