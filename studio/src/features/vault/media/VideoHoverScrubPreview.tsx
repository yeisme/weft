import { useEffect, useRef, useState } from 'react'
import { Film } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../../api/endpoints/vault'
import type { AssetDTO } from '../../../api/types.gen'
import { useRegionCompanionT } from '../../../i18n/regionCompanionCopy'
import { useUIStore } from '../../../state/ui'
import { AssetMediaCaption } from '../AssetMediaCaption'
import { VIDEO_STAGE_BG } from '../cardTokens'
import { formatDurationMs, formatTimeSeconds } from './mediaKind'

export const VIDEO_HOVER_SCRUB_DEBOUNCE_MS = 180

export interface VideoHoverScrubPreviewProps {
  asset: AssetDTO
  frameless?: boolean
  isCompact?: boolean
  isMobile?: boolean
  palette: string[]
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/**
 * Grid video tile with 180ms debounced hover-scrub: fast scrolling never spawns concurrent
 * video metadata streams; hovering maps horizontal pointer position to `video.currentTime`
 * with a hairline progress bar and floating timecode badge.
 */
export function VideoHoverScrubPreview({
  asset,
  frameless = false,
  isCompact = false,
  isMobile = false,
  palette,
}: VideoHoverScrubPreviewProps) {
  const rc = useRegionCompanionT()
  const reducedMotion = useUIStore((s) => s.reducedMotion)
  const rootRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const timerRef = useRef<number | null>(null)
  const latestRatioRef = useRef<number | null>(null)

  const [failedThumb, setFailedThumb] = useState<string | null>(null)
  const [scrubArmed, setScrubArmed] = useState(false)
  const [videoReady, setVideoReady] = useState(false)
  const [scrubRatio, setScrubRatio] = useState<number | null>(null)
  const [metaDurationSec, setMetaDurationSec] = useState<number>(0)

  const thumbUrl = asset.thumb_url || resolveAssetMediaUrl(asset.id, 'thumb256')
  const videoSrc = asset.content_url || resolveAssetMediaUrl(asset.id, 'original')
  const thumbFailed = failedThumb === thumbUrl
  const fallbackDurationSec =
    asset.blob?.duration_ms && asset.blob.duration_ms > 0 ? asset.blob.duration_ms / 1000 : 0
  const durationSec = metaDurationSec > 0 ? metaDurationSec : fallbackDurationSec
  const captionInline = isMobile && !isCompact

  const seekVideoToRatio = (ratio: number) => {
    const video = videoRef.current
    if (!video) return
    const dur =
      Number.isFinite(video.duration) && video.duration > 0 ? video.duration : durationSec
    if (dur <= 0) return
    try {
      video.currentTime = Math.max(0, Math.min(dur, ratio * dur))
    } catch {
      // Ignore seek attempts before metadata becomes seekable.
    }
  }

  useEffect(() => {
    if (isMobile) return
    const root = rootRef.current
    if (!root) return
    const hostEl = (root.closest('[data-asset-tile]') as HTMLElement | null) ?? root

    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }

    const computeRatio = (clientX: number): number | null => {
      const rect = root.getBoundingClientRect()
      if (rect.width <= 0) return null
      return clamp01((clientX - rect.left) / rect.width)
    }

    const onEnter = (e: MouseEvent) => {
      clearTimer()
      const ratio = computeRatio(e.clientX)
      if (ratio !== null) latestRatioRef.current = ratio
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        setScrubArmed(true)
        if (latestRatioRef.current !== null) setScrubRatio(latestRatioRef.current)
      }, VIDEO_HOVER_SCRUB_DEBOUNCE_MS)
    }

    const onMove = (e: MouseEvent) => {
      const ratio = computeRatio(e.clientX)
      if (ratio === null) return
      latestRatioRef.current = ratio
      setScrubRatio((prev) => (prev === null ? null : ratio))
      const video = videoRef.current
      if (!video) return
      const dur =
        Number.isFinite(video.duration) && video.duration > 0
          ? video.duration
          : fallbackDurationSec
      if (dur > 0) {
        try {
          video.currentTime = Math.max(0, Math.min(dur, ratio * dur))
        } catch {
          // Ignore unseekable media state.
        }
      }
    }

    const onLeave = () => {
      clearTimer()
      latestRatioRef.current = null
      setScrubArmed(false)
      setVideoReady(false)
      setScrubRatio(null)
      if (videoRef.current) {
        try {
          videoRef.current.currentTime = 0
        } catch {
          // Ignore reset errors on uninitialized video.
        }
      }
    }

