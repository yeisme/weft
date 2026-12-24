import { useMemo, useRef, useState, type CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Disc3, Pause, Play } from 'lucide-react'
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
import { CARD_BUTTON_CLASS, CardFooter, CardHeader } from './CardChrome'
import { SourceBadge } from './cardHelpers'
import { AUDIO_TINT_BG } from './cardTokens'
import { formatDurationMs, formatTimeSeconds, pictureUrl } from './media/mediaKind'

export interface AudioCardPreviewProps {
  asset: AssetDTO
  stageColor: string
  topTags: string[]
  cardScale: CardScale
}

const SEEK_STEP_SEC = 5
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/** The audio library reports files without tags under this placeholder; the card then just says "Audio". */
const UNKNOWN_ARTIST_RE = /^unknown artist$/i

/**
 * Audio card (#22): the same header, serif title and footer as every other card around one window that plays.
 * The window carries a faint tint of the cover. Clicking or dragging along the 48-bar waveform seeks and previews
 * with a timecode, and never starts a tile drag.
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
  const artist = track.artist && !UNKNOWN_ARTIST_RE.test(track.artist.trim()) ? track.artist : ''
  const badgeLabel = artist || localizeMediaBadge(locale, 'audio')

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
  const rawCoverUrl = asset.blob?.format ? pictureUrl(asset) : asset.thumb_url
  const coverUrl =
    rawCoverUrl && (asset.blob?.preview === 'ready' || !rawCoverUrl.includes('thumb256')) && failedCoverUrl !== rawCoverUrl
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
  const iconSize = isCompact ? 'h-2.5 w-2.5' : 'h-3 w-3'

  const time = (
    <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--ink-3)]" aria-label={g('audio.durationAria', { duration: durationLabel })}>
      {durationLabel}
    </span>
  )

  const player = (
    <div
      className={`weft-doc-window relative flex min-h-0 items-center overflow-hidden rounded-[var(--radius-control-sm)] ${
        isCompact ? 'h-10 shrink-0 gap-2 px-1.5' : 'flex-1 gap-3 px-3'
      }`}
    >
      <span className="relative flex shrink-0 items-center justify-center">
        {coverUrl && !isCompact && (
          <img src={coverUrl} alt="" loading="lazy" onError={() => setFailedCoverUrl(coverUrl)}
            className="h-11 w-11 rounded-[var(--radius-chip)] object-cover" />
        )}
        <button
          type="button"
          data-weft-no-drag="true"
          data-testid={`audio-play-toggle-${asset.id}`}
          aria-label={playing ? lct('card.pauseAudio') : lct('card.playAudio')}
          aria-pressed={playing}
          onClick={togglePlay}
          onKeyDown={(e) => e.stopPropagation()}
          className={`flex cursor-pointer items-center justify-center rounded-full shadow-[var(--shadow-card)] transition-transform duration-[var(--dur-micro)] ease-[var(--ease-spring)] active:scale-95 motion-reduce:transition-none ${
            coverUrl && !isCompact ? 'absolute' : ''
          } ${isCompact ? 'h-7 w-7' : 'h-8 w-8 max-md:h-10 max-md:w-10'} ${
            playing
              ? 'bg-[var(--ink)] text-[var(--accent-fg)]'
              : 'bg-[var(--bg-elevated)] text-[var(--ink)] hover:bg-[var(--bg-surface)]'
          }`}
        >
          {playing ? <Pause className={`${iconSize} fill-current`} /> : <Play className={`${iconSize} translate-x-px fill-current`} />}
        </button>
      </span>

      {hoverRatio !== null && hoverSec !== null && (
        <span
          data-testid={`audio-scrub-time-${asset.id}`}
          aria-label={rc('mediaTile.audioScrubAria', { time: formatTimeSeconds(hoverSec) })}
          className="pointer-events-none absolute right-2 top-1.5 z-10 rounded-[var(--radius-chip)] bg-[var(--bg-elevated)] px-1.5 font-mono text-[10px] font-medium leading-4 tabular-nums text-[var(--ink)]"
        >
          {formatTimeSeconds(hoverSec)}
        </span>
      )}
      <svg
        viewBox={`0 0 ${bars.length * 5 - 2} 36`}
        preserveAspectRatio="none"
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
        className={`min-w-0 flex-1 cursor-pointer touch-none ${isCompact ? 'h-6' : 'h-9'}`}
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
      {!isCompact && (
        <div className={`absolute inset-x-0 bottom-0 h-0.5 ${isCurrent ? 'bg-[var(--ink-3)]/25' : ''}`}>
          <div data-testid={`audio-progress-${asset.id}`} className="h-full bg-[var(--ink)]" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
    </div>
  )

  const rootStyle = { ...tonalStyle(accent), ...(accent ? { '--audio-tint': AUDIO_TINT_BG } : {}) } as CSSProperties

  if (isCompact) {
    return (
      <div data-testid={`audio-card-${asset.id}`} className="weft-audio-sleeve flex h-full w-full flex-col justify-between gap-1.5 p-2.5" style={rootStyle}>
        <div className="flex min-w-0 items-center justify-between gap-1.5">
          <SourceBadge icon="audio" label={badgeLabel} />
          <span className="flex shrink-0 items-center gap-1.5">
            {time}
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: stageColor }} />
          </span>
        </div>
        <div className="truncate text-[11.5px] font-semibold leading-snug text-[var(--ink)]">{asset.title || asset.id}</div>
        {player}
      </div>
    )
  }

  return (
    <div data-testid={`audio-card-${asset.id}`} className="weft-doc-sheet weft-audio-sleeve h-full w-full" style={rootStyle}>
      <div className="weft-doc-front h-full">
        <CardHeader asset={asset} icon="audio" label={badgeLabel}>{time}</CardHeader>
        <div className="weft-doc-title line-clamp-1 text-[var(--ink)]" title={asset.title || asset.id}>{asset.title || asset.id}</div>
        {player}
        <CardFooter
          asset={asset}
          tags={topTags}
          detail={audioFormat?.toUpperCase()}
          trail={
            <button
              type="button"
              data-weft-no-drag="true"
              aria-label={g('audio.fullscreen')}
              title={g('audio.fullscreen')}
              onClick={openFullScreen}
              onKeyDown={(e) => e.stopPropagation()}
              className={`${CARD_BUTTON_CLASS} max-md:hidden`}
            >
              <Disc3 className="h-3.5 w-3.5" />
            </button>
          }
        />
      </div>
    </div>
  )
}
