import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type {
  AssetRegionDTO,
  CreateAssetRegionRequest,
  UpdateAssetRegionRequest,
} from '../../../api/types.gen'
import { Tooltip } from '../../../components/ui/Tooltip'
import { useGalleryT } from '../../../i18n/m18GalleryCopy'
import { useRegionCompanionT } from '../../../i18n/regionCompanionCopy'
import { useUIStore } from '../../../state/ui'
import type { SampledColor } from './colorSpace'
import { ImageRegionOverlay } from './ImageRegionOverlay'
import { ImageStageToolbar } from './ImageStageToolbar'
import { PixelLoupeTool } from './PixelLoupeTool'

export type LightboxBackdrop = 'ambient' | 'checker' | 'dark' | 'light'
export type ImageStageToolMode = 'view' | 'region' | 'loupe'

interface ImageStageProps {
  src: string
  onSourceError?: () => void
  alt: string
  compareUrl?: string
  backdrop: LightboxBackdrop
  onChangeBackdrop: (next: LightboxBackdrop) => void
  /** Controlled zoom (the Quick Look chrome owns the pill). Unset = the stage renders its own toolbar. */
  zoom?: number
  onZoomChange?: (zoom: number) => void
  /** Bumping this resets the pan (and the zoom when uncontrolled). `⌘0` or a click on the zoom pill. */
  resetToken?: number
  toolMode?: ImageStageToolMode
  onToolModeChange?: (mode: ImageStageToolMode) => void
  readOnly?: boolean
  regions?: AssetRegionDTO[]
  activeRegionId?: string | null
  focusRegionRequest?: { region: AssetRegionDTO; nonce: number } | null
  onSelectRegion?: (region: AssetRegionDTO) => void
  onCreateRegion?: (req: CreateAssetRegionRequest) => Promise<AssetRegionDTO | void>
  onUpdateRegion?: (regionId: string, req: UpdateAssetRegionRequest) => Promise<AssetRegionDTO | void>
  onDeleteRegion?: (regionId: string) => Promise<void>
  onFindSimilarColor?: (hex: string) => void
  onSaveSwatch?: (color: SampledColor, normalizedPos: { x: number; y: number }) => Promise<void> | void
}

const MIN_ZOOM = 0.25
const MAX_ZOOM = 4
const clampZoom = (value: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(value * 100) / 100))

