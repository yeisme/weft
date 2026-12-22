import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { PEAK_BARS, deterministicPeaks, resamplePeaks } from './audioPeaks'
import { clamp01, formatClock } from './musicFormat'

export const LISTEN_NOW_POINTS = PEAK_BARS

interface ListenNowScrubberProps {
  /** Stable seed (the track id) so the decorative waveform never reshuffles between renders. */
  seed: string
  /** Backend `waveform_peaks`; resampled to exactly 48 points. */
  peaks: readonly number[]
  current: number
  duration: number
  playing: boolean
  onSeek: (seconds: number) => void
  ariaLabel: string
  className?: string
}

const SMALL_STEP_SEC = 5
const LARGE_STEP_SEC = 15

/**
 * The 48-point waveform that anchors the Listen Now hero. It is a real `role="slider"`: press or
 * drag anywhere on the rail to seek, arrow keys move ±5s (Shift ±15s), Home/End jump to the edges.
 * Bars are static (no animation), so the reduced-motion equivalent is the rendered frame itself.
 */
export function ListenNowScrubber({
  seed,
  peaks,
  current,
  duration,
  playing,
  onSeek,
  ariaLabel,
  className = '',
}: ListenNowScrubberProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)

  const bars = useMemo(
    () => resamplePeaks(peaks, LISTEN_NOW_POINTS) ?? deterministicPeaks(seed, LISTEN_NOW_POINTS),
    [peaks, seed],
  )
  const progress = duration > 0 ? clamp01(current / duration) : 0

  const seekFromClientX = (clientX: number) => {
    const rect = rootRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || duration <= 0) return
    onSeek(clamp01((clientX - rect.left) / rect.width) * duration)
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== undefined && event.button !== 0) return
    if (duration <= 0) return
    dragging.current = true
    event.currentTarget.setPointerCapture?.(event.pointerId)
    seekFromClientX(event.clientX)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return
    seekFromClientX(event.clientX)
  }

  const stopDragging = (event: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return
    dragging.current = false
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture?.(event.pointerId)
    }
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (duration <= 0) return
    const step = event.shiftKey ? LARGE_STEP_SEC : SMALL_STEP_SEC
    const next = (() => {
      switch (event.key) {
        case 'ArrowRight':
        case 'ArrowUp':
          return current + step
        case 'ArrowLeft':
        case 'ArrowDown':
          return current - step
        case 'Home':
          return 0
        case 'End':
          return duration
        default:
          return null
      }
    })()
    if (next === null) return
    event.preventDefault()
    onSeek(Math.min(duration, Math.max(0, next)))
  }

  return (
    <div
      data-testid="listen-now-scrubber"
      data-points={bars.length}
      data-playing={playing ? 'true' : 'false'}
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={Math.max(0, Math.round(duration))}
      aria-valuenow={Math.max(0, Math.round(current))}
      aria-valuetext={`${formatClock(current)} / ${formatClock(duration)}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stopDragging}
      onPointerCancel={stopDragging}
      onKeyDown={onKeyDown}
      className={`group relative flex h-12 min-w-0 flex-1 touch-none items-center justify-between gap-[2px] rounded-[var(--radius-control-sm)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${className}`}
    >
      {bars.map((level, index) => {
        const played = index / bars.length < progress
        return (
          <span
            key={index}
            aria-hidden="true"
            className={`music-wave-bar min-w-[2px] max-w-[5px] flex-1 rounded-full ${played ? 'music-wave-bar-played' : ''}`}
            style={{ height: `${Math.max(10, Math.round(level * 100))}%` }}
          />
        )
      })}
    </div>
  )
}
