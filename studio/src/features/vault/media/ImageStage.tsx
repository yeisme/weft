import { useCallback, useEffect, useRef, useState } from 'react'
import { MoveHorizontal } from 'lucide-react'
import type {
  AssetRegionDTO,
  CreateAssetRegionRequest,
  UpdateAssetRegionRequest,
} from '../../../api/types.gen'
import { useUIStore } from '../../../state/ui'
import type { SampledColor } from './colorSpace'
import { ImageRegionOverlay } from './ImageRegionOverlay'
import { PixelLoupeTool } from './PixelLoupeTool'

export type ImageStageToolMode = 'view' | 'region' | 'loupe'

interface ImageStageProps {
  src: string
  onSourceError?: () => void
  alt: string
  /** Another picture that lies on top of this one, up to a line that can be dragged. */
  compareUrl?: string
  compareTitle?: string
  /** Width over height of a drawing. It has no size of its own and fills the stage. */
  vectorRatio?: number
  /** Squares behind the picture, to see what is transparent. */
  checkered?: boolean
  zoom: number
  onZoomChange: (zoom: number) => void
  /** One more puts the picture back into the middle. */
  resetToken?: number
  toolMode: ImageStageToolMode
  onToolModeChange: (mode: ImageStageToolMode) => void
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
const MAX_ZOOM = 8
const clampZoom = (value: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(value * 100) / 100))

