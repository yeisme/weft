import { useMemo, type ReactNode } from 'react'
import { deterministicPeaks, resamplePeaks } from './audioPeaks'
import { tonalStyle } from './musicTint'

export type MusicCoverSize = 'xs' | 'sm' | 'md' | 'lg' | 'hero'

interface MusicCoverArtProps {
  coverUrl?: string
  accentColor?: string | null
  seed: string
  peaks?: readonly number[]
  size?: MusicCoverSize
  playing?: boolean
  loading?: 'lazy' | 'eager'
  /** Set true when the parent already owns `.music-cover` + `tonalStyle`. */
  bare?: boolean
  className?: string
  children?: ReactNode
}

const BAR_COUNT: Record<MusicCoverSize, number> = {
  xs: 7,
  sm: 11,
  md: 16,
  lg: 20,
  hero: 24,
}

/**
 * Editorial tonal cover surface: renders the track/album bitmap when present, or a crafted
 * concentric-ring + deterministic sonic waveform SVG signature on a clamped `--music-accent` wash.
 */
export function MusicCoverArt({
  coverUrl,
  accentColor,
  seed,
  peaks = [],
  size = 'md',
  playing = false,
  loading = 'lazy',
  bare = false,
  className = '',
  children,
}: MusicCoverArtProps) {
  const count = BAR_COUNT[size]
  const bars = useMemo(
    () => resamplePeaks(peaks, count) ?? deterministicPeaks(seed || 'weft-audio', count),
    [count, peaks, seed],
  )
  const compact = size === 'xs' || size === 'sm'

  const surface = coverUrl ? (
    <img src={coverUrl} alt="" loading={loading} className="h-full w-full object-cover" />
  ) : (
    <span
      aria-hidden="true"
      className="relative flex h-full w-full items-center justify-center overflow-hidden"
    >
      <span
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(circle at 26% 22%, rgb(255 255 255 / 0.24), transparent 60%), linear-gradient(155deg, rgb(255 255 255 / 0.08) 0%, rgb(0 0 0 / 0.22) 100%)',
        }}
      />
      <svg
        viewBox="0 0 120 120"
        className={`relative h-full w-full text-white/90 ${playing ? 'motion-safe:scale-[1.03] transition-transform duration-500' : ''}`}
        fill="none"
      >
        <circle cx="60" cy="60" r="46" stroke="currentColor" strokeOpacity="0.16" strokeWidth="1" />
        {!compact && (
          <circle
            cx="60"
            cy="60"
            r="35"
            stroke="currentColor"
            strokeOpacity="0.22"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        )}
        <circle cx="60" cy="60" r="23" stroke="currentColor" strokeOpacity="0.28" strokeWidth="1.1" />
        <g>
          {bars.map((level, idx) => {
            const span = compact ? 52 : 66
            const startX = (120 - span) / 2
            const step = span / bars.length
            const barWidth = Math.max(2, step * 0.56)
            const barHeight = Math.max(compact ? 10 : 8, Math.round(level * (compact ? 46 : 52)))
            const x = startX + idx * step + (step - barWidth) / 2
            const y = 60 - barHeight / 2
            return (
              <rect
                key={idx}
                x={x}
                y={y}
                width={barWidth}
                height={barHeight}
                rx={barWidth / 2}
                fill="currentColor"
                fillOpacity={idx % 2 === 0 ? 0.92 : 0.72}
              />
            )
          })}
        </g>
      </svg>
    </span>
  )

  if (bare) {
    return (
      <span
        data-testid="music-cover-art"
        data-variant={coverUrl ? 'image' : 'tonal'}
        className={`relative block h-full w-full overflow-hidden ${className}`}
      >
        {surface}
        {children}
      </span>
    )
  }

  return (
    <span
      data-testid="music-cover-art"
      data-variant={coverUrl ? 'image' : 'tonal'}
      style={tonalStyle(accentColor)}
      className={`music-cover relative overflow-hidden ${className}`}
    >
      {surface}
      {children}
    </span>
  )
}
