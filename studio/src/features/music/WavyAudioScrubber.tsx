import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { clamp01, formatClock } from './musicFormat'

export interface ScrubberLoop {
  a: number
  b: number
}

interface WavyAudioScrubberProps {
  current: number
  duration: number
  /** The wave only moves while audio is playing; paused it relaxes into a calm line. */
  playing?: boolean
  /** Optional A-B loop band, in seconds. */
  loop?: ScrubberLoop | null
  onSeek: (seconds: number) => void
  ariaLabel?: string
  className?: string
}

const HEIGHT = 32
const MID = HEIGHT / 2
const WAVELENGTH = 22
const STEP = 2
const FALLBACK_WIDTH = 320
const SMALL_STEP_SEC = 5
const LARGE_STEP_SEC = 15

/**
 * One continuous sine path from `-WAVELENGTH` to `width + WAVELENGTH`. Phase is anchored at x = 0,
 * so translating the path by exactly one wavelength loops seamlessly (see `.music-wave-drift`).
 */
export function buildWavePath(width: number, amplitude: number): string {
  const end = Math.max(width, 0) + WAVELENGTH
  let d = ''
  for (let x = -WAVELENGTH; x <= end + STEP; x += STEP) {
    const y = MID + amplitude * Math.sin((x / WAVELENGTH) * Math.PI * 2)
    d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(2)}`
  }
  return d
}

function useElementWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(fallback)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry?.contentRect.width ?? 0)
      if (next > 0) setWidth(next)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

/**
 * Material-Expressive style scrubber: a squiggly sine for what has played, a crisp thin rail for
 * what remains, and a vertical pill thumb. Mouse, touch and pen all go through pointer events.
 */
export function WavyAudioScrubber({
  current,
  duration,
  playing = false,
  loop = null,
  onSeek,
  ariaLabel = 'Seek',
  className = '',
}: WavyAudioScrubberProps) {
  const { ref, width } = useElementWidth(FALLBACK_WIDTH)
  const [dragging, setDragging] = useState(false)
  const progress = duration > 0 ? clamp01(current / duration) : 0
  const wavy = useMemo(() => buildWavePath(width, 4), [width])
  const flat = useMemo(() => buildWavePath(width, 0.6), [width])

  const seekFromClientX = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || duration <= 0) return
    onSeek(clamp01((clientX - rect.left) / rect.width) * duration)
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setDragging(true)
    seekFromClientX(event.clientX)
  }

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setDragging(false)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? LARGE_STEP_SEC : SMALL_STEP_SEC
    let target: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') target = current + step
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') target = current - step
    else if (event.key === 'Home') target = 0
    else if (event.key === 'End') target = duration
    if (target === null) return
    event.preventDefault()
    onSeek(Math.min(Math.max(target, 0), Math.max(duration, 0)))
  }

  const loopStyle =
    loop && duration > 0
      ? {
          left: `${clamp01(loop.a / duration) * 100}%`,
          width: `${Math.max(0, clamp01(loop.b / duration) - clamp01(loop.a / duration)) * 100}%`,
        }
      : null

  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(Math.min(current, duration || current))}
      aria-valuetext={`${formatClock(current)} / ${formatClock(duration)}`}
      data-testid="wavy-scrubber"
      data-dragging={dragging ? 'true' : 'false'}
      onPointerDown={onPointerDown}
      onPointerMove={(event) => {
        if (dragging) seekFromClientX(event.clientX)
      }}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
      className={`relative h-8 w-full cursor-pointer touch-none select-none rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${className}`}
    >
      {/* Remaining rail: crisp and thin so the wavy part reads as "done". */}
      <div className="music-deboss-track absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-[var(--line-strong)]" />

      {loopStyle && (
        <div
          data-testid="scrubber-loop-band"
          style={loopStyle}
          className="absolute inset-y-1 rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)]"
        />
      )}

      {/* Played portion: the SVG is full width and revealed by the clipping wrapper. */}
      <div
        className="absolute inset-y-0 left-0 overflow-hidden"
        style={{ width: `${progress * 100}%` }}
      >
        <svg
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          aria-hidden="true"
          className="block max-w-none"
        >
          <path
            d={flat}
            fill="none"
            stroke="var(--ink)"
            strokeWidth="3"
            strokeLinecap="round"
            className={`transition-opacity duration-[var(--dur-drawer)] ease-[var(--ease-spring)] ${playing ? 'opacity-0' : 'opacity-100'}`}
          />
          <path
            d={wavy}
            data-testid="scrubber-wave"
            fill="none"
            stroke="var(--ink)"
            strokeWidth="3"
            strokeLinecap="round"
            className={`transition-opacity duration-[var(--dur-drawer)] ease-[var(--ease-spring)] ${
              playing ? 'music-wave-drift opacity-100' : 'opacity-0'
            }`}
          />
        </svg>
      </div>

      {/* Vertical pill thumb. */}
      <div
        data-testid="scrubber-thumb"
        style={{ left: `${progress * 100}%`, transform: dragging ? 'scaleY(1.1667)' : undefined }}
        className="absolute top-1/2 h-6 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--ink)] shadow-[var(--shadow-card)] transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)]"
      />
    </div>
  )
}
