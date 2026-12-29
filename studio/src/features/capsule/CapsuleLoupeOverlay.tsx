import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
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
import { useCapsuleWords } from './capsuleWords'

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
  const words = useCapsuleWords()
  const containerRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const [buffer, setBuffer] = useState<OffscreenPixelBuffer | null>(null)
  const [cursor, setCursor] = useState<{
    x: number
    y: number
    boundsW: number
    boundsH: number
    sample: SampledPixelGrid
    frame: string
  } | null>(null)
  // The window of the eyedropper is only hidden between two uses: what was taken belongs to its own picture.
  const [taken, setTaken] = useState<{ frame: string; color: SampledColor; saveFailed: boolean } | null>(null)
  const picked = taken && taken.frame === frame?.dataUrl ? taken.color : null
  const saveFailed = Boolean(picked && taken?.saveFailed)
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
      return true
    } catch {
      // Nothing is said: the mark of a copy does not appear.
      return false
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
    setTaken((was) => was && { ...was, saveFailed: false })
    try {
      const res = await fetch('/api/v1/capture/thought', {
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
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      onClose()
    } catch {
      // The color stays on the bar, to be kept again.
      setTaken((was) => was && { ...was, saveFailed: true })
    } finally {
      setSavingSwatch(false)
    }
  }

  if (!frame?.dataUrl) {
    return (
      <div data-testid="capsule-loupe-waiting" className="weft-capsule-waiting">
        <div className="weft-capsule-picked" data-still="">
          <span>{words.gettingScreen}</span>
          <button type="button" className="weft-icon-btn" data-size="sm" aria-label={words.stopPicking} title={words.stopPicking} onClick={onClose}>
            <X size={14} />
          </button>
        </div>
      </div>
    )
  }

  const shot = frame.dataUrl

  return (
    <div
      ref={containerRef}
      data-testid="capsule-loupe-overlay"
      onMouseMove={(e) => {
        const hit = sampleAtPointer(e.clientX, e.clientY)
        if (hit) setCursor({ ...hit, frame: shot })
      }}
      onClick={(e) => {
        const hit = sampleAtPointer(e.clientX, e.clientY)
        if (!hit) return
        const format: 'hex' | 'oklch' = e.shiftKey ? 'oklch' : 'hex'
        const val = format === 'oklch' ? hit.sample.color.oklchCss : hit.sample.color.hex
        setTaken({ frame: shot, color: hit.sample.color, saveFailed: false })
        void handleCopy(val).then((copied) => {
          if (copied) onPicked?.(hit.sample.color, format)
        })
      }}
      className="fixed inset-0 z-50 cursor-crosshair select-none overflow-hidden bg-black"
    >
      <img
        ref={imgRef}
        src={shot}
        alt={words.frozenScreen}
        onLoad={buildBuffer}
        draggable={false}
        className="h-full w-full object-fill"
      />

      {cursor?.frame === shot && (
        <PixelLoupeCore
          x={cursor.x}
          y={cursor.y}
          boundsWidth={cursor.boundsW}
          boundsHeight={cursor.boundsH}
          sample={cursor.sample}
          hint={words.lensHint}
          className="weft-capsule-lens"
          reducedMotion={reducedMotion}
        />
      )}

      {picked && (
        <div
          data-testid="capsule-loupe-picked-bar"
          role="group"
          aria-label={words.pickedColor}
          onClick={(e) => e.stopPropagation()}
          className="weft-capsule-picked"
        >
          <i className="weft-capsule-swatch" data-big="" style={{ backgroundColor: picked.hex }} />
          {(
            [
              ['hex', picked.hex, 'HEX'],
              ['oklch', picked.oklchCss, 'OKLCH'],
              ['rgb', picked.rgbCss, 'RGB'],
            ] as const
          ).map(([k, val, notation]) => (
            <button
              key={k}
              type="button"
              data-testid={`capsule-loupe-copy-${k}`}
              aria-label={words.copyAs(notation)}
              title={words.copyAs(notation)}
              onClick={() => void handleCopy(val)}
              className="weft-capsule-value"
            >
              {val}
              {copiedValue === val && <Check size={13} aria-hidden />}
            </button>
          ))}
          <button type="button" data-testid="capsule-loupe-find-similar" className="weft-capsule-say" onClick={() => void handleFindSimilar(picked.hex)}>
            {words.similar}
          </button>
          <button type="button" data-testid="capsule-loupe-save-swatch" className="weft-capsule-say" disabled={savingSwatch} onClick={() => void handleSaveSwatch(picked)}>
            {words.keep}
          </button>
          <button type="button" className="weft-icon-btn" data-size="sm" aria-label={words.close} title={words.close} onClick={onClose}>
            <X size={14} />
          </button>
          {saveFailed && <p role="status">{words.keepFailed}</p>}
        </div>
      )}
    </div>
  )
}
