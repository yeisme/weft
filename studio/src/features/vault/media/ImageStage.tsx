import { useCallback, useEffect, useRef, useState } from 'react'
import { Columns2, Minus, Plus, RotateCcw } from 'lucide-react'
import { useI18n } from '../../../i18n'
import { useGalleryT } from '../../../i18n/m18GalleryCopy'

export type LightboxBackdrop = 'ambient' | 'checker' | 'dark' | 'light'

interface ImageStageProps {
  src: string
  alt: string
  compareUrl?: string
  backdrop: LightboxBackdrop
  onChangeBackdrop: (next: LightboxBackdrop) => void
  /** Controlled zoom (the Quick Look chrome owns the pill). Unset = the stage renders its own toolbar. */
  zoom?: number
  onZoomChange?: (zoom: number) => void
  /** Bumping this resets the pan (and the zoom when uncontrolled). `⌘0` or a click on the zoom pill. */
  resetToken?: number
}

const zoomBtn =
  'flex h-6 w-6 cursor-pointer items-center justify-center rounded-[4px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'

const MIN_ZOOM = 0.25
const MAX_ZOOM = 4
const clampZoom = (value: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(value * 100) / 100))

export function ImageStage({
  src,
  alt,
  compareUrl,
  backdrop,
  onChangeBackdrop,
  zoom: controlledZoom,
  onZoomChange,
  resetToken = 0,
}: ImageStageProps) {
  const { t } = useI18n()
  const g = useGalleryT()
  const controlled = onZoomChange !== undefined

  const [internalZoom, setInternalZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [panning, setPanning] = useState(false)
  const [compareMode, setCompareMode] = useState(Boolean(compareUrl))
  const [splitPct, setSplitPct] = useState(50)
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 })
  const compareBoxRef = useRef<HTMLDivElement>(null)
  const draggingSplitRef = useRef(false)
  const zoom = controlled ? (controlledZoom ?? 1) : internalZoom

  const applyZoom = (next: number) => {
    const clamped = clampZoom(next)
    if (controlled) onZoomChange?.(clamped)
    else setInternalZoom(clamped)
    if (clamped <= 1) setPan({ x: 0, y: 0 })
  }

  const resetView = useCallback(() => {
    setPan({ x: 0, y: 0 })
    if (controlled) onZoomChange?.(1)
    else setInternalZoom(1)
  }, [controlled, onZoomChange])

  // Pan resets whenever the parent asks (zoom itself is owned by the parent when controlled).
  const [appliedResetToken, setAppliedResetToken] = useState(resetToken)
  if (appliedResetToken !== resetToken) {
    setAppliedResetToken(resetToken)
    setPan({ x: 0, y: 0 })
    if (!controlled) setInternalZoom(1)
  }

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
      if (!draggingSplitRef.current) return
      updateSplitFromClientX(e.clientX)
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

  const adjustZoom = (delta: number) => applyZoom(zoom + delta)

  return (
    <div
      data-testid="media-stage-image"
      onWheel={(e) => {
        if (compareMode && compareUrl) return
        e.preventDefault()
        adjustZoom(e.deltaY < 0 ? 0.15 : -0.15)
      }}
      className={`relative flex h-full w-full items-center justify-center overflow-hidden select-none ${backdropClass}`}
    >
      {compareMode && compareUrl ? (
        <div
          ref={compareBoxRef}
          data-testid="image-compare-slider"
          onMouseDown={(e) => {
            draggingSplitRef.current = true
            updateSplitFromClientX(e.clientX)
          }}
          className="relative flex max-h-[82vh] max-w-[90%] cursor-ew-resize items-center justify-center overflow-hidden rounded-[6px]"
        >
          <img src={src} alt={alt} draggable={false} className="block max-h-[82vh] max-w-full object-contain" />
          <div className="absolute inset-0 overflow-hidden" style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}>
            <img src={compareUrl} alt={`${alt} compare`} draggable={false} className="block h-full w-full object-contain" />
          </div>
          {/* Divider handle */}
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
        <img
          src={src}
          alt={alt}
          draggable={false}
          onMouseDown={(e) => {
            if (zoom <= 1) return
            e.preventDefault()
            dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }
            setPanning(true)
          }}
          style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          className={`max-h-[82vh] max-w-full object-contain p-6 transition-transform ${
            panning ? 'duration-0 cursor-grabbing' : zoom > 1 ? 'duration-100 cursor-grab' : 'duration-150'
          } ${controlled ? 'max-md:max-h-[62vh]' : ''}`}
        />
      )}

      {/* Stage toolbar: backdrop + compare. Standalone (uncontrolled) it also owns the zoom readout. */}
      <div
        role="group"
        aria-label={g('lightbox.backdropAria')}
        className={`weft-glass absolute z-10 flex flex-wrap items-center gap-1 rounded-[8px] p-1 text-[11px] ${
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

        {compareUrl && (
          <>
            <span className="h-3.5 w-px bg-[var(--line-strong)]" />
            <button
              type="button"
              data-testid="image-compare-toggle"
              aria-pressed={compareMode}
              onClick={() => setCompareMode((v) => !v)}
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
              <button type="button" aria-label={g('lightbox.zoomOut')} onClick={() => adjustZoom(-0.25)} className={zoomBtn}>
                <Minus className="h-3 w-3" />
              </button>
              <span data-testid="image-zoom-readout" className="w-10 text-center font-mono text-[10px] tabular-nums text-[var(--ink)]">
                {Math.round(zoom * 100)}%
              </span>
              <button type="button" aria-label={g('lightbox.zoomIn')} onClick={() => adjustZoom(0.25)} className={zoomBtn}>
                <Plus className="h-3 w-3" />
              </button>
              <button type="button" title={g('lightbox.zoomResetAria')} aria-label={g('lightbox.zoomResetAria')} onClick={resetView} className={zoomBtn}>
                <RotateCcw className="h-3 w-3" />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
