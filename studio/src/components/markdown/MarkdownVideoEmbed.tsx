import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Gauge, PictureInPicture2, VideoOff } from 'lucide-react'
import { resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { useEmbedsT } from '../../i18n/m19EmbedsCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { ToolMenu } from '../page/PageTools'
import type { AssetPreviewMeta } from './AssetRefChip'
import { EmbedAction, EmbedFrame } from './MarkdownEmbedFrame'
import { useHandedOut, useNamedAsset } from './useNamedAsset'

/** Same ladder as the music player (`PlaybackSpeed`). */
const VIDEO_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const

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
 * `weft://asset/<id>` that points at a video (§4.3): the film itself, in its own shape, streamed from the vault with Range
 * requests (`preload="metadata"` only fetches the header). The kind comes from what is already known of the asset or, failing
 * that, from one cached lookup; anything that is not a video renders `fallback`.
 */
export function MarkdownVideoEmbed({ assetId, title, meta, onInspect, fallback = null }: MarkdownVideoEmbedProps) {
  const et = useEmbedsT()
  const knownKind = meta?.media_kind
  const videoRef = useRef<HTMLVideoElement>(null)
  const [rate, setRate] = useState(1)
  const [shape, setShape] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const [pip, setPip] = useState(false)

  const asset = useNamedAsset(assetId, !knownKind).data
  const blob = asset?.blob
  // On a page that was handed to somebody only pictures are given out, so there a film is a name.
  const isVideo = !useHandedOut() && (knownKind ?? blob?.media_kind) === 'video'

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

  const displayTitle = meta?.title?.trim() || title?.trim() || asset?.title?.trim() || et('video.untitled')
  const [wide, high] = [meta?.width ?? blob?.width, meta?.height ?? blob?.height]
  const ratio = shape ?? (wide && high ? wide / high : null)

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
      name={displayTitle}
      open={onInspect && { label: et('video.inspect'), testId: `weft-video-inspect-${assetId}`, run: () => onInspect(assetId) }}
      actions={!failed && (
        <>
          <ToolMenu name={`video-speed-${assetId}`} label={`${et('video.speed')} · ${rate}×`} icon={<Gauge size={14} />} text={`${rate}×`} testId={`weft-video-speed-${assetId}`}
            items={VIDEO_SPEEDS.map((speed) => ({ id: `speed-${speed}`, label: `${speed}×`, checked: rate === speed, onSelect: () => applyRate(speed) }))} />
          {pipAvailable() && (
            <EmbedAction testId={`weft-video-pip-${assetId}`} label={et('video.pip')} icon={<PictureInPicture2 size={14} />} pressed={pip} onClick={() => void togglePip()} />
          )}
        </>
      )}
    >
      {failed ? (
        <div data-testid={`weft-video-error-${assetId}`} role="alert" className="weft-film-none">
          <VideoOff size={20} aria-hidden="true" />
          <span>{et('video.error')}</span>
        </div>
      ) : (
        <video
          ref={videoRef}
          data-testid={`weft-video-player-${assetId}`}
          controls
          playsInline
          preload="metadata"
          poster={meta?.preview_url || resolveAssetMediaUrl(assetId, 'preview1024')}
          src={resolveAssetMediaUrl(assetId, 'original')}
          onError={() => setFailed(true)}
          // Pressing play must not open the block of the editor this film lies in.
          onClick={(e) => e.stopPropagation()}
          // A new source resets the element's rate; keep the user's choice. Also follow the native speed menu.
          onLoadedMetadata={(e) => {
            const el = e.currentTarget
            el.playbackRate = rate
            if (el.videoWidth && el.videoHeight) setShape(el.videoWidth / el.videoHeight)
          }}
          onRateChange={(e) => setRate(e.currentTarget.playbackRate)}
          // Two soundtracks at once is never wanted: starting a video pauses the global music player.
          onPlay={() => {
            const music = useAudioPlayerStore.getState()
            if (music.playing) music.setPlaying(false)
          }}
          style={ratio ? { '--ratio': ratio.toFixed(4) } as CSSProperties : undefined}
          className="weft-film"
        />
      )}
    </EmbedFrame>
  )
}