export function ImageStage({
  src,
  onSourceError,
  alt,
  compareUrl,
  backdrop,
  onChangeBackdrop,
  zoom: controlledZoom,
  onZoomChange,
  resetToken = 0,
  toolMode: controlledMode,
  onToolModeChange,
  readOnly = false,
  regions = [],
  activeRegionId = null,
  focusRegionRequest = null,
  onSelectRegion,
  onCreateRegion,
  onUpdateRegion,
  onDeleteRegion,
  onFindSimilarColor,
  onSaveSwatch,
}: ImageStageProps) {
  const g = useGalleryT()
  const rc = useRegionCompanionT()
  const reducedMotion = useUIStore((s) => s.reducedMotion)
  const controlled = onZoomChange !== undefined

  const [internalZoom, setInternalZoom] = useState(1)
  const [internalMode, setInternalMode] = useState<ImageStageToolMode>('view')
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [panning, setPanning] = useState(false)
  const [compareMode, setCompareMode] = useState(Boolean(compareUrl))
  const [splitPct, setSplitPct] = useState(50)
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null)
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 })
  const compareBoxRef = useRef<HTMLDivElement>(null)
  const draggingSplitRef = useRef(false)
  const lastFocusNonceRef = useRef(0)

  const zoom = controlled ? (controlledZoom ?? 1) : internalZoom
  const toolMode = controlledMode ?? internalMode
  const setToolMode = useCallback(
    (next: ImageStageToolMode) => {
      if (onToolModeChange) onToolModeChange(next)
      else setInternalMode(next)
    },
    [onToolModeChange],
  )

  const applyZoom = useCallback(
    (next: number) => {
      const clamped = clampZoom(next)
      if (controlled) onZoomChange?.(clamped)
      else setInternalZoom(clamped)
      if (clamped <= 1) setPan({ x: 0, y: 0 })
    },
    [controlled, onZoomChange],
  )

  const resetView = useCallback(() => {
    setPan({ x: 0, y: 0 })
    if (controlled) onZoomChange?.(1)
    else setInternalZoom(1)
  }, [controlled, onZoomChange])

  const [appliedResetToken, setAppliedResetToken] = useState(resetToken)
  if (appliedResetToken !== resetToken) {
    setAppliedResetToken(resetToken)
    setPan({ x: 0, y: 0 })
    if (!controlled) setInternalZoom(1)
  }

  useEffect(() => {
    if (!focusRegionRequest || focusRegionRequest.nonce === lastFocusNonceRef.current) return
    lastFocusNonceRef.current = focusRegionRequest.nonce
    let cancelled = false
    const r = focusRegionRequest.region
    const cx = r.kind === 'rect' ? r.x + r.w / 2 : r.x
    const cy = r.kind === 'rect' ? r.y + r.h / 2 : r.y
    const targetZoom =
      r.kind === 'rect' && r.w > 0.05 && r.h > 0.05
        ? clampZoom(Math.min(3, Math.max(1.6, 0.55 / Math.max(r.w, r.h))))
        : clampZoom(Math.max(zoom, 2))
    const baseW = imgEl?.offsetWidth ?? 0
    const baseH = imgEl?.offsetHeight ?? 0
    queueMicrotask(() => {
      if (cancelled) return
      applyZoom(targetZoom)
      if (baseW > 0 && baseH > 0) {
        setPan({ x: Math.round((0.5 - cx) * baseW * targetZoom), y: Math.round((0.5 - cy) * baseH * targetZoom) })
      }
    })
    return () => {
      cancelled = true
    }
  }, [applyZoom, focusRegionRequest, imgEl, zoom])

  useEffect(() => {
    if (!panning) return
    const onMove = (e: MouseEvent) => {
      setPan({
        x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
        y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
      })
    }
    const onUp = () => setPanning(false)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [panning])

  const updateSplitFromClientX = (clientX: number) => {
    const box = compareBoxRef.current
    if (!box) return
    const rect = box.getBoundingClientRect()
    if (rect.width <= 0) return
    const pct = ((clientX - rect.left) / rect.width) * 100
    setSplitPct(Math.max(2, Math.min(98, Math.round(pct))))
  }

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (draggingSplitRef.current) updateSplitFromClientX(e.clientX)
    }
    const onUp = () => {
      draggingSplitRef.current = false
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [])

  const backdropClass =
    backdrop === 'checker'
      ? 'weft-checkerboard'
      : backdrop === 'light'
        ? 'bg-[#f7f7f5]'
        : backdrop === 'dark'
          ? 'bg-[#111110]'
          : ''

  const inCompare = Boolean(compareMode && compareUrl)
  const showRegionsOverlay = !inCompare && toolMode !== 'loupe' && (toolMode === 'region' || regions.length > 0)

  return (
    <div
      data-testid="media-stage-image"
      data-tool-mode={toolMode}
      onWheel={(e) => {
        if (inCompare) return
        e.preventDefault()
        applyZoom(zoom + (e.deltaY < 0 ? 0.15 : -0.15))
      }}
      // `--lightbox-bottom-clear` keeps the picture clear of the filmstrip / action bar; the size container
      // lets the image cap itself to the space that is left (`cqh`) instead of a viewport guess.
      className={`relative flex h-full w-full items-center justify-center overflow-hidden pb-[var(--lightbox-bottom-clear,0px)] select-none [container-type:size] ${backdropClass}`}
    >
      {inCompare && compareUrl ? (
        <div
          ref={compareBoxRef}
          data-testid="image-compare-slider"
          onMouseDown={(e) => {
            draggingSplitRef.current = true
            updateSplitFromClientX(e.clientX)
          }}
          className="relative flex max-h-[min(82vh,calc(100cqh-1.5rem))] max-w-[90%] cursor-ew-resize items-center justify-center overflow-hidden rounded-[6px]"
        >
          <img src={src} onError={onSourceError} alt={alt} draggable={false} className="block max-h-[min(82vh,calc(100cqh-1.5rem))] max-w-full object-contain" />
          <div className="absolute inset-0 overflow-hidden" style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}>
            <img src={compareUrl} alt={`${alt} compare`} draggable={false} className="block h-full w-full object-contain" />
          </div>
          <div className="pointer-events-none absolute bottom-0 top-0 w-0.5 bg-white shadow" style={{ left: `${splitPct}%` }}>
            <span className="absolute left-1/2 top-1/2 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[10px] font-bold text-[#141413] shadow">
              ⇄
            </span>
          </div>
          <span className="weft-glass pointer-events-none absolute left-3 top-3 rounded-[4px] px-2 py-0.5 text-[10px] font-medium text-[var(--ink)]">
            {g('lightbox.compareBefore')}
          </span>
          <span className="weft-glass pointer-events-none absolute right-3 top-3 rounded-[4px] px-2 py-0.5 text-[10px] font-medium text-[var(--ink)]">
            {g('lightbox.compareAfter')}
          </span>
        </div>
      ) : (
        <div
          data-testid="image-stage-transform"
          onMouseDown={(e) => {
            if (toolMode !== 'view' || zoom <= 1) return
            e.preventDefault()
            dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }
            setPanning(true)
          }}
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          className={`relative inline-flex items-center justify-center p-6 transition-transform ${
            reducedMotion || panning ? 'duration-0' : zoom > 1 ? 'duration-150' : 'duration-200'
          } ${toolMode === 'view' ? (panning ? 'cursor-grabbing' : zoom > 1 ? 'cursor-grab' : '') : ''}`}
        >
          <div className="relative inline-block leading-none">
            <img
              ref={setImgEl}
              src={src} onError={onSourceError}
              alt={alt}
              draggable={false}
              className={`block max-h-[min(82vh,calc(100cqh-3rem))] max-w-full object-contain ${controlled ? 'max-md:max-h-[62vh]' : ''}`}
            />
            {showRegionsOverlay && (
              <ImageRegionOverlay
                regions={regions}
                drawingEnabled={toolMode === 'region'}
                readOnly={readOnly}
                zoom={zoom}
                activeRegionId={activeRegionId}
                onSelectRegion={onSelectRegion}
                onCreateRegion={onCreateRegion}
                onUpdateRegion={onUpdateRegion}
                onDeleteRegion={onDeleteRegion}
              />
            )}
          </div>
        </div>
      )}

      {!inCompare && (
        <PixelLoupeTool
          active={toolMode === 'loupe'}
          imageEl={imgEl}
          imageSrc={src}
          readOnly={readOnly}
          onFindSimilarColor={onFindSimilarColor}
          onSaveSwatch={onSaveSwatch}
          onClose={() => setToolMode('view')}
        />
      )}

      {!inCompare && toolMode !== 'view' && (
        <div
          data-testid="image-stage-mode-banner"
          className="weft-glass-float absolute left-1/2 top-14 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--line-strong)] px-3 py-1 text-[11px] text-[var(--ink)] shadow-[var(--shadow-popover)]"
        >
          <span className="h-2 w-2 rounded-full bg-[var(--signal)]" />
          <span>{toolMode === 'region' ? rc('tools.regionActive') : rc('tools.loupeActive')}</span>
          <Tooltip label={rc('tools.exit')}>
            <button
              type="button"
              data-testid="image-stage-exit-tool"
              aria-label={rc('tools.exit')}
              onClick={() => setToolMode('view')}
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
            >
              <X className="h-3 w-3" />
            </button>
          </Tooltip>
        </div>
      )}

      <ImageStageToolbar
        backdrop={backdrop}
        onChangeBackdrop={onChangeBackdrop}
        toolMode={toolMode}
        onToolModeChange={setToolMode}
        compareUrl={compareUrl}
        compareMode={compareMode}
        onToggleCompare={() => setCompareMode((v) => !v)}
        controlled={controlled}
        zoom={zoom}
        onAdjustZoom={(delta) => applyZoom(zoom + delta)}
        onResetView={resetView}
      />
    </div>
  )
}
