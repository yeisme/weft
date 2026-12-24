import { useRef, useState } from 'react'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { InspectorContent, useInspectorHost } from '../../app/InspectorSelection'
import { useIsMobile } from '../../app/useIsMobile'
import { MobileBottomSheet } from '../../components/ui/MobileBottomSheet'
import { useI18n } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useUIStore } from '../../state/ui'
import type { BilingualViewMode } from '../../components/translation/BilingualBar'
import { AssetInspector } from './AssetInspector'
import { AssetShareQrModal } from './AssetShareQrModal'
import { ImageQuickAdjustModal } from './ImageQuickAdjustModal'
import { AudioStage } from './media/AudioStage'
import { FileStage } from './media/FileStage'
import { DocumentStage } from './media/DocumentStage'
import { ImageStage, type LightboxBackdrop } from './media/ImageStage'
import { useLightboxRegions } from './media/useLightboxRegions'
import { VideoStage } from './media/VideoStage'
import { documentUrl, needsFileStage, isSandboxedHtmlOrSvg, resolveAssetMediaKind } from './media/mediaKind'
import { LightboxAmbient } from './LightboxAmbient'
import { LightboxChrome } from './LightboxChrome'
import { LightboxDocumentPane } from './LightboxDocumentPane'
import { LightboxFilmstrip } from './LightboxFilmstrip'
import { hasLightboxActionBar, hasLightboxFilmstrip, useLightboxBottomInset } from './lightboxLayout'
import { useBorrowedFocus } from './useBorrowedFocus'
import { useLightboxDrawerDock } from './useLightboxDrawerDock'
import { useLightboxShortcuts } from './useLightboxShortcuts'

