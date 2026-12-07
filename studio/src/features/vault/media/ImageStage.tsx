import { useCallback, useEffect, useRef, useState } from 'react'
import { Columns2, Minus, Plus, RotateCcw } from 'lucide-react'
import { useI18n } from '../../../i18n'

export type LightboxBackdrop = 'checker' | 'dark' | 'light'

interface ImageStageProps {
  src: string
  alt: string
  compareUrl?: string
  backdrop: LightboxBackdrop
  onChangeBackdrop: (next: LightboxBackdrop) => void
}

export function ImageStage({
  src,
  alt,
  compareUrl,
  backdrop,
  onChangeBackdrop,
}: ImageStageProps) {
  const { locale, t } = useI18n()
  const isZh = locale === 'zh-CN'

  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [panning, setPanning] = useState(false)
  const [compareMode, setCompareMode] = useState(Boolean(compareUrl))
  const [splitPct, setSplitPct] = useState(50)
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 })
  const compareBoxRef = useRef<HTMLDivElement>(null)
  const draggingSplitRef = useRef(false)

  const resetView = useCallback(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return
      }
      if (e.key === '0') {
        e.preventDefault()
        resetView()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [resetView])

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
        ? 'bg-[#f4f2ed]'
        : 'bg-[#090a0c]'

  const adjustZoom = (delta: number) => {
    setZoom((prev) => {
      const next = Math.max(0.25, Math.min(4, Math.round((prev + delta) * 100) / 100))
      if (next <= 1) setPan({ x: 0, y: 0 })
      return next
    })
  }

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
          className="relative flex max-h-[82vh] max-w-[90%] cursor-ew-resize items-center justify-center overflow-hidden rounded-2xl"
        >
          <img
            src={src}
            alt={alt}
            draggable={false}
            className="block max-h-[82vh] max-w-full object-contain"
          />
          <div
            className="absolute inset-0 overflow-hidden"
            style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
          >
            <img
              src={compareUrl}
              alt={`${alt} compare`}
              draggable={false}
              className="block h-full w-full object-contain"
            />
          </div>
          <div
            className="pointer-events-none absolute bottom-0 top-0 w-0.5 bg-white shadow-[0_0_12px_rgba(0,0,0,0.8)]"
            style={{ left: `${splitPct}%` }}
          >
            <span className="absolute left-1/2 top-1/2 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-[10px] font-bold text-[#090a0c] shadow-lg">
              ⇄
            </span>
          </div>
          <span className="weft-glass pointer-events-none absolute left-3 top-3 rounded-full px-2.5 py-0.5 text-[10px] font-medium text-[#f2efe9]">
            {isZh ? '对比图' : 'Before'}
          </span>
          <span className="weft-glass pointer-events-none absolute right-3 top-3 rounded-full px-2.5 py-0.5 text-[10px] font-medium text-[#f2efe9]">
            {isZh ? '成品图' : 'After'}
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
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
          className={`max-h-[82vh] max-w-full object-contain p-6 transition-transform ${
            panning ? 'duration-0 cursor-grabbing' : zoom > 1 ? 'duration-100 cursor-grab' : 'duration-150'
          }`}
        />
      )}

      {/* Top-right backdrop & zoom toolbar */}
      <div className="weft-glass absolute right-14 top-4 flex flex-wrap items-center gap-1.5 rounded-full p-1 text-[11px]">
        <div className="flex items-center gap-0.5">
          {(
            [
              ['checker', t('lightbox.backdropChecker')],
              ['dark', t('lightbox.backdropDark')],
              ['light', t('lightbox.backdropLight')],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChangeBackdrop(mode)}
              className={`rounded-full px-2.5 py-1 transition-colors cursor-pointer ${
                backdrop === mode
                  ? 'bg-[var(--accent)] font-medium text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <span className="h-3.5 w-px bg-[var(--border-strong)]" />

        <div className="flex items-center gap-0.5 px-1">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => adjustZoom(-0.25)}
            className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Minus className="h-3 w-3" />
          </button>
          <span
            data-testid="image-zoom-readout"
            className="w-10 text-center font-mono text-[10px] tabular-nums text-[var(--text-primary)]"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => adjustZoom(0.25)}
            className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Plus className="h-3 w-3" />
          </button>
          <button
            type="button"
            title={t('lightbox.zoomReset')}
            aria-label={t('lightbox.zoomReset')}
            onClick={resetView}
            className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </div>

        {compareUrl && (
          <>
            <span className="h-3.5 w-px bg-[var(--border-strong)]" />
            <button
              type="button"
              data-testid="image-compare-toggle"
              aria-pressed={compareMode}
              onClick={() => setCompareMode((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 transition-colors cursor-pointer ${
                compareMode
                  ? 'bg-[var(--accent)] font-medium text-[var(--accent-fg)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Columns2 className="h-3 w-3" />
              <span>{t('lightbox.compareSlider')}</span>
            </button>
          </>
        )}
      </div>
    </div>
  )
}
