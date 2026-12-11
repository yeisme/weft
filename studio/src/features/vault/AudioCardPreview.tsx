import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Maximize2, Pause, Play, Star } from 'lucide-react'
import { audioLibraryQuery } from '../../api/endpoints/audio'
import type { AssetDTO } from '../../api/types.gen'
import { useGalleryT } from '../../i18n/m18GalleryCopy'
import { localizeMediaBadge, useLibraryCraftT } from '../../i18n/libraryCraftCopy'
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
import { AUDIO_TINT_BG } from './cardTokens'
import { formatDurationMs, formatTimeSeconds } from './media/mediaKind'

export interface AudioCardPreviewProps {
  asset: AssetDTO
  stageColor: string
  topTags: string[]
  cardScale: CardScale
}

const SEEK_STEP_SEC = 5

/**
 * Tinted artwork audio card (#22): a 56px rounded cover, a quiet accent wash and a frameless
 * 48-bar waveform scrubber. Play hands the track to the global player, so playback continues in
 * the mini-player when you leave the Library. Bars use analysed peaks when cached, else a
 * deterministic decorative waveform.
 */
export function AudioCardPreview({
  asset,
  stageColor,
  topTags,
  cardScale,
}: AudioCardPreviewProps) {
  const { locale, lct } = useLibraryCraftT()
  const g = useGalleryT()
  const isCompact = cardScale === 'sm'

  // `select` keeps each card subscribed to only its own track; a missing / failing endpoint just yields undefined.
  const { data: libraryTrack } = useQuery({
    ...audioLibraryQuery,
    retry: false,
    select: (library) => library.tracks?.find((candidate) => candidate.asset_id === asset.id),
  })
  const track = useMemo(() => libraryTrack ?? trackFromAsset(asset), [asset, libraryTrack])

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

  const [failedCoverUrl, setFailedCoverUrl] = useState<string | null>(null)
  const accent = clampAccent(asset.blob?.palette?.[0])
  const rawCoverUrl = asset.thumb_url
  // Raw audio assets return audio/wav on thumb256; only render an artwork <img> for real non-thumb256 covers.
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
    ensureCurrent().seekTo(ratio * durationSec)
  }

  const handleSeek = (e: React.MouseEvent<SVGSVGElement>) => {
    e.stopPropagation()
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width <= 0) return
    seekToRatio(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)))
  }

  const openFullScreen = (e: React.MouseEvent) => {
    e.stopPropagation()
    ensureCurrent().openSheet()
  }

  // Left / Right on the waveform slider step the playhead; the track starts if it was not current.
  const handleSeekKey = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    e.stopPropagation()
    const base = ensureCurrent().currentTimeSec
    const step = e.key === 'ArrowRight' ? SEEK_STEP_SEC : -SEEK_STEP_SEC
    seekToRatio(durationSec > 0 ? Math.max(0, Math.min(1, (base + step) / durationSec)) : 0)
  }

  const activeBars = isCurrent ? Math.round(progress * bars.length) : 0
  const totalLabel =
    durationSec > 0 ? formatTimeSeconds(durationSec) : formatDurationMs(asset.blob?.duration_ms)
  const durationLabel = playing ? `${formatTimeSeconds(currentSec)} / ${totalLabel}` : totalLabel
  const showProgress = !isCompact
  const iconSize = isCompact ? 'h-2.5 w-2.5 md:h-2 w-2' : 'h-3.5 w-3.5 md:h-3 w-3'

  return (
    <div
      data-testid={`audio-card-${asset.id}`}
      className={`flex h-full w-full flex-col overflow-hidden ${isCompact ? 'gap-1 p-2' : 'gap-2 p-3'}`}
      style={{ ...(accent ? { backgroundColor: AUDIO_TINT_BG } : {}), ...tonalStyle(accent) }}
    >
      <div className={`flex shrink-0 items-center ${isCompact ? 'gap-1.5' : 'gap-2 md:gap-2.5 md:pr-8'}`}>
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
            <div className={`line-clamp-2 break-words font-semibold text-[var(--ink)] ${isCompact ? 'text-[11px] leading-tight' : 'text-xs leading-snug'}`}>{asset.title || asset.id}</div>
            {!isCompact && (
              <div className="mt-0.5 hidden min-w-0 items-center gap-1.5 text-[10px] text-[var(--ink-3)] md:flex">
                <span className="truncate">{localizeMediaBadge(locale, 'audio')}</span>
                {topTags[0] && <span className="truncate">#{topTags[0]}</span>}
                <button
                  type="button"
                  aria-label={g('audio.fullscreen')}
                  title={g('audio.fullscreen')}
                  onClick={openFullScreen}
                  className="hidden h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full px-1.5 font-medium text-[var(--ink-2)] opacity-0 transition-opacity duration-[var(--dur-micro)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] focus-visible:opacity-100 group-hover:opacity-100 md:inline-flex"
                >
                  <Maximize2 className="h-3 w-3" />
                  <span className="truncate">{g('audio.fullscreen')}</span>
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
            <span className="font-mono text-[9.5px] tabular-nums text-[var(--ink-3)]" aria-label={g('audio.durationAria', { duration: durationLabel })}>
              {durationLabel}
            </span>
            {!isCompact && <span className="h-1.5 w-1.5 rounded-full max-md:hidden" style={{ backgroundColor: stageColor }} />}
          </span>
        </div>
      </div>

      <div className={`flex min-h-0 flex-1 flex-col justify-center ${isCompact ? '' : 'py-0.5'}`}>
        <svg
          viewBox={`0 0 ${bars.length * 5} 36`}
          onClick={handleSeek}
          onKeyDown={handleSeekKey}
          role="slider"
          tabIndex={0}
          aria-label={g('audio.seekAria')}
          aria-valuemin={0}
          aria-valuemax={Math.round(durationSec)}
          aria-valuenow={Math.round(currentSec)}
          aria-valuetext={durationLabel}
          className={`w-full cursor-pointer ${isCompact ? 'h-6' : 'h-9'}`}
          data-testid={`audio-tile-wave-${asset.id}`}
        >
          {bars.map((amp, idx) => {
            const barH = Math.max(5, Math.round(amp * 30))
            const filled = idx < activeBars
            return <rect key={idx} x={idx * 5} y={(36 - barH) / 2} width="3" height={barH} rx="1.5" fill={filled ? 'var(--ink)' : 'var(--ink-3)'} />
          })}
        </svg>
        {showProgress && (
          <div className="mt-1.5 h-0.5 w-full overflow-hidden rounded-full bg-[var(--ink-3)]/25">
            <div data-testid={`audio-progress-${asset.id}`} className="h-full rounded-full bg-[var(--ink)] transition-[width] duration-150 motion-reduce:transition-none" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        )}
      </div>
    </div>
  )
}