interface AssetLightboxProps {
  asset?: AssetDTO
  compareUrl?: string
  hasPrev: boolean
  hasNext: boolean
  readOnly: boolean
  /** Listed siblings around `asset` (drives the filmstrip and the position counter). */
  siblings?: AssetDTO[]
  /** Length of the whole list, which may be longer than the siblings that are loaded. */
  total?: number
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
 * Quick Look 2.0 (#16) + Wave 1B Region Pin (`R`) & Pixel Loupe (`I`). On desktop it is docked in the
 * stage (`--z-lightbox-stage`, under the floating Agent bar) beside the one global right drawer: the
 * drawer shows the Agent by default and this asset's region-aware inspector on its Details tab. Phones
 * keep the full-screen overlay at layer 65 (`--z-lightbox`) with the inspector in a bottom sheet.
 */
export function AssetLightbox({
  asset,
  compareUrl,
  hasPrev,
  hasNext,
  readOnly,
  siblings,
  total,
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
  const inspectorHost = useInspectorHost()
  const [backdrop, setBackdrop] = useState<LightboxBackdrop>('ambient')
  // Phones own a local bottom sheet; desktop mirrors and toggles the global right drawer.
  const [sheetOpen, setSheetOpen] = useState(false)
  const drawerOpen = useUIStore((s) => s.inspectorOpen && s.rightDrawerMode === 'pinned')
  const inspectorOpen = isMobile ? sheetOpen : drawerOpen
  useLightboxDrawerDock(!isMobile)
  const [bilingualView, setBilingualView] = useState<BilingualViewMode>('original')
  const [zoomState, setZoomState] = useState({ id: '', zoom: 1 })
  const [resetToken, setResetToken] = useState(0)
  const [qrOpen, setQrOpen] = useState(false)
  const [adjustOpen, setAdjustOpen] = useState(false)

  const blob = asset?.blob
  const mediaKind = asset ? resolveAssetMediaKind(asset) : 'image'
  const isHtmlOrSvg = asset ? isSandboxedHtmlOrSvg(blob?.mime, mediaKind) : false
  const isPdf = (blob?.mime ?? '').toLowerCase() === 'application/pdf'
  const [failedId, setFailedId] = useState('')
  const playback = mediaKind === 'video' || mediaKind === 'audio'
  const fileStage = asset && needsFileStage(asset, failedId === asset.id)
  const supportsBilingualDoc = !fileStage && Boolean(asset) && mediaKind === 'document' && !isHtmlOrSvg && !isPdf
  const useSandboxedDocument = mediaKind === 'document' || mediaKind === 'interactive' || isHtmlOrSvg
  const isImageStage = !fileStage && Boolean(asset) && mediaKind === 'image' && !isHtmlOrSvg

  const assetId = asset?.id ?? ''
  const root = useRef<HTMLDivElement>(null)
  useBorrowedFocus(root, assetId)
  const zoom = zoomState.id === assetId ? zoomState.zoom : 1
  const setZoom = (next: number) => {
    if (asset) setZoomState({ id: asset.id, zoom: Math.max(0.25, Math.min(4, Math.round(next * 100) / 100)) })
  }
  const resetZoom = () => {
    setZoomState({ id: assetId, zoom: 1 })
    setResetToken((token) => token + 1)
  }
  const toggleInspector = () => (isMobile ? setSheetOpen((open) => !open) : useUIStore.getState().toggleInspector())

  const shortcutsEnabled = !(isMobile && sheetOpen)
  const regionCtl = useLightboxRegions({ assetId, isImageStage, shortcutsEnabled })

  const currentIndex = asset && siblings ? siblings.findIndex((item) => item.id === asset.id) : -1
  const position = currentIndex >= 0 && siblings ? { index: currentIndex + 1, total: Math.max(total ?? 0, siblings.length) } : null
  const bottomInset = useLightboxBottomInset({
    docked: !isMobile,
    actionBar: hasLightboxActionBar(isImageStage, readOnly),
    filmstrip: hasLightboxFilmstrip(siblings?.length ?? 0, currentIndex),
  })

  useLightboxShortcuts({
    asset,
    hasPrev,
    hasNext,
    readOnly,
    onClose: () => {
      if (regionCtl.toolMode !== 'view') {
        regionCtl.setToolMode('view')
        return
      }
      onClose()
    },
    onPrev,
    onNext,
    // On image stages `I` toggles Pixel Loupe eyedropper; on non-image stages `I` preserves inspector toggle.
    onToggleInspector: isImageStage
      ? () => regionCtl.setToolMode(regionCtl.toolMode === 'loupe' ? 'view' : 'loupe')
      : toggleInspector,
    onResetZoom: resetZoom,
    onQuickRate,
    enabled: shortcutsEnabled,
  })

  if (!asset) return null

  const originalUrl = asset.content_url || resolveAssetMediaUrl(asset.id, 'original')
  const videoUrl = asset.display_url || originalUrl
  const imageUrl = asset.display_url || asset.preview_url || resolveAssetMediaUrl(asset.id, 'preview1024')
  const mediaKindLabel = t(`media.${mediaKind}` as 'media.image')

  const inspector = (
    <AssetInspector
      assetId={asset.id}
      initialAsset={asset}
      readOnly={readOnly}
      activeRegionId={regionCtl.focusedRegionId}
      onFocusRegion={isImageStage ? regionCtl.focusRegion : undefined}
      onEnterRegionMode={isImageStage ? () => regionCtl.setToolMode('region') : undefined}
      // Docked, the floating composer stays on screen beside the file, so the mention lands there and
      // Quick Look stays open; the full-screen phone overlay covers the composer and has to close.
      onAfterMentionRegion={isMobile ? onClose : undefined}
      onUpdated={onUpdated}
      onDeleted={onDeleted}
      onFilterByColor={onFindSimilarColor}
      onFilterByTag={onFilterByTag}
      onSelectAsset={onSelectAssetId}
    />
  )

  return (
    <div
      ref={root}
      tabIndex={-1}
      data-testid="asset-lightbox"
      data-docked={isMobile ? undefined : 'true'}
      role="dialog"
      // Docked Quick Look leaves the global sidebar interactive, so only the phone overlay is modal.
      aria-modal={isMobile ? true : undefined}
      aria-label={asset.title || asset.id}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      style={bottomInset}
      className={`flex items-stretch bg-black/80 outline-none focus-visible:shadow-none ${
        isMobile ? 'fixed inset-0 z-[65]' : 'absolute inset-0 z-[var(--z-lightbox-stage)]'
      }`}
    >
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden bg-[var(--bg-canvas)]">
        {isImageStage && <LightboxAmbient color={blob?.palette?.[0]} />}

        <div className="relative z-[1] flex h-full w-full min-w-0">
          {fileStage ? (
            <FileStage key={asset.id} asset={asset} playback={playback} readOnly={readOnly} />
          ) : mediaKind === 'video' ? (
            <VideoStage key={asset.id} src={videoUrl} poster={blob?.preview === 'ready' ? asset.preview_url : undefined}
              onError={() => setFailedId(asset.id)} title={asset.title || asset.id} readOnly={readOnly} />
          ) : mediaKind === 'audio' ? (
            <AudioStage src={asset.display_url || originalUrl} onError={() => setFailedId(asset.id)} title={asset.title || asset.id} mime={blob?.mime} durationMs={blob?.duration_ms} />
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
              src={documentUrl(asset)}
              mime={blob?.mime}
              mediaKind={mediaKind}
              title={asset.title || asset.id}
              onAssetClick={onSelectAssetId}
            />
          ) : (
            <ImageStage
              key={asset.id}
              src={imageUrl}
              onSourceError={() => setFailedId(asset.id)}
              alt={asset.title || asset.id}
              compareUrl={compareUrl}
              backdrop={backdrop}
              onChangeBackdrop={setBackdrop}
              zoom={zoom}
              onZoomChange={setZoom}
              resetToken={resetToken}
              toolMode={regionCtl.toolMode}
              onToolModeChange={regionCtl.setToolMode}
              readOnly={readOnly}
              regions={regionCtl.regions}
              activeRegionId={regionCtl.focusedRegionId}
              focusRegionRequest={regionCtl.focusRequest}
              onSelectRegion={(region) => regionCtl.setFocusedRegionId(region.id)}
              onCreateRegion={regionCtl.createRegion}
              onUpdateRegion={regionCtl.updateRegion}
              onDeleteRegion={regionCtl.deleteRegion}
              onFindSimilarColor={onFindSimilarColor}
              onSaveSwatch={regionCtl.saveSwatch}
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
          docked={!isMobile}
        />

        {siblings && currentIndex >= 0 && (
          <LightboxFilmstrip items={siblings} currentIndex={currentIndex} onSelect={(id) => onSelectAssetId?.(id)} />
        )}
      </div>

      {isMobile ? (
        <MobileBottomSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title={g('lightbox.inspectorSheet')}
          closeLabel={g('sheet.close')}
          testId="lightbox-inspector-sheet"
        >
          <div data-testid="lightbox-inspector-rail">
            {sheetOpen && (
              <div data-testid="lightbox-inspector-body" className="pb-2">
                {inspector}
              </div>
            )}
          </div>
        </MobileBottomSheet>
      ) : (
        // The inspector joins the global drawer's Details tab without stealing the Agent tab. A page
        // rendered without the shell (no host) falls back to an inline rail that mirrors the drawer state.
        <InspectorContent title={asset.title || asset.id} activate={false}>
          {inspectorHost ? (
            <div data-testid="lightbox-inspector-rail" className="h-full min-h-0">
              <div data-testid="lightbox-inspector-body" className="h-full">
                {inspector}
              </div>
            </div>
          ) : (
            drawerOpen && (
              <aside
                data-testid="lightbox-inspector-rail"
                className="h-full w-[296px] shrink-0 overflow-y-auto border-l border-[var(--line)] bg-[var(--bg-rail)]"
              >
                <div data-testid="lightbox-inspector-body" className="pb-2">
                  {inspector}
                </div>
              </aside>
            )
          )}
        </InspectorContent>
      )}

      <AssetShareQrModal open={qrOpen} onClose={() => setQrOpen(false)} assetId={asset.id} title={asset.title} />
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
