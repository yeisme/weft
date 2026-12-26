import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import type { AssetDTO, QAStatus } from '../../api/types.gen'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { InspectorContent, useInspectorHost } from '../../app/InspectorSelection'
import { useIsMobile } from '../../app/useIsMobile'
import { MobileBottomSheet } from '../../components/ui/MobileBottomSheet'
import { useI18n } from '../../i18n'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { useRegionCompanionT } from '../../i18n/regionCompanionCopy'
import { useUIStore } from '../../state/ui'
import { useWindowTitle } from '../../app/windowTitle'
import { AssetInspector } from './AssetInspector'
import { AssetShareQrModal } from './AssetShareQrModal'
import { ImageQuickAdjustModal } from './ImageQuickAdjustModal'
import { AudioStage } from './media/AudioStage'
import { FileStage } from './media/FileStage'
import { DocumentStage } from './media/DocumentStage'
import { ImageStage } from './media/ImageStage'
import { useLightboxRegions } from './media/useLightboxRegions'
import { VideoStage } from './media/VideoStage'
import { documentUrl, inTrash, isSandboxedHtmlOrSvg, isScriptedSvgAsset, isSvgAsset, needsFileStage, resolveAssetMediaKind } from './media/mediaKind'
import { useLookInset } from './lightboxLayout'
import { LookBar, type LookGround } from './look/LookBar'
import { LookStrip } from './look/LookStrip'
import { SavedPage } from './look/SavedPage'
import './look/look.css'
import { isLink } from './objects/objectKind'
import { useBorrowedFocus } from './useBorrowedFocus'
import { useLightboxDrawerDock } from './useLightboxDrawerDock'
import { useLightboxShortcuts } from './useLightboxShortcuts'

interface AssetLightboxProps {
  asset?: AssetDTO
  /** The other one of two pictures that are ticked. */
  compareUrl?: string
  compareTitle?: string
  hasPrev: boolean
  hasNext: boolean
  readOnly: boolean
  /** Off when the page it lies on describes the asset itself, as the trash does. */
  details?: boolean
  /** Listed siblings around `asset` (drives the filmstrip and the position counter). */
  siblings?: AssetDTO[]
  /** Length of the whole list, which may be longer than the siblings that are loaded. */
  total?: number
  onClose: () => void
  onPrev: () => void
  onNext: () => void
  onQuickQA?: (asset: AssetDTO, qa: QAStatus) => Promise<void> | void
  onQuickRate?: (asset: AssetDTO, rating: number) => Promise<void> | void
  onUpdated: (asset: AssetDTO) => void
  onDeleted: (assetId: string) => void
  onFindSimilarColor: (hex: string) => void
  onFilterByTag?: (tag: string) => void
  onSelectAssetId?: (assetId: string) => void
}

export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 8

/**
 * Quick Look: the thing itself, as large as the stage allows, with regions (`R`) and a loupe (`I`) on pictures. On the desktop
 * it lies in the stage, under the Agent's box and beside the right drawer, which shows the details. On a phone it covers the
 * window and the details come up in a sheet.
 */
