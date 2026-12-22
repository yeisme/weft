import { useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Maximize2, Pause, Play, Star } from 'lucide-react'
import { audioLibraryQuery } from '../../api/endpoints/audio'
import type { AssetDTO } from '../../api/types.gen'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { localizeMediaBadge, useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useRegionCompanionT } from '../../i18n/regionCompanionCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import type { CardScale } from '../../state/ui'
import { clampAccent, tonalStyle } from '../music/musicTint'
import {
  COMPACT_PEAK_BARS,
  PEAK_BARS,
  deterministicPeaks,
  resamplePeaks,
  trackFromAsset,
} from '../music/audioPeaks'
import { CardTags } from './AssetCardDocPreviews'
import { AUDIO_TINT_BG } from './cardTokens'
import { formatDurationMs, formatTimeSeconds } from './media/mediaKind'

export interface AudioCardPreviewProps {
  asset: AssetDTO
  stageColor: string
  topTags: string[]
  cardScale: CardScale
}

const SEEK_STEP_SEC = 5
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/**
 * Tinted artwork audio card (#22) + Wave 4B interactive waveform scrub:
 * clicking or dragging along the 48-bar waveform seeks & previews directly with a floating
 * hover timecode pill while preventing tile drag collisions.
 */
export function AudioCardPreview({
  asset,
  stageColor,
  topTags,
  cardScale,
}: AudioCardPreviewProps) {
  const { locale, lct } = useLibraryCraftT()
  const g = useGalleryT()
  const rc = useRegionCompanionT()
  const isCompact = cardScale === 'sm'
  const scrubbingRef = useRef(false)
  const [hoverRatio, setHoverRatio] = useState<number | null>(null)
  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null)

  const { data: libraryTrack } = useQuery({
    ...audioLibraryQuery,
    retry: false,
    select: (library) => library.tracks?.find((candidate) => candidate.asset_id === asset.id),
  })
  const track = useMemo(() => libraryTrack ?? trackFromAsset(asset), [asset, libraryTrack])

  const audioFormat = track.codec || asset.blob?.mime?.match(/^audio\/(?:x-)?([^;]+)/i)?.[1]
  const subtitle = track.artist || audioFormat?.toUpperCase() || localizeMediaBadge(locale, 'audio')

  const isCurrent = useAudioPlayerStore((state) => state.currentTrack()?.asset_id === asset.id)
  const storePlaying = useAudioPlayerStore((state) => state.playing)
  const storeTime = useAudioPlayerStore((state) => state.currentTimeSec)
  const storeDuration = useAudioPlayerStore((state) => state.durationSec)
  const playing = isCurrent && storePlaying

  const fallbackDurationSec = track.duration_ms > 0 ? track.duration_ms / 1000 : 0
  const durationSec = isCurrent && storeDuration > 0 ? storeDuration : fallbackDurationSec
  const currentSec = isCurrent ? storeTime : 0
  const progress = durationSec > 0 ? Math.min(1, currentSec / durationSec) : 0

  const barCount = isCompact ? COMPACT_PEAK_BARS : PEAK_BARS
  const bars = useMemo(
    () =>
      resamplePeaks(track.waveform_peaks, barCount) ??
      deterministicPeaks(asset.blob_sha256 || asset.id, isCompact ? 24 : 32),
    [asset.blob_sha256, asset.id, barCount, isCompact, track.waveform_peaks],
  )

  const accent = clampAccent(asset.blob?.palette?.[0])
  const rawCoverUrl = asset.thumb_url
  const coverUrl =
    rawCoverUrl && !rawCoverUrl.includes('thumb256') && failedCoverUrl !== rawCoverUrl
      ? rawCoverUrl
      : undefined

  const ensureCurrent = () => {
    const player = useAudioPlayerStore.getState()
    if (player.currentTrack()?.asset_id !== asset.id) player.playTrack(track)
    return useAudioPlayerStore.getState()
  }

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation()
    const player = useAudioPlayerStore.getState()
    if (player.currentTrack()?.asset_id === asset.id) player.togglePlay()
    else player.playTrack(track)
  }

  const seekToRatio = (ratio: number) => {
    if (durationSec <= 0) return
    ensureCurrent().seekTo(clamp01(ratio) * durationSec)
  }

  const ratioFromEvent = (el: SVGSVGElement, clientX: number): number | null => {
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return null
    return clamp01((clientX - rect.left) / rect.width)
  }

  const handleSeek = (e: React.MouseEvent<SVGSVGElement>) => {
    e.stopPropagation()
    const ratio = ratioFromEvent(e.currentTarget, e.clientX)
    if (ratio !== null) seekToRatio(ratio)
  }

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    scrubbingRef.current = true
    if (typeof e.currentTarget.setPointerCapture === 'function') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // Ignore synthetic pointer ids in tests.
      }
    }
    const ratio = ratioFromEvent(e.currentTarget, e.clientX)
    if (ratio !== null) {
      setHoverRatio(ratio)
      seekToRatio(ratio)
    }
  }

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const ratio = ratioFromEvent(e.currentTarget, e.clientX)
    if (ratio === null) return
    setHoverRatio(ratio)
    if (scrubbingRef.current) seekToRatio(ratio)
  }

  const handlePointerEnd = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!scrubbingRef.current) return
    e.stopPropagation()
    scrubbingRef.current = false
    if (typeof e.currentTarget.releasePointerCapture === 'function') {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        // Ignore when capture was not held.
      }
    }
  }

  const openFullScreen = (e: React.MouseEvent) => {
    e.stopPropagation()
    ensureCurrent().openSheet()
  }

  const handleSeekKey = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    e.stopPropagation()
    const base = ensureCurrent().currentTimeSec
    const step = e.key === 'ArrowRight' ? SEEK_STEP_SEC : -SEEK_STEP_SEC
    seekToRatio(durationSec > 0 ? clamp01((base + step) / durationSec) : 0)
  }

  const activeBars = isCurrent ? Math.round(progress * bars.length) : 0
  const hoverBars = hoverRatio !== null ? Math.round(hoverRatio * bars.length) : null
  const hoverSec = hoverRatio !== null && durationSec > 0 ? hoverRatio * durationSec : null
  const totalLabel =
    durationSec > 0 ? formatTimeSeconds(durationSec) : formatDurationMs(asset.blob?.duration_ms)
  const durationLabel = playing ? `${formatTimeSeconds(currentSec)} / ${totalLabel}` : totalLabel
  const showProgress = !isCompact
  const iconSize = isCompact ? 'h-2.5 w-2.5 md:h-2 w-2' : 'h-3.5 w-3.5 md:h-3 w-3'

  return (
    <div
      data-testid={`audio-card-${asset.id}`}
      className={`weft-doc-sheet weft-audio-sleeve at-paper flex h-full w-full flex-col overflow-hidden ${isCompact ? 'gap-1 p-2' : 'gap-2 p-4'}`}
      style={{ ...(accent ? { backgroundColor: AUDIO_TINT_BG } : {}), ...tonalStyle(accent) }}
    >
      <div className={`flex shrink-0 items-center ${isCompact ? 'gap-1.5' : 'gap-2 md:gap-3'}`}>
        <div
          className={`relative shrink-0 ${isCompact ? 'h-9 w-9 md:h-10 md:w-10' : 'h-10 w-10 md:h-14 md:w-14'} rounded-[10px] shadow-[var(--shadow-card)]`}
          style={{ backgroundColor: accent ? 'color-mix(in srgb, var(--music-accent) 28%, var(--bg-surface))' : 'var(--bg-well)' }}
        >
          {coverUrl ? (
            <img
              src={coverUrl}
              alt=""
              loading="lazy"
              onError={() => setFailedCoverUrl(coverUrl)}
              className="h-full w-full rounded-[inherit] object-cover"
            />
          ) : (
            <span
              aria-hidden="true"
              className="block h-full w-full rounded-[inherit]"
              style={{
                background: `radial-gradient(circle at 50% 50%, var(--bg-surface) 0 17%, var(--ink-3) 18% 21%, transparent 22%),
                  repeating-radial-gradient(circle at 50% 50%, transparent 0 3px, var(--ink-3) 3px 3.5px)`,
              }}
            />
          )}
          <button
            type="button"
            data-weft-no-drag="true"
            data-testid={`audio-play-toggle-${asset.id}`}
            aria-label={playing ? lct('card.pauseAudio') : lct('card.playAudio')}
            aria-pressed={playing}
            onClick={togglePlay}
            onKeyDown={(e) => e.stopPropagation()}
            className={`absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full shadow-[var(--shadow-card)] transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] active:scale-95 motion-reduce:transition-none ${
              isCompact ? 'h-7 w-7 md:h-5.5 md:w-5.5' : 'h-8 w-8 md:h-9 md:w-9'
            } ${
              playing
                ? 'bg-[var(--ink)] text-[var(--accent-fg)]'
                : 'bg-[var(--bg-surface)] text-[var(--ink)] hover:bg-[var(--bg-canvas)]'
            }`}
          >
            {playing ? <Pause className={`${iconSize} fill-current`} /> : <Play className={`${iconSize} translate-x-px fill-current`} />}
          </button>
        </div>

        <div className="flex min-w-0 flex-1 flex-col md:flex-row md:items-center md:justify-between md:gap-2">
          <div className="min-w-0 flex-1">
            <div className={`line-clamp-2 break-words font-semibold text-[var(--ink)] ${isCompact ? 'text-[11px] leading-tight' : 'text-[14px] leading-snug'}`}>
              {asset.title || asset.id}
            </div>
            {!isCompact && (
              <div className="mt-0.5 hidden min-w-0 items-center gap-1.5 text-[10px] text-[var(--ink-3)] md:flex">
                <span className="truncate" title={subtitle}>{subtitle}</span>
                <button
                  type="button"
                  data-weft-no-drag="true"
                  aria-label={g('audio.fullscreen')}
                  title={g('audio.fullscreen')}
                  onClick={openFullScreen}
                  className="hidden h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full px-1.5 font-medium text-[var(--ink-2)] opacity-0 transition-opacity duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] focus-visible:opacity-100 group-hover:opacity-100 md:inline-flex"
                >
                  <Maximize2 className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>

          <span className={`mt-0.5 flex shrink-0 items-center gap-1.5 md:mt-0 ${isCompact ? '' : 'md:flex-col md:items-end md:gap-0.5'}`}>
            {!isCompact && asset.rating > 0 && (
              <span data-testid={`tile-rating-${asset.id}`} className="inline-flex items-center gap-0.5 font-mono text-[10px] tabular-nums text-[var(--star)]">
                <Star className="h-2.5 w-2.5 fill-current" />
                {asset.rating}
              </span>
            )}
            <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]" aria-label={g('audio.durationAria', { duration: durationLabel })}>
              {durationLabel}
            </span>
            {!isCompact && <span className="h-1.5 w-1.5 rounded-full max-md:hidden" style={{ backgroundColor: stageColor }} />}
          </span>
        </div>
      </div>

      <div className={`relative flex min-h-0 flex-1 flex-col justify-center ${isCompact ? '' : 'py-0.5'}`}>
        {hoverRatio !== null && hoverSec !== null && (
          <span
            data-testid={`audio-scrub-time-${asset.id}`}
            aria-label={rc('mediaTile.audioScrubAria', { time: formatTimeSeconds(hoverSec) })}
            style={{ left: `${Math.min(86, Math.max(14, Math.round(hoverRatio * 100)))}%` }}
            className="pointer-events-none absolute -top-3.5 z-10 -translate-x-1/2 rounded-[var(--radius-chip,6px)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--ink)] shadow-[var(--shadow-card)]"
          >
            {formatTimeSeconds(hoverSec)}
          </span>
        )}
        <svg
          viewBox={`0 0 ${bars.length * 5} 36`}
          data-weft-no-drag="true"
          onClick={handleSeek}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onPointerLeave={() => {
            if (!scrubbingRef.current) setHoverRatio(null)
          }}
          onKeyDown={handleSeekKey}
          role="slider"
          tabIndex={0}
          aria-label={g('audio.seekAria')}
          aria-valuemin={0}
          aria-valuemax={Math.round(durationSec)}
          aria-valuenow={Math.round(currentSec)}
          aria-valuetext={durationLabel}
          className={`w-full cursor-pointer touch-none ${isCompact ? 'h-6' : 'h-9'}`}
          data-testid={`audio-tile-wave-${asset.id}`}
        >
          {bars.map((amp, idx) => {
            const barH = Math.max(5, Math.round(amp * 30))
            const filled = idx < activeBars
            const previewed = hoverBars !== null && idx < hoverBars
            const fill = filled ? 'var(--ink)' : previewed ? 'var(--signal)' : 'var(--ink-3)'
            return <rect key={idx} x={idx * 5} y={(36 - barH) / 2} width="3" height={barH} rx="1.5" fill={fill} />
          })}
        </svg>
        {showProgress && (
          <div className="mt-1.5 h-0.5 w-full overflow-hidden rounded-full bg-[var(--ink-3)]/25">
            <div data-testid={`audio-progress-${asset.id}`} className="h-full rounded-full bg-[var(--ink)]" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        )}
      </div>
      {!isCompact && topTags.length > 0 && (
        <div className="weft-doc-meta text-[var(--ink-2)]">
          <CardTags tags={topTags} />
        </div>
      )}
    </div>
  )
}
