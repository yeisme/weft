import { useCallback, useEffect, useRef, useState } from 'react'
import { BookmarkPlus, Check, Copy, Search, X } from 'lucide-react'
import type { HostAdapter, ScreenFreezeResult } from '../../host'
import {
  createPixelBufferFromImage,
  samplePixelGrid,
  type OffscreenPixelBuffer,
  type SampledColor,
  type SampledPixelGrid,
} from '../vault/media/colorSpace'
import { PixelLoupeCore } from '../vault/media/PixelLoupeTool'
import { capsuleAuthHeaders } from './capsuleCaptureApi'

export interface CapsuleLoupeOverlayProps {
  frame: ScreenFreezeResult | null
  adapter: HostAdapter
  onClose: () => void
  onPicked?: (color: SampledColor, format: 'hex' | 'oklch') => void
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function CapsuleLoupeOverlay({
  frame,
  adapter,
  onClose,
  onPicked,
}: CapsuleLoupeOverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const [buffer, setBuffer] = useState<OffscreenPixelBuffer | null>(null)
  const [cursor, setCursor] = useState<{
    x: number
    y: number
    boundsW: number
    boundsH: number
    sample: SampledPixelGrid
  } | null>(null)
  const [picked, setPicked] = useState<SampledColor | null>(null)
  const [copiedValue, setCopiedValue] = useState<string | null>(null)
  const [savingSwatch, setSavingSwatch] = useState(false)
  const reducedMotion = prefersReducedMotion()

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const buildBuffer = useCallback(() => {
    const res = createPixelBufferFromImage(imgRef.current)
    setBuffer(res.buffer)
  }, [])

  useEffect(() => {
    const img = imgRef.current
    if (!frame?.dataUrl || !img) {
      setBuffer(null)
      return
    }
    if (img.complete && img.naturalWidth > 0) {
      buildBuffer()
    }
  }, [buildBuffer, frame?.dataUrl])

  const sampleAtPointer = useCallback(
    (clientX: number, clientY: number) => {
      const container = containerRef.current
      const img = imgRef.current
      if (!container || !img || !buffer) return null
      const rect = img.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return null
      const relX = (clientX - rect.left) / rect.width
      const relY = (clientY - rect.top) / rect.height
      if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return null
      const sample = samplePixelGrid(buffer, relX * buffer.width, relY * buffer.height, 11)
      if (!sample) return null
      const box = container.getBoundingClientRect()
      return {
        x: clientX - box.left,
        y: clientY - box.top,
        boundsW: box.width,
        boundsH: box.height,
        sample,
      }
    },
    [buffer],
  )

  const handleCopy = async (value: string) => {
    try {
      await adapter.copyText(value)
      setCopiedValue(value)
    } catch {
      // Ignore clipboard write failure in headless environments.
    }
  }

  const handleFindSimilar = async (hex: string) => {
    if (adapter.openMain) {
      await adapter.openMain(`/library?q=${encodeURIComponent(`color:${hex}`)}`)
    }
    onClose()
  }

  const handleSaveSwatch = async (color: SampledColor) => {
    if (savingSwatch) return
    setSavingSwatch(true)
    try {
      await fetch('/api/v1/capture/thought', {
        method: 'POST',
        credentials: 'same-origin',
        headers: capsuleAuthHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
        body: JSON.stringify({
          title: `Color Swatch ${color.hex}`,
          content: `${color.hex}\n${color.oklchCss}\n${color.rgbCss}`,
          kind: 'thought',
          source_type: 'cli',
          tags: ['color', 'swatch'],
          auto_tag: false,
        }),
      })
      onClose()
    } finally {
      setSavingSwatch(false)
    }
  }

  if (!frame?.dataUrl) {
    return (
      <div
        data-testid="capsule-loupe-waiting"
        className="fixed inset-0 flex items-center justify-center bg-black/25 text-xs text-[#fffefb]"
      >
        <div className="weft-glass-float flex items-center gap-2 rounded-[10px] border border-[var(--line-strong)] px-3 py-2 text-[var(--ink)]">
          <span>Preparing screen loupe…</span>
          <button
            type="button"
            aria-label="Cancel screen eyedropper"
            onClick={onClose}
            className="cursor-pointer rounded-[6px] p-1 text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      data-testid="capsule-loupe-overlay"
      onMouseMove={(e) => {
        const hit = sampleAtPointer(e.clientX, e.clientY)
        if (hit) setCursor(hit)
      }}
      onClick={(e) => {
        const hit = sampleAtPointer(e.clientX, e.clientY)
        if (!hit) return
        const format: 'hex' | 'oklch' = e.shiftKey ? 'oklch' : 'hex'
        const val = format === 'oklch' ? hit.sample.color.oklchCss : hit.sample.color.hex
        setPicked(hit.sample.color)
        onPicked?.(hit.sample.color, format)
        void handleCopy(val)
      }}
      className="fixed inset-0 z-50 cursor-crosshair select-none overflow-hidden bg-black"
    >
      <img
        ref={imgRef}
        src={frame.dataUrl}
        alt="Frozen screen frame for pixel eyedropper"
        onLoad={buildBuffer}
        draggable={false}
        className="h-full w-full object-fill"
      />

      {cursor && (
        <PixelLoupeCore
          x={cursor.x}
          y={cursor.y}
          boundsWidth={cursor.boundsW}
          boundsHeight={cursor.boundsH}
          sample={cursor.sample}
          hint="Click copy HEX · Shift+Click OKLCH · Esc close"
          reducedMotion={reducedMotion}
        />
      )}

      {picked && (
        <div
          data-testid="capsule-loupe-picked-bar"
          onClick={(e) => e.stopPropagation()}
          className="weft-glass-float fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-[14px] border border-[var(--line-strong)] px-3 py-2 text-[11px] text-[var(--ink)] shadow-[var(--shadow-float)]"
        >
          <span
            className="h-6 w-6 shrink-0 rounded-[6px] ring-1 ring-[var(--line-strong)]"
            style={{ backgroundColor: picked.hex }}
          />
          <div className="flex items-center gap-1 font-mono text-[10px] tabular-nums">
            {(
              [
                ['hex', picked.hex, 'Copy HEX'],
                ['oklch', picked.oklchCss, 'Copy OKLCH'],
                ['rgb', picked.rgbCss, 'Copy RGB'],
              ] as const
            ).map(([k, val, aria]) => (
              <button
                key={k}
                type="button"
                data-testid={`capsule-loupe-copy-${k}`}
                aria-label={aria}
                onClick={() => void handleCopy(val)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--bg-well)] px-2 py-1 text-[var(--ink)] hover:bg-[var(--bg-hover)]"
              >
                {copiedValue === val ? (
                  <Check className="h-3 w-3 text-[var(--ok)]" />
                ) : (
                  <Copy className="h-2.5 w-2.5 text-[var(--ink-3)]" />
                )}
                <span>{val}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            data-testid="capsule-loupe-find-similar"
            onClick={() => void handleFindSimilar(picked.hex)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--accent)] px-2.5 py-1 font-medium text-[var(--accent-fg)] hover:opacity-90"
          >
            <Search className="h-3 w-3" />
            <span>Find Similar</span>
          </button>
          <button
            type="button"
            data-testid="capsule-loupe-save-swatch"
            disabled={savingSwatch}
            onClick={() => void handleSaveSwatch(picked)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--bg-surface)] px-2.5 py-1 font-medium text-[var(--ink)] ring-1 ring-[var(--line)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
          >
            <BookmarkPlus className="h-3 w-3" />
            <span>Save Swatch</span>
          </button>
          <button
            type="button"
            aria-label="Close screen eyedropper"
            onClick={onClose}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[6px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}