/** A picture that fits the stage. A pinch, the wheel of a mouse or a double click brings it closer, right where the pointer is. */
export function ImageStage({
  src,
  onSourceError,
  alt,
  compareUrl,
  compareTitle,
  vectorRatio,
  checkered = false,
  zoom,
  onZoomChange,
  resetToken = 0,
  toolMode,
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
  const reducedMotion = useUIStore((s) => s.reducedMotion)

  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [panning, setPanning] = useState(false)
  /** Follows the fingers without a transition. */
  const [pinching, setPinching] = useState(false)
  const [splitPct, setSplitPct] = useState(50)
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 })
  const compareBoxRef = useRef<HTMLDivElement>(null)
  const draggingSplitRef = useRef(false)
  const lastFocusNonceRef = useRef(0)
  const pinchEnd = useRef(0)

  /** `at` is the point that stays where it is, measured from the middle of the picture at rest. */
  const applyZoom = useCallback(
    (next: number, at = { x: 0, y: 0 }) => {
      const to = clampZoom(next)
      setPan((was) => (to <= 1 ? { x: 0, y: 0 } : { x: at.x - ((at.x - was.x) * to) / zoom, y: at.y - ((at.y - was.y) * to) / zoom }))
      onZoomChange(to)
    },
    [onZoomChange, zoom],
  )

  const [appliedResetToken, setAppliedResetToken] = useState(resetToken)
  if (appliedResetToken !== resetToken) {
    setAppliedResetToken(resetToken)
    setPan({ x: 0, y: 0 })
  }
  // Closer or further with the buttons goes to the middle, and back to the whole picture puts it straight again.
  if (zoom <= 1 && (pan.x || pan.y)) setPan({ x: 0, y: 0 })

  /** From the middle of the free part of the stage to the pointer. */
  const fromMiddle = (e: { clientX: number; clientY: number }) => {
    const stage = stageRef.current
    if (!stage) return { x: 0, y: 0 }
    const box = stage.getBoundingClientRect()
    const below = parseFloat(getComputedStyle(stage).paddingBottom) || 0
    return { x: e.clientX - (box.left + box.width / 2), y: e.clientY - (box.top + (box.height - below) / 2) }
  }

  // A listener of its own, because the page must not scroll or zoom along and the usual ones may not say so.
  const onWheelRef = useRef<(e: WheelEvent) => void>(() => {})
  useEffect(() => {
    onWheelRef.current = (e) => {
      if (compareUrl) return
      e.preventDefault()
      const pinch = e.ctrlKey || e.metaKey
      // A mouse wheel turns in whole notches. Two fingers on a trackpad move the picture, once it is larger than the stage.
      const notch = !pinch && !e.deltaX && Math.abs(e.deltaY) >= 100 && Number.isInteger(e.deltaY)
      if (!pinch && !notch) {
        if (zoom > 1) setPan((was) => ({ x: was.x - e.deltaX, y: was.y - e.deltaY }))
      } else if (notch) applyZoom(zoom + (e.deltaY < 0 ? 0.25 : -0.25), fromMiddle(e))
      else applyZoom(zoom * Math.exp(-e.deltaY * 0.012), fromMiddle(e))
      if (notch) return
      setPinching(true)
      window.clearTimeout(pinchEnd.current)
      pinchEnd.current = window.setTimeout(() => setPinching(false), 140)
    }
  })
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const onWheel = (e: WheelEvent) => onWheelRef.current(e)
    stage.addEventListener('wheel', onWheel, { passive: false })
    return () => { stage.removeEventListener('wheel', onWheel); window.clearTimeout(pinchEnd.current) }
  }, [])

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

  const inCompare = Boolean(compareUrl)
  const showRegionsOverlay = !inCompare && toolMode !== 'loupe' && (toolMode === 'region' || regions.length > 0)

  return (
    <div
      ref={stageRef}
      data-testid="media-stage-image"
      data-tool-mode={toolMode}
      onDoubleClick={(e) => { if (!inCompare && toolMode === 'view') applyZoom(zoom === 1 ? 2.5 : 1, fromMiddle(e)) }}
      // `--lightbox-bottom-clear` keeps the picture clear of the line of neighbours; the size container lets it cap itself to
      // the space that is left (`cqh`) instead of a guess from the window.
      className={`relative flex h-full w-full items-center justify-center overflow-hidden pb-[var(--lightbox-bottom-clear,0px)] select-none [container-type:size] ${checkered ? 'weft-checkerboard' : ''}`}
    >
      {inCompare && compareUrl ? (
        <div
          ref={compareBoxRef}
          data-testid="image-compare-slider"
          onMouseDown={(e) => {
            draggingSplitRef.current = true
            updateSplitFromClientX(e.clientX)
          }}
          className="weft-look-picture relative flex max-h-[calc(100cqh-2rem)] max-w-[calc(100cqw-9rem)] cursor-ew-resize items-center justify-center overflow-hidden"
        >
          <img src={src} onError={onSourceError} alt={alt} draggable={false} className="block max-h-[calc(100cqh-2rem)] max-w-full object-contain" />
          <div className="absolute inset-0 overflow-hidden bg-[var(--bg-canvas)]" style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}>
            <img src={compareUrl} alt={compareTitle ?? ''} draggable={false} className="block h-full w-full object-contain" />
          </div>
          <div className="pointer-events-none absolute bottom-0 top-0 w-0.5 bg-white shadow" style={{ left: `${splitPct}%` }}>
            <span className="absolute left-1/2 top-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[#141413] shadow"><MoveHorizontal size={16} /></span>
          </div>
          <span className="pointer-events-none absolute left-3 top-3 max-w-[calc(50%-18px)] truncate rounded-full bg-black/60 px-2.5 text-[12px] leading-6 font-medium text-white">
            {compareTitle}
          </span>
          <span className="pointer-events-none absolute right-3 top-3 max-w-[calc(50%-18px)] truncate rounded-full bg-black/60 px-2.5 text-[12px] leading-6 font-medium text-white">
            {alt}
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
          className={`relative inline-flex items-center justify-center transition-transform ${
            reducedMotion || panning || pinching ? 'duration-0' : 'duration-200'
          } ${toolMode === 'view' ? (panning ? 'cursor-grabbing' : zoom > 1 ? 'cursor-grab' : 'cursor-zoom-in') : ''}`}
        >
          <div className="relative inline-block leading-none">
            <img
              ref={setImgEl}
              src={src} onError={onSourceError}
              alt={alt}
              draggable={false}
              data-vector={vectorRatio ? '' : undefined}
              style={vectorRatio ? { aspectRatio: vectorRatio, width: `min(100cqw - 9rem, (100cqh - 3rem) * ${vectorRatio})` } : undefined}
              className="weft-look-picture block max-h-[calc(100cqh-2rem)] max-w-[calc(100cqw-9rem)] object-contain max-md:max-h-[calc(100cqh-1.5rem)] max-md:max-w-[calc(100cqw-1.5rem)]"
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
          onClose={() => onToolModeChange('view')}
        />
      )}

    </div>
  )
}
