import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, BookmarkPlus, Check, Copy, Pipette, Search, X } from 'lucide-react'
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

/**
 * Reusable 11x11 magnified circular pixel loupe with center crosshair and HEX/OKLCH/RGB readout.
 * Designed for direct reuse by Desktop Capsule frozen-frame screen eyedropper in Wave 2.
 */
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
      className={`pointer-events-none absolute left-0 top-0 z-30 flex w-[196px] flex-col items-center gap-2 ${
        reducedMotion ? '' : 'will-change-transform'
      } ${className}`}
    >
      <div
        style={{ width: diameter, height: diameter }}
        className="relative overflow-hidden rounded-full border-2 border-[var(--bg-elevated)] bg-[var(--bg-surface)] shadow-[var(--shadow-float)] ring-1 ring-[var(--line-strong)]"
      >
        <canvas
          ref={canvasRef}
          data-testid="pixel-loupe-canvas"
          width={diameter}
          height={diameter}
          className="block h-full w-full"
        />
      </div>
      <div className="weft-glass-float w-full rounded-[var(--radius-card,14px)] border border-[var(--line-strong)] px-2.5 py-2 text-[11px] text-[var(--ink)] shadow-[var(--shadow-popover)]">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-mono text-xs font-semibold tabular-nums">
            <span
              className="h-3.5 w-3.5 shrink-0 rounded-full ring-1 ring-[var(--line-strong)]"
              style={{ backgroundColor: sample.color.hex }}
            />
            <span data-testid="pixel-loupe-hex">{sample.color.hex}</span>
          </span>
          <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
            {sample.centerX}, {sample.centerY}
          </span>
        </div>
        <div data-testid="pixel-loupe-oklch" className="mt-1 truncate font-mono text-[10px] tabular-nums text-[var(--ink-2)]">
          {sample.color.oklchCss}
        </div>
        <div data-testid="pixel-loupe-rgb" className="truncate font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
          {sample.color.rgbCss}
        </div>
        {hint && <div className="mt-1 border-t border-[var(--line)] pt-1 text-[10px] text-[var(--ink-3)]">{hint}</div>}
      </div>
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

/**
 * Lightbox-integrated Pixel Loupe eyedropper overlay.
 * Samples same-origin pixels via offscreen Canvas2D, copies HEX/OKLCH/RGB,
 * and offers Find Similar Color or Save Swatch actions.
 */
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
  const pushToast = useUIStore((s) => s.pushToast)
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
    pushToast({ tone: 'success', title: rc('loupe.copied', { value }) })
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
          className="weft-glass-float absolute left-1/2 top-16 z-30 flex max-w-sm -translate-x-1/2 items-start gap-2.5 rounded-[var(--radius-card,14px)] border border-[var(--danger-border)] px-3.5 py-3 text-xs text-[var(--ink)] shadow-[var(--shadow-popover)]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger)]" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold">{rc('loupe.taintedTitle')}</div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-2)]">{rc('loupe.taintedBody')}</p>
          </div>
          {onClose && (
            <Tooltip label={rc('loupe.close')}>
              <button type="button" aria-label={rc('loupe.close')} onClick={onClose}
                className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]">
                <X className="h-3.5 w-3.5" />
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
          hint={rc('loupe.hint')}
          reducedMotion={reducedMotion}
        />
      )}

      {picked && (
        <div
          data-testid="pixel-loupe-picked-card"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          className="weft-glass-float absolute bottom-[132px] left-1/2 z-30 flex max-w-[92%] -translate-x-1/2 flex-wrap items-center gap-2 rounded-[var(--radius-card,14px)] border border-[var(--line-strong)] px-3 py-2 text-[11px] text-[var(--ink)] shadow-[var(--shadow-popover)]"
        >
          <span className="h-6 w-6 shrink-0 rounded-[6px] ring-1 ring-[var(--line-strong)]" style={{ backgroundColor: picked.color.hex }} />
          <div className="flex flex-wrap items-center gap-1 font-mono text-[10px] tabular-nums">
            {(
              [
                ['hex', picked.color.hex, rc('loupe.copyHex')],
                ['oklch', picked.color.oklchCss, rc('loupe.copyOklch')],
                ['rgb', picked.color.rgbCss, rc('loupe.copyRgb')],
              ] as const
            ).map(([key, value, label]) => (
              <Tooltip key={key} label={label}>
                <button
                  type="button"
                  data-testid={`loupe-copy-${key}`}
                  aria-label={label}
                  onClick={() => void handleCopy(value)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--bg-well)] px-2 py-1 text-[var(--ink)] hover:bg-[var(--bg-hover)]"
                >
                  {copiedValue === value ? <Check className="h-3 w-3 text-[var(--ok)]" /> : <Copy className="h-2.5 w-2.5 text-[var(--ink-3)]" />}
                  <span>{value}</span>
                </button>
              </Tooltip>
            ))}
          </div>
          <span aria-hidden="true" className="h-4 w-px bg-[var(--line)]" />
          {onFindSimilarColor && (
            <button
              type="button"
              data-testid="loupe-find-similar-btn"
              onClick={() => onFindSimilarColor(picked.color.hex)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--accent)] px-2.5 py-1 font-medium text-[var(--accent-fg)] hover:opacity-90"
            >
              <Search className="h-3 w-3" />
              <span>{rc('loupe.findSimilar')}</span>
            </button>
          )}
          {onSaveSwatch && !readOnly && (
            <button
              type="button"
              data-testid="loupe-save-swatch-btn"
              disabled={savingSwatch}
              onClick={async () => {
                setSavingSwatch(true)
                try {
                  await onSaveSwatch(picked.color, picked.normalized)
                } finally {
                  setSavingSwatch(false)
                }
              }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--bg-surface)] px-2.5 py-1 font-medium text-[var(--ink)] ring-1 ring-[var(--line)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              <BookmarkPlus className="h-3 w-3" />
              <span>{rc('loupe.saveSwatch')}</span>
            </button>
          )}
          <Tooltip label={rc('loupe.close')}>
            <button
              type="button"
              aria-label={rc('loupe.close')}
              onClick={() => setPicked(null)}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
            >
              <Pipette className="h-3 w-3" />
            </button>
          </Tooltip>
        </div>
      )}
    </div>
  )
}