    hostEl.addEventListener('mouseenter', onEnter)
    hostEl.addEventListener('mousemove', onMove)
    hostEl.addEventListener('mouseleave', onLeave)
    return () => {
      clearTimer()
      hostEl.removeEventListener('mouseenter', onEnter)
      hostEl.removeEventListener('mousemove', onMove)
      hostEl.removeEventListener('mouseleave', onLeave)
    }
  }, [fallbackDurationSec, isMobile])

  const activeTimeSec = scrubRatio !== null && durationSec > 0 ? scrubRatio * durationSec : 0
  const totalLabel =
    durationSec > 0 ? formatTimeSeconds(durationSec) : formatDurationMs(asset.blob?.duration_ms)
  const timecode =
    durationSec > 0 ? `${formatTimeSeconds(activeTimeSec)} / ${totalLabel}` : totalLabel

  return (
    <div
      ref={rootRef}
      data-testid={`video-scrub-tile-${asset.id}`}
      data-scrub-armed={scrubArmed ? 'true' : 'false'}
      className="flex h-full w-full flex-col overflow-hidden rounded-[inherit]"
      style={{ backgroundColor: VIDEO_STAGE_BG }}
    >
      <div className="weft-media-mat at-mat relative min-h-0 flex-1 overflow-hidden bg-[var(--bg-rail)]">
        {thumbFailed ? (
          <div
            data-testid={`asset-thumb-fallback-${asset.id}`}
            className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--bg-well)] text-[var(--ink-3)]"
          >
            <Film className="h-6 w-6 opacity-70" />
            <span className="max-w-[82%] truncate text-[10px] font-medium text-[var(--ink-2)]">
              {asset.title || asset.id}
            </span>
          </div>
        ) : (
          <img
            src={thumbUrl}
            alt={asset.title || asset.id}
            loading="lazy"
            onError={() => setFailedThumb(thumbUrl)}
            className="h-full w-full object-cover weft-tile-media opacity-92 group-hover:opacity-100"
          />
        )}

        {scrubArmed && (
          <video
            ref={videoRef}
            data-testid={`video-scrub-player-${asset.id}`}
            src={videoSrc}
            muted
            playsInline
            preload="metadata"
            onLoadedMetadata={(e) => {
              const dur = e.currentTarget.duration
              if (Number.isFinite(dur) && dur > 0) setMetaDurationSec(dur)
              setVideoReady(true)
              if (latestRatioRef.current !== null) seekVideoToRatio(latestRatioRef.current)
            }}
            onSeeked={() => setVideoReady(true)}
            className={`pointer-events-none absolute inset-0 h-full w-full object-cover ${
              videoReady ? 'opacity-100' : 'opacity-0'
            } ${reducedMotion ? '' : 'transition-opacity duration-[var(--dur-micro)]'}`}
          />
        )}

        {!scrubArmed && (
          <span
            aria-hidden="true"
            className="absolute left-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/45 text-white transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] group-hover:opacity-0 motion-reduce:transition-none"
          >
            <svg viewBox="0 0 12 12" className="h-3 w-3 fill-current">
              <path d="M3.5 2.2v7.6L10 6z" />
            </svg>
          </span>
        )}

        {scrubArmed && scrubRatio !== null && (
          <>
            <span
              data-testid={`video-scrub-timecode-${asset.id}`}
              aria-label={rc('mediaTile.videoScrubAria', { time: formatTimeSeconds(activeTimeSec) })}
              className="pointer-events-none absolute left-8 top-2 z-20 rounded-[var(--radius-chip,6px)] bg-black/72 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-white"
            >
              {timecode}
            </span>
            <div
              data-testid={`video-scrub-track-${asset.id}`}
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[2px] bg-white/25"
            >
              <div
                data-testid={`video-scrub-fill-${asset.id}`}
                style={{ width: `${Math.round(scrubRatio * 100)}%` }}
                className="h-full bg-[var(--signal)]"
              />
            </div>
          </>
        )}

        {!frameless && !captionInline && (
          <AssetMediaCaption
            asset={asset}
            variant="video"
            palette={isCompact ? [] : palette}
            tone="scrim"
          />
        )}
      </div>
      {!frameless && captionInline && (
        <AssetMediaCaption asset={asset} variant="video" palette={[]} tone="surface" />
      )}
    </div>
  )
}
