import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, BookmarkPlus, Check, Search, X } from 'lucide-react'
import { Tooltip } from '../../../components/ui/Tooltip'
import { host } from '../../../host'
import { useRegionCompanionT } from '../../../i18n/regionCompanionCopy'
import { useUIStore } from '../../../state/ui'
import {
  createPixelBufferFromImage,
  renderLoupeCanvas,
  samplePixelGrid,
  type OffscreenPixelBuffer,
  type SampledColor,
  type SampledPixelGrid,
} from './colorSpace'
import '../look/marks.css'

export { createPixelBufferFromImage, renderLoupeCanvas, samplePixelGrid }
export type { OffscreenPixelBuffer, SampledColor, SampledPixelGrid }

export interface PixelLoupeCoreProps {
  x: number
  y: number
  boundsWidth?: number
  boundsHeight?: number
  sample: SampledPixelGrid | null
  gridSize?: number
  cellSize?: number
  hint?: string
  reducedMotion?: boolean
  className?: string
}

/** The lens: the pixels around the pointer, enlarged, and the colour in the middle of them. */
export function PixelLoupeCore({
  x,
  y,
  boundsWidth = 0,
  boundsHeight = 0,
  sample,
  gridSize = 11,
  cellSize = 12,
  hint,
  reducedMotion = false,
  className = '',
}: PixelLoupeCoreProps) {
  const rc = useRegionCompanionT()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const diameter = gridSize * cellSize

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !sample) return
    renderLoupeCanvas(canvas, sample, cellSize)
  }, [cellSize, sample])

  if (!sample) return null

  const cardWidth = 196
  const cardHeight = diameter + 88
  const offset = 20
  const flipX = boundsWidth > 0 && x + offset + cardWidth > boundsWidth - 12
  const flipY = boundsHeight > 0 && y + offset + cardHeight > boundsHeight - 12
  const dx = Math.max(8, flipX ? x - cardWidth - offset : x + offset)
  const dy = Math.max(8, flipY ? y - cardHeight - offset : y + offset)

  return (
    <div
      data-testid="pixel-loupe-lens"
      role="status"
      aria-label={rc('loupe.aria')}
      style={{ transform: `translate3d(${Math.round(dx)}px, ${Math.round(dy)}px, 0)` }}
      className={`weft-lens ${reducedMotion ? '' : 'will-change-transform'} ${className}`}
    >
      <div style={{ width: diameter, height: diameter }}><canvas ref={canvasRef} data-testid="pixel-loupe-canvas" width={diameter} height={diameter} /></div>
      <p>
        <b><i style={{ backgroundColor: sample.color.hex }} /><span data-testid="pixel-loupe-hex">{sample.color.hex}</span></b>
        <span data-testid="pixel-loupe-oklch">{sample.color.oklchCss}</span>
        <span data-testid="pixel-loupe-rgb">{sample.color.rgbCss}</span>
        {hint && <span>{hint}</span>}
      </p>
    </div>
  )
}

async function copyColorValue(value: string): Promise<void> {
  try {
    await host.copyText(value)
  } catch {
    await navigator.clipboard?.writeText?.(value)
  }
}

export interface PixelLoupeToolProps {
  active: boolean
  imageEl: HTMLImageElement | null
  imageSrc: string
  readOnly?: boolean
  onPickColor?: (color: SampledColor, format: 'hex' | 'oklch') => void
  onFindSimilarColor?: (hex: string) => void
  onSaveSwatch?: (color: SampledColor, normalizedPos: { x: number; y: number }) => Promise<void> | void
  onClose?: () => void
}