export function AssetLightbox({
  asset,
  compareUrl,
  compareTitle,
  hasPrev,
  hasNext,
  readOnly,
  details = true,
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
  const rc = useRegionCompanionT()
  const isMobile = useIsMobile()
  const inspectorHost = useInspectorHost()
  const [ground, setGround] = useState<LookGround>('plain')
  const [comparing, setComparing] = useState(true)
  // Phones own a local bottom sheet; desktop mirrors and toggles the global right drawer.
  const [sheetOpen, setSheetOpen] = useState(false)
  const drawerOpen = useUIStore((s) => s.inspectorOpen && s.rightDrawerMode === 'pinned')
  const inspectorOpen = isMobile ? sheetOpen : drawerOpen
  useLightboxDrawerDock(!isMobile)
  const [zoomState, setZoomState] = useState({ id: '', zoom: 1 })
  const [resetToken, setResetToken] = useState(0)
  const [qrOpen, setQrOpen] = useState(false)
  const [adjustOpen, setAdjustOpen] = useState(false)

  const blob = asset?.blob
  const mediaKind = asset ? resolveAssetMediaKind(asset) : 'image'
  const vector = Boolean(asset) && isSvgAsset(asset!)
  // Drawn as a picture an SVG cannot run anything. Only one that is meant to do so gets a frame of its own.
  const framed = Boolean(asset) && isSandboxedHtmlOrSvg(blob?.mime, mediaKind) && !(vector && !isScriptedSvgAsset(asset!))
  const [failedId, setFailedId] = useState('')
  const playback = mediaKind === 'video' || mediaKind === 'audio'
  const fileStage = asset && needsFileStage(asset, failedId === asset.id)
  const useSandboxedDocument = mediaKind === 'document' || mediaKind === 'interactive' || framed
  const isImageStage = !fileStage && Boolean(asset) && mediaKind === 'image' && !framed

  const assetId = asset?.id ?? ''
  useWindowTitle(asset?.title || assetId, 3)
  const root = useRef<HTMLDivElement>(null)
  useBorrowedFocus(root, assetId)
  const zoom = zoomState.id === assetId ? zoomState.zoom : 1
  const setZoom = (next: number) => {
    if (asset) setZoomState({ id: asset.id, zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(next * 100) / 100)) })
  }
  const resetZoom = () => {
    setZoomState({ id: assetId, zoom: 1 })
    setResetToken((token) => token + 1)
  }
  const toggleInspector = () => (isMobile ? setSheetOpen((open) => !open) : useUIStore.getState().toggleInspector())

  const shortcutsEnabled = !(isMobile && sheetOpen)
  const regionCtl = useLightboxRegions({ assetId, isImageStage, shortcutsEnabled, marks: Boolean(asset) && !inTrash(asset!) })

  const currentIndex = asset && siblings ? siblings.findIndex((item) => item.id === asset.id) : -1
  const position = currentIndex >= 0 && siblings ? { index: currentIndex + 1, total: Math.max(total ?? 0, siblings.length) } : null
  const inset = useLookInset({ docked: !isMobile, foot: isImageStage || (currentIndex >= 0 && (siblings?.length ?? 0) > 1) })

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

  const inspector = (
    <AssetInspector
      assetId={asset.id}
      initialAsset={asset}
      readOnly={readOnly}
      beside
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

  const tool = regionCtl.toolMode
  const step = (side: 'prev' | 'next', go: () => void) => (
    <button type="button" className="weft-look-step" data-side={side} aria-label={g(`lightbox.${side}`)} onClick={go}>{side === 'prev' ? <ChevronLeft size={20} /> : <ChevronRight size={20} />}</button>
  )

  return (
    <div
      ref={root}
      tabIndex={-1}
      data-testid="asset-lightbox"
      data-docked={isMobile ? undefined : 'true'}
      data-ground={isImageStage ? ground : undefined}
      // The ground brings its own ink along, so that the line above stays legible on it.
      data-theme={isImageStage && (ground === 'dark' || ground === 'light') ? ground : undefined}
      role="dialog"
      // Docked, the side bar stays usable, so only the phone's version is modal.
      aria-modal={isMobile ? true : undefined}
      aria-label={asset.title || asset.id}
      style={inset}
      className={`weft-look ${isMobile ? 'fixed inset-0 z-[65]' : 'absolute inset-0 z-[var(--z-lightbox-stage)]'}`}
    >
      <LookBar asset={asset} position={position} readOnly={readOnly} covers={isMobile} onQA={onQuickQA} onQr={() => setQrOpen(true)} onClose={onClose}
        panel={isMobile && !details ? undefined : { open: inspectorOpen, label: isMobile ? g('lightbox.inspectorSheet') : t('lightbox.toggleInspector'), onToggle: toggleInspector }}
        picture={isImageStage ? {
          ground, onGround: setGround, tool, onTool: regionCtl.setToolMode, onAdjust: () => setAdjustOpen(true),
          compare: compareUrl ? { on: comparing, onToggle: () => setComparing((on) => !on) } : undefined,
        } : undefined} />

      <div className="weft-look-stage">
        {isImageStage && tool !== 'view' && (
          <div className="weft-look-hint" data-testid="image-stage-mode-banner">
            <span>{rc(tool === 'region' ? 'tools.regionActive' : 'tools.loupeActive')}</span>
            <button type="button" data-testid="image-stage-exit-tool" aria-label={rc('tools.exit')} onClick={() => regionCtl.setToolMode('view')}><X size={14} /></button>
          </div>
        )}
        <div className="relative z-[1] flex h-full w-full min-w-0">
          {fileStage ? (
            <FileStage key={asset.id} asset={asset} playback={playback} readOnly={readOnly} />
          ) : mediaKind === 'video' ? (
            <VideoStage key={asset.id} src={videoUrl} poster={blob?.preview === 'ready' ? asset.preview_url : undefined}
              onError={() => setFailedId(asset.id)} title={asset.title || asset.id} readOnly={readOnly} />
          ) : mediaKind === 'audio' ? (
            <AudioStage src={asset.display_url || originalUrl} onError={() => setFailedId(asset.id)} title={asset.title || asset.id} durationMs={blob?.duration_ms} />
          ) : mediaKind === 'document' && isLink(asset) ? (
            <SavedPage key={asset.id} asset={asset} readOnly={readOnly} onAssetClick={onSelectAssetId} />
          ) : useSandboxedDocument ? (
            <DocumentStage
              src={documentUrl(asset)}
              mime={blob?.mime}
              mediaKind={mediaKind}
              title={asset.title || asset.id}
              language={asset.language}
              onAssetClick={onSelectAssetId}
            />
          ) : (
            <ImageStage
              key={asset.id}
              src={imageUrl}
              onSourceError={() => setFailedId(asset.id)}
              alt={asset.title || asset.id}
              vectorRatio={vector ? (blob?.width || 1) / (blob?.height || 1) : undefined}
              compareUrl={comparing ? compareUrl : undefined}
              compareTitle={compareTitle}
              checkered={ground === 'checker'}
              zoom={zoom}
              onZoomChange={setZoom}
              resetToken={resetToken}
              toolMode={tool}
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

        {hasPrev && step('prev', onPrev)}
        {hasNext && step('next', onNext)}
        {!isMobile && (
          <LookStrip items={siblings ?? []} currentIndex={currentIndex} onSelect={(id) => onSelectAssetId?.(id)}
            zoom={isImageStage && !(comparing && compareUrl) ? { percent: Math.round(zoom * 100), fits: zoom === 1, onReset: resetZoom, onIn: () => setZoom(zoom < 1 ? zoom + 0.25 : zoom * 1.25), onOut: () => setZoom(zoom <= 1 ? zoom - 0.25 : zoom / 1.25) } : undefined} />
        )}
      </div>

      {!details ? null : isMobile ? (
        <MobileBottomSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title={g('lightbox.inspectorSheet')}
          closeLabel={g('sheet.close')}
          testId="lightbox-inspector-sheet"
          className="weft-panel-sheet"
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
