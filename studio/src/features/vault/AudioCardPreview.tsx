import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Pause, Play, Star } from 'lucide-react'
import { audioLibraryQuery } from '../../api/endpoints/audio'
import type { AssetDTO } from '../../api/types.gen'
import { localizeMediaBadge, useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import type { CardScale } from '../../state/ui'
import {
  COMPACT_PEAK_BARS,
  PEAK_BARS,
  deterministicPeaks,
  resamplePeaks,
  trackFromAsset,
} from '../music/audioPeaks'
import { formatDurationMs, formatTimeSeconds } from './media/mediaKind'

export interface AudioCardPreviewProps {
  asset: AssetDTO
  stageColor: string
  topTags: string[]
  cardScale: CardScale
}

/**
 * Library audio card. It no longer owns an `<audio>` element: Play hands the track to the global
 * player (`useAudioPlayerStore`), so playback continues in the mini-player when you leave /library.
 * Waveform bars use the analysed peaks from the audio library when they are cached, else a
 * deterministic decorative waveform.
 */
export function AudioCardPreview({
  asset,
  stageColor,
  topTags,
  cardScale,
}: AudioCardPreviewProps) {
  const { locale, lct } = useLibraryCraftT()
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

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation()
    const player = useAudioPlayerStore.getState()
    if (player.currentTrack()?.asset_id === asset.id) player.togglePlay()
    else player.playTrack(track)
  }

  const handleSeek = (e: React.MouseEvent<SVGSVGElement>) => {
    e.stopPropagation()
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || durationSec <= 0) return
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const player = useAudioPlayerStore.getState()
    if (player.currentTrack()?.asset_id !== asset.id) player.playTrack(track)
    player.seekTo(ratio * durationSec)
  }

  const activeBars = isCurrent
    ? Math.round(progress * bars.length)
    : Math.round(bars.length * 0.28)
  const totalLabel =
    durationSec > 0 ? formatTimeSeconds(durationSec) : formatDurationMs(asset.blob?.duration_ms)
  const durationLabel = playing ? `${formatTimeSeconds(currentSec)} / ${totalLabel}` : totalLabel

  return (
    <div
      className={`flex h-full w-full flex-col justify-between overflow-hidden ${
        isCompact ? 'gap-1 p-2' : 'p-3'
      }`}
    >
      <div className="flex shrink-0 items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            data-testid={`audio-play-toggle-${asset.id}`}
            aria-label={playing ? lct('card.pauseAudio') : lct('card.playAudio')}
            aria-pressed={playing}
            onClick={togglePlay}
            onKeyDown={(e) => e.stopPropagation()}
            className={`flex shrink-0 items-center justify-center rounded-full border transition-all active:scale-[0.95] cursor-pointer ${
              isCompact ? 'h-5.5 w-5.5' : 'h-7 w-7'
            } ${
              playing
                ? 'border-[var(--signal)] bg-[var(--signal)] text-white shadow-xs'
                : 'border-[var(--line-strong)] bg-[var(--bg-canvas)] text-[var(--ink)] hover:bg-[var(--bg-active)]'
            }`}
          >
            {playing ? (
              <Pause className={isCompact ? 'h-2.5 w-2.5 fill-current' : 'h-3 w-3 fill-current'} />
            ) : (
              <Play
                className={
                  isCompact
                    ? 'h-2.5 w-2.5 translate-x-px fill-current'
                    : 'h-3 w-3 translate-x-px fill-current'
                }
              />
            )}
          </button>
          <span className="hidden shrink-0 whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--ink-2)] sm:inline-flex">
            {localizeMediaBadge(locale, 'audio')}
          </span>
        </div>

        <span className="flex shrink-0 items-center gap-1">
          {!isCompact && asset.rating > 0 && (
            <span
              data-testid={`tile-rating-${asset.id}`}
              className="inline-flex items-center gap-0.5 font-mono text-[10px] tabular-nums text-[var(--star)]"
            >
              <Star className="h-2.5 w-2.5 fill-current" />
              {asset.rating}
            </span>
          )}
          <span className="font-mono text-[9.5px] tabular-nums text-[var(--ink-3)]">
            {durationLabel}
          </span>
          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: stageColor }} />
        </span>
      </div>

      <div
        className={`flex min-h-0 flex-1 flex-col justify-center rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)]/85 ${
          isCompact ? 'px-1.5 py-1' : 'my-2 rounded-[10px] px-2.5 py-2'
        }`}
      >
        <svg
          viewBox={`0 0 ${bars.length * 5} 36`}
          onClick={handleSeek}
          className={`w-full cursor-pointer ${isCompact ? 'h-6' : 'h-9'}`}
          aria-hidden="true"
          data-testid={`audio-tile-wave-${asset.id}`}
        >
          {bars.map((amp, idx) => {
            const barH = Math.max(5, Math.round(amp * 30))
            const filled = idx < activeBars
            return (
              <rect
                key={idx}
                x={idx * 5}
                y={(36 - barH) / 2}
                width="3"
                height={barH}
                rx="1.5"
                fill={filled ? (playing ? 'var(--signal)' : 'var(--star)') : 'var(--line-strong)'}
              />
            )
          })}
        </svg>
        {!isCompact && (
          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-well)]">
            <div
              data-testid={`audio-progress-${asset.id}`}
              className="h-full rounded-full bg-[var(--signal)] transition-[width] duration-150"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
        )}
      </div>

      <div className={`flex shrink-0 items-center justify-between gap-1.5 ${isCompact ? 'pr-0' : 'pr-8'}`}>
        <span
          className={`truncate font-semibold text-[var(--ink)] ${
            isCompact ? 'text-[11px] leading-tight' : 'text-xs'
          }`}
        >
          {asset.title || asset.id}
        </span>
        {!isCompact && topTags[0] && (
          <span className="shrink-0 rounded-full bg-[var(--bg-well)] px-1.5 py-0.5 text-[10px] text-[var(--ink-3)]">
            #{topTags[0]}
          </span>
        )}
      </div>
    </div>
  )
}