/** Picks a colour out of a picture: a lens under the pointer, a press copies the value, and the picked one stays at the foot. */
export function PixelLoupeTool({
  active,
  imageEl,
  imageSrc,
  readOnly = false,
  onPickColor,
  onFindSimilarColor,
  onSaveSwatch,
  onClose,
}: PixelLoupeToolProps) {
  const rc = useRegionCompanionT()
  const reducedMotion = useUIStore((s) => s.reducedMotion)
  const overlayRef = useRef<HTMLDivElement>(null)

  const [bufferState, setBufferState] = useState<{ buffer: OffscreenPixelBuffer | null; tainted: boolean }>({
    buffer: null,
    tainted: false,
  })
  const [cursor, setCursor] = useState<{ x: number; y: number; boundsW: number; boundsH: number; sample: SampledPixelGrid | null } | null>(null)
  const [picked, setPicked] = useState<{ color: SampledColor; normalized: { x: number; y: number } } | null>(null)
  const [copiedValue, setCopiedValue] = useState<string | null>(null)
  const [savingSwatch, setSavingSwatch] = useState(false)

  useEffect(() => {
    if (!active || !imageEl) return
    const build = () => setBufferState(createPixelBufferFromImage(imageEl))
    if (imageEl.complete && imageEl.naturalWidth > 0) {
      build()
      return
    }
    imageEl.addEventListener('load', build)
    return () => imageEl.removeEventListener('load', build)
  }, [active, imageEl, imageSrc])

  const sampleAtPointer = useCallback(
    (clientX: number, clientY: number) => {
      const overlay = overlayRef.current
      const buffer = bufferState.buffer
      if (!overlay || !imageEl || !buffer) return null
      const imgRect = imageEl.getBoundingClientRect()
      if (imgRect.width <= 0 || imgRect.height <= 0) return null
      const relX = (clientX - imgRect.left) / imgRect.width
      const relY = (clientY - imgRect.top) / imgRect.height
      if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return null
      const sample = samplePixelGrid(buffer, relX * buffer.width, relY * buffer.height, 11)
      if (!sample) return null
      const box = overlay.getBoundingClientRect()
      return {
        x: clientX - box.left,
        y: clientY - box.top,
        boundsW: box.width,
        boundsH: box.height,
        normalized: { x: Math.max(0, Math.min(1, relX)), y: Math.max(0, Math.min(1, relY)) },
        sample,
      }
    },
    [bufferState.buffer, imageEl],
  )

  const handleCopy = async (value: string) => {
    await copyColorValue(value)
    setCopiedValue(value)
    window.setTimeout(() => setCopiedValue((prev) => (prev === value ? null : prev)), 1400)
  }

  if (!active) return null

  return (
    <div
      ref={overlayRef}
      data-testid="pixel-loupe-overlay"
      onMouseMove={(e) => {
        if (bufferState.tainted) return
        const hit = sampleAtPointer(e.clientX, e.clientY)
        setCursor(hit ? { x: hit.x, y: hit.y, boundsW: hit.boundsW, boundsH: hit.boundsH, sample: hit.sample } : null)
      }}
      onMouseLeave={() => setCursor(null)}
      onClick={(e) => {
        if (bufferState.tainted) return
        const hit = sampleAtPointer(e.clientX, e.clientY)
        if (!hit) return
        e.stopPropagation()
        const format = e.shiftKey ? 'oklch' : 'hex'
        const value = format === 'oklch' ? hit.sample.color.oklchCss : hit.sample.color.hex
        setPicked({ color: hit.sample.color, normalized: hit.normalized })
        onPickColor?.(hit.sample.color, format)
        void handleCopy(value)
      }}
      className="absolute inset-0 z-20 cursor-crosshair"
    >
      {bufferState.tainted && (
        <div
          data-testid="pixel-loupe-tainted"
          role="alert"
          onClick={(e) => e.stopPropagation()}
          className="absolute left-1/2 top-3 z-30 flex w-[380px] max-w-[calc(100%-24px)] -translate-x-1/2 items-start gap-2.5 rounded-[14px] bg-[var(--bg-elevated)] py-3 pl-4 pr-2 text-[13px] leading-5 text-[var(--ink)] shadow-[0_0_0_1px_var(--line),var(--shadow-float)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger)]" />
          <div className="min-w-0 flex-1">
            <div className="font-medium">{rc('loupe.taintedTitle')}</div>
            <p className="text-[var(--ink-2)]">{rc('loupe.taintedBody')}</p>
          </div>
          {onClose && (
            <Tooltip label={rc('loupe.close')}>
              <button type="button" aria-label={rc('loupe.close')} onClick={onClose}
                className="weft-icon-btn" data-size="sm">
                <X size={14} />
              </button>
            </Tooltip>
          )}
        </div>
      )}

      {!bufferState.tainted && cursor?.sample && (
        <PixelLoupeCore
          x={cursor.x}
          y={cursor.y}
          boundsWidth={cursor.boundsW}
          boundsHeight={cursor.boundsH}
          sample={cursor.sample}
          reducedMotion={reducedMotion}
        />
      )}

      {picked && (
        <div
          data-testid="pixel-loupe-picked-card"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className="weft-picked"
        >
          <i style={{ backgroundColor: picked.color.hex }} />
          {([['hex', picked.color.hex, rc('loupe.copyHex')], ['oklch', picked.color.oklchCss, rc('loupe.copyOklch')], ['rgb', picked.color.rgbCss, rc('loupe.copyRgb')]] as const).map(([key, value, label]) => (
            <Tooltip key={key} label={label}>
              <button type="button" className="weft-tool" data-testid={`loupe-copy-${key}`} aria-label={label} onClick={() => void handleCopy(value)}>{copiedValue === value && <Check size={14} strokeWidth={2} />}<span>{value}</span></button>
            </Tooltip>
          ))}
          <hr />
          {onFindSimilarColor && <button type="button" className="weft-tool" data-testid="loupe-find-similar-btn" onClick={() => onFindSimilarColor(picked.color.hex)}><Search size={14} strokeWidth={1.9} /><span>{rc('loupe.findSimilar')}</span></button>}
          {onSaveSwatch && !readOnly && (
            <button type="button" className="weft-tool" data-testid="loupe-save-swatch-btn" disabled={savingSwatch}
              onClick={async () => {
                setSavingSwatch(true)
                try {
                  await onSaveSwatch(picked.color, picked.normalized)
                } finally {
                  setSavingSwatch(false)
                }
              }}><BookmarkPlus size={14} strokeWidth={1.8} /><span>{rc('loupe.saveSwatch')}</span></button>
          )}
          <button type="button" className="weft-icon-btn" aria-label={rc('loupe.close')} onClick={() => setPicked(null)}><X size={15} /></button>
        </div>
      )}
    </div>
  )
}
