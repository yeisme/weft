import { useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, Star } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO } from '../../api/types.gen'
import { localizeMediaBadge, useLibraryCraftT } from '../../i18n/libraryCraftCopy'
import type { CardScale } from '../../state/ui'
import { formatDurationMs, formatTimeSeconds } from './media/mediaKind'

const AUDIO_PLAY_EVENT = 'weft:audio-card-play'

function deterministicWaveform(seed: string, count = 30): number[] {
  let h = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Array.from({ length: count }, (_, idx) => {
    const wave = Math.sin(idx * 0.44 + (h & 7)) * 0.28 + 0.52
    const jitter = ((Math.imul(h + idx * 37, 2654435761) >>> 24) / 255) * 0.34
    return Math.max(0.18, Math.min(0.95, wave * 0.65 + jitter))
  })
}

export interface AudioCardPreviewProps {
  asset: AssetDTO
  stageColor: string
  topTags: string[]
  cardScale: CardScale
}

export function AudioCardPreview({
  asset,
  stageColor,
  topTags,
  cardScale,
}: AudioCardPreviewProps) {
  const { locale, lct } = useLibraryCraftT()
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const [currentSec, setCurrentSec] = useState(0)
  const [durationSec, setDurationSec] = useState(
    asset.blob?.duration_ms ? asset.blob.duration_ms / 1000 : 0,
  )

  const bars = useMemo(
    () => deterministicWaveform(asset.blob_sha256 || asset.id, cardScale === 'sm' ? 24 : 32),
    [asset.blob_sha256, asset.id, cardScale],
  )

  useEffect(() => {
    const audioEl = audioRef.current
    const onOtherPlay = (e: Event) => {
      const otherId = (e as CustomEvent<string>).detail
      if (otherId && otherId !== asset.id && audioEl && !audioEl.paused) {
        audioEl.pause()
        setPlaying(false)
      }
    }
    window.addEventListener(AUDIO_PLAY_EVENT, onOtherPlay)
    return () => {
      window.removeEventListener(AUDIO_PLAY_EVENT, onOtherPlay)
      if (audioEl && !audioEl.paused) {
        audioEl.pause()
        audioEl.currentTime = 0
      }
    }
  }, [asset.id])

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation()
    const el = audioRef.current
    if (!el) return
    if (playing || !el.paused) {
      el.pause()
      setPlaying(false)
      return
    }
    window.dispatchEvent(new CustomEvent(AUDIO_PLAY_EVENT, { detail: asset.id }))
    setPlaying(true)
    const result = el.play?.()
    if (result && typeof result.catch === 'function') {
      void result.catch(() => setPlaying(false))
    }
  }

  const handleSeek = (e: React.MouseEvent<SVGSVGElement>) => {
    e.stopPropagation()
    const el = audioRef.current
    const rect = e.currentTarget.getBoundingClientRect()
    if (!el || rect.width <= 0) return
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : durationSec
    if (dur > 0) {
      el.currentTime = ratio * dur
      setCurrentSec(ratio * dur)
    }
    setProgress(ratio)
  }

  const isCompact = cardScale === 'sm'
  const activeBars = playing
    ? Math.max(1, Math.round(progress * bars.length))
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
      <audio
        ref={audioRef}
        src={resolveAssetMediaUrl(asset.id, 'original')}
        preload="none"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration
          if (Number.isFinite(d) && d > 0) setDurationSec(d)
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget
          const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : durationSec
          setCurrentSec(el.currentTime)
          setProgress(dur > 0 ? Math.min(1, el.currentTime / dur) : 0)
        }}
        onEnded={() => {
          setPlaying(false)
          setProgress(0)
          setCurrentSec(0)
        }}
        onPause={() => setPlaying(false)}
      />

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
          <span className="shrink-0 whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--ink-2)]">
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
