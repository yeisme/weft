import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Film, PictureInPicture2, VideoOff } from 'lucide-react'
import { getAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { useEmbedsT } from '../../i18n/m19EmbedsCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { queryKeys } from '../../state/queryClient'
import type { AssetPreviewMeta } from './AssetRefChip'
import { EmbedAction, EmbedFrame } from './MarkdownEmbedFrame'

const FALLBACK_QUERY_CLIENT = new QueryClient()

/** Same ladder as the music player (`PlaybackSpeed`). */
export const VIDEO_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const

export interface MarkdownVideoEmbedProps {
  assetId: string
  title?: string
  meta?: AssetPreviewMeta
  onInspect?: (assetId: string) => void
  /** Rendered instead of the player when the referenced asset is not a video. */
  fallback?: ReactNode
}

/** Picture-in-Picture is a progressive enhancement: the control only exists where the engine offers it. */
const pipAvailable = (): boolean => typeof document !== 'undefined' && document.pictureInPictureEnabled === true

/**
 * `weft://asset/<id>` that points at a video (§4.3): a native `<video controls>` streamed from the
 * vault with Range requests (`preload="metadata"` only fetches the header), in the same card chrome as
 * the other embeds. Mirrors `MarkdownAudioEmbed`: the kind comes from the already-known asset meta or,
 * failing that, one cached asset lookup; anything that is not a video renders `fallback`.
 */
export function MarkdownVideoEmbed({ assetId, title, meta, onInspect, fallback = null }: MarkdownVideoEmbedProps) {
  const et = useEmbedsT()
  const ctxQueryClient = useContext(QueryClientContext)
  const client = ctxQueryClient ?? FALLBACK_QUERY_CLIENT
  const knownKind = meta?.media_kind
  const videoRef = useRef<HTMLVideoElement>(null)
  const [rate, setRate] = useState(1)
  const [failed, setFailed] = useState(false)
  const [pip, setPip] = useState(false)

  const assetQuery = useQuery(
    {
      queryKey: queryKeys.vaultAsset(assetId),
      queryFn: ({ signal }) => getAsset(assetId, signal),
      enabled: Boolean(ctxQueryClient) && !knownKind && Boolean(assetId),
      staleTime: 60_000,
      retry: false,
    },
    client,
  )
  const isVideo = (knownKind ?? assetQuery.data?.blob?.media_kind) === 'video'

  // The element mounts only once the asset is known to be a video, so listen after that.
  useEffect(() => {
    const el = videoRef.current
    if (!el) return undefined
    const enter = () => setPip(true)
    const leave = () => setPip(false)
    el.addEventListener('enterpictureinpicture', enter)
    el.addEventListener('leavepictureinpicture', leave)
    return () => {
      el.removeEventListener('enterpictureinpicture', enter)
      el.removeEventListener('leavepictureinpicture', leave)
    }
  }, [isVideo, failed])

  if (!isVideo) return <>{fallback}</>

  const displayTitle = meta?.title?.trim() || title?.trim() || assetQuery.data?.title?.trim() || et('video.untitled')

  const applyRate = (next: number) => {
    setRate(next)
    if (videoRef.current) videoRef.current.playbackRate = next
  }

  const togglePip = async () => {
    const el = videoRef.current
    if (!el) return
    try {
      if (document.pictureInPictureElement === el) await document.exitPictureInPicture()
      else await el.requestPictureInPicture()
    } catch {
      // The engine refused (no metadata yet, policy, already in PiP elsewhere): the button simply does nothing.
    }
  }

  return (
    <EmbedFrame
      testId={`weft-video-embed-${assetId}`}
      label={`${et('video.label')}: ${displayTitle}`}
      icon={<Film className="h-3 w-3" />}
      badge={et('video.label')}
      caption={displayTitle}
      actions={
        <>
          {pipAvailable() && !failed && (
            <EmbedAction
              testId={`weft-video-pip-${assetId}`}
              label={et('video.pip')}
              icon={<PictureInPicture2 className="h-3.5 w-3.5" />}
              pressed={pip}
              onClick={() => void togglePip()}
            />
          )}
          {onInspect && (
            <EmbedAction
              testId={`weft-video-inspect-${assetId}`}
              label={et('video.inspect')}
              icon={<ArrowUpRight className="h-3.5 w-3.5" />}
              onClick={() => onInspect(assetId)}
            />
          )}
        </>
      }
      footer={
        !failed && (
          <div role="group" aria-label={et('video.speed')} className="flex flex-wrap items-center gap-1 border-t border-[var(--line)] px-2.5 py-1.5">
            <span className="mr-1 text-[10px] text-[var(--ink-3)]">{et('video.speed')}</span>
            {VIDEO_SPEEDS.map((speed) => (
              <button
                key={speed}
                type="button"
                data-testid={`weft-video-speed-${speed}`}
                aria-pressed={rate === speed}
                aria-label={et('video.speedOption', { rate: speed })}
                onClick={(e) => {
                  e.stopPropagation()
                  applyRate(speed)
                }}
                className={`min-h-8 rounded-[var(--radius-chip)] px-2 font-mono text-[10px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] md:min-h-6 cursor-pointer ${
                  rate === speed ? 'bg-[var(--ink)] text-[var(--bg-surface)]' : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                }`}
              >
                {speed}x
              </button>
            ))}
          </div>
        )
      }
    >
      {/* A click on the player (play/pause, scrub) must never start editing the Live block under it. */}
      <div onClick={(e) => e.stopPropagation()} className="bg-black">
        {failed ? (
          <div
            data-testid={`weft-video-error-${assetId}`}
            role="alert"
            className="flex aspect-video w-full max-w-full flex-col items-center justify-center gap-2 px-4 text-center text-[12px] text-[var(--bg-surface)]"
          >
            <VideoOff className="h-5 w-5 opacity-80" aria-hidden="true" />
            <span>{et('video.error')}</span>
          </div>
        ) : (
          <video
            ref={videoRef}
            data-testid={`weft-video-player-${assetId}`}
            controls
            playsInline
            preload="metadata"
            poster={resolveAssetMediaUrl(assetId, 'thumb256')}
            src={resolveAssetMediaUrl(assetId, 'original')}
            onError={() => setFailed(true)}
            // A new source resets the element's rate; keep the user's choice. Also follow the native speed menu.
            onLoadedMetadata={(e) => {
              e.currentTarget.playbackRate = rate
            }}
            onRateChange={(e) => setRate(e.currentTarget.playbackRate)}
            // Two soundtracks at once is never wanted: starting a video pauses the global music player.
            onPlay={() => {
              const music = useAudioPlayerStore.getState()
              if (music.playing) music.setPlaying(false)
            }}
            className="block aspect-video w-full max-w-full bg-black object-contain"
          />
        )}
      </div>
    </EmbedFrame>
  )
}
