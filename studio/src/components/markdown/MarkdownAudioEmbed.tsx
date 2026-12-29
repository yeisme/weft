import type { CSSProperties, ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ListMusic, Pause, Play } from 'lucide-react'
import { audioLibraryQuery } from '../../api/endpoints/audio'
import type { AssetDTO } from '../../api/types.gen'
import { resamplePeaks, trackFromAsset } from '../../features/music/audioPeaks'
import { formatClock } from '../../features/music/musicFormat'
import { useI18n } from '../../i18n'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import type { AssetPreviewMeta } from './AssetRefChip'
import { EmbedAction, EmbedName } from './MarkdownEmbedFrame'
import { useAnswers, useHandedOut, useNamedAsset } from './useNamedAsset'

const BARS = 64

export interface MarkdownAudioEmbedProps {
  assetId: string
  title?: string
  meta?: AssetPreviewMeta
  onInspect?: (assetId: string) => void
  /** Rendered instead of the strip when the referenced asset is not audio. */
  fallback?: ReactNode
}

/**
 * A sound in a text: play, its name, how it runs, and how long it is. The bars are the sound itself, or there are none. It plays
 * in the player that stays while one goes from page to page.
 */
function SoundLine({ asset, onInspect }: { asset: Parameters<typeof trackFromAsset>[0]; onInspect?: (assetId: string) => void }) {
  const { t } = useI18n()
  const { client, live } = useAnswers()
  const id = asset.id
  const { data: found } = useQuery({ ...audioLibraryQuery, enabled: live, retry: false, select: (library) => library.tracks?.find((track) => track.asset_id === id) }, client)
  const track = found ?? trackFromAsset(asset)
  const player = useAudioPlayerStore.getState
  const held = useAudioPlayerStore((s) => s.queue[s.currentIndex]?.asset_id === id)
  // Only the strip that is heard follows the clock.
  const playing = useAudioPlayerStore((s) => s.playing && s.queue[s.currentIndex]?.asset_id === id)
  const clock = useAudioPlayerStore((s) => (s.queue[s.currentIndex]?.asset_id === id ? s.currentTimeSec : 0))
  const known = useAudioPlayerStore((s) => (s.queue[s.currentIndex]?.asset_id === id ? s.durationSec : 0))
  const length = known > 0 ? known : track.duration_ms / 1000
  const now = length > 0 ? Math.min(clock, length) : clock
  const heard = length > 0 ? now / length : 0
  const name = track.title.trim() || t('mdx.audio.untitled')
  const peaks = resamplePeaks(track.waveform_peaks, BARS)

  return (
    <div data-testid={`weft-audio-embed-${id}`} data-playing={playing ? 'true' : 'false'} role="group" aria-label={name} className="weft-embed weft-embed-row weft-sound">
      <button type="button" data-testid={`weft-audio-play-${id}`} aria-label={playing ? t('mdx.audio.pause') : t('mdx.audio.play')} aria-pressed={playing} onClick={() => player().playTrack(track)} className="weft-sound-key">
        {playing ? <Pause size={14} className="fill-current" /> : <Play size={14} className="translate-x-px fill-current" />}
      </button>
      <div className="weft-sound-words">
        <EmbedName open={onInspect && { label: t('mdx.audio.inspect'), run: () => onInspect(id) }}>{name}</EmbedName>
        {track.artist.trim() && <span>{track.artist}</span>}
      </div>
      <div className="weft-sound-wave" data-md-interactive="" style={{ '--share': `${heard * 100}%` } as CSSProperties}>
        {peaks ? (
          <svg viewBox={`0 0 ${BARS * 4 - 1.6} 30`} preserveAspectRatio="none" aria-hidden="true">
            {peaks.map((p, i) => <rect key={i} data-heard={(i + 0.5) / BARS <= heard || undefined} x={i * 4} y={15 - p * 14} width="2.4" height={Math.max(1.6, p * 28)} rx="1.2" />)}
          </svg>
        ) : <i />}
        <input type="range" data-testid={`weft-audio-seek-${id}`} aria-label={t('mdx.audio.seek')} aria-valuetext={`${formatClock(now)} / ${formatClock(length)}`}
          min={0} max={length > 0 ? length : 1} step={0.1} value={now} disabled={!held || length <= 0} onChange={(e) => player().seekTo(Number(e.target.value))} />
      </div>
      <span className="weft-sound-time">{held ? `${formatClock(now)} / ${formatClock(length)}` : length > 0 && formatClock(length)}</span>
      {held && (
        <div className="weft-embed-acts">
          <EmbedAction testId={`weft-audio-open-${id}`} label={t('mdx.audio.openPlayer')} icon={<ListMusic size={14} />} onClick={() => player().openSheet('player')} />
        </div>
      )}
    </div>
  )
}

/** `weft://asset/<id>` that points at a sound. On a page that was handed to somebody only pictures are given out, so there it is a name. */
export function MarkdownAudioEmbed({ assetId, title, meta, onInspect, fallback = null }: MarkdownAudioEmbedProps) {
  const { t } = useI18n()
  const knownKind = meta?.media_kind
  const handedOut = useHandedOut()
  const asset = useNamedAsset(assetId, !knownKind).data
  if (handedOut || (knownKind ?? asset?.blob?.media_kind) !== 'audio') return <>{fallback}</>

  const known = asset ?? { id: assetId, rating: 0, updated_at: '', blob: { duration_ms: meta?.duration_ms } as AssetDTO['blob'] }
  return <SoundLine asset={{ ...known, title: meta?.title?.trim() || title?.trim() || asset?.title?.trim() || t('mdx.audio.untitled') }} onInspect={onInspect} />
}
