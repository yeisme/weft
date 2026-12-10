import { useContext, type ReactNode } from 'react'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { ArrowUpRight, ListMusic, Music, Pause, Play } from 'lucide-react'
import { audioLibraryQuery, type AudioTrackDTO } from '../../api/endpoints/audio'
import { getAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import type { AssetPreviewMeta } from './AssetRefChip'

const FALLBACK_QUERY_CLIENT = new QueryClient()

export interface MarkdownAudioEmbedProps {
  assetId: string
  title?: string
  meta?: AssetPreviewMeta
  onInspect?: (assetId: string) => void
  /** Rendered instead of the strip when the referenced asset is not audio. */
  fallback?: ReactNode
}

export function formatClock(totalSec: number): string {
  const safe = Number.isFinite(totalSec) && totalSec > 0 ? Math.floor(totalSec) : 0
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`
}

/** Minimal playable track for assets that are not (yet) indexed in the audio library. */
function trackFromAsset(assetId: string, title: string, durationMs: number): AudioTrackDTO {
  return {
    asset_id: assetId,
    title,
    artist: '',
    album: '',
    album_artist: '',
    track_num: 0,
    disc_num: 0,
    genre: '',
    release_year: 0,
    codec: '',
    sample_rate: 0,
    bit_depth: 0,
    bitrate_kbps: 0,
    channels: 0,
    is_hires: false,
    duration_ms: durationMs,
    audio_url: resolveAssetMediaUrl(assetId, 'original'),
    accent_color: '',
    waveform_peaks: [],
    lyrics_lrc: '',
    play_count: 0,
    last_position_ms: 0,
    rating: 0,
    tags: [],
    updated_at: '',
  }
}

export function MarkdownAudioEmbed({
  assetId,
  title,
  meta,
  onInspect,
  fallback = null,
}: MarkdownAudioEmbedProps) {
  const { t } = useI18n()
  const ctxQueryClient = useContext(QueryClientContext)
  const client = ctxQueryClient ?? FALLBACK_QUERY_CLIENT
  const knownKind = meta?.media_kind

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
  const isAudio = (knownKind ?? assetQuery.data?.blob?.media_kind) === 'audio'

  const libraryQuery = useQuery(
    { ...audioLibraryQuery, enabled: Boolean(ctxQueryClient) && isAudio, retry: false },
    client,
  )

  const isCurrent = useAudioPlayerStore((s) => s.queue[s.currentIndex]?.asset_id === assetId)
  const playing = useAudioPlayerStore((s) => s.playing)
  const currentTimeSec = useAudioPlayerStore((s) => s.currentTimeSec)
  const durationSec = useAudioPlayerStore((s) => s.durationSec)

  if (!isAudio) return <>{fallback}</>

  const indexed = libraryQuery.data?.tracks.find((tr) => tr.asset_id === assetId)
  const displayTitle =
    indexed?.title?.trim() ||
    meta?.title?.trim() ||
    title?.trim() ||
    assetQuery.data?.title?.trim() ||
    t('mdx.audio.untitled')
  const track = indexed ?? trackFromAsset(assetId, displayTitle, 0)
  const totalSec = isCurrent && durationSec > 0 ? durationSec : track.duration_ms / 1000
  const elapsedSec = isCurrent ? Math.min(currentTimeSec, totalSec || currentTimeSec) : 0
  const isPlaying = isCurrent && playing
  const subtitle = track.artist?.trim() || t('mdx.audio.unknownArtist')

  const toggle = () => {
    const store = useAudioPlayerStore.getState()
    if (isCurrent) store.togglePlay()
    else store.playTrack(track)
  }

  return (
    <div
      data-testid={`weft-audio-embed-${assetId}`}
      data-playing={isPlaying ? 'true' : 'false'}
      onClick={(e) => e.stopPropagation()}
      className="my-2.5 flex items-center gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] p-2"
    >
      <button
        type="button"
        data-testid={`weft-audio-play-${assetId}`}
        aria-label={isPlaying ? t('mdx.audio.pause') : t('mdx.audio.play')}
        aria-pressed={isPlaying}
        onClick={toggle}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--ink)] text-[var(--bg-surface)] shadow-xs transition-transform active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] cursor-pointer"
      >
        {isPlaying ? (
          <Pause className="h-3.5 w-3.5 fill-current" />
        ) : (
          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
        )}
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <Music className="h-3 w-3 shrink-0 text-[var(--ink-3)]" />
          <button
            type="button"
            title={t('mdx.audio.inspect')}
            onClick={() => onInspect?.(assetId)}
            className="min-w-0 truncate text-left text-xs font-semibold text-[var(--ink)] hover:text-[var(--signal)] cursor-pointer"
          >
            {displayTitle}
          </button>
          <span className="shrink-0 truncate text-[10px] text-[var(--ink-3)]">· {subtitle}</span>
        </div>
        <div className="mt-1 flex items-center gap-2">
          <input
            type="range"
            data-testid={`weft-audio-seek-${assetId}`}
            aria-label={t('mdx.audio.seek')}
            min={0}
            max={totalSec > 0 ? totalSec : 1}
            step={0.1}
            value={elapsedSec}
            disabled={!isCurrent || totalSec <= 0}
            onChange={(e) => useAudioPlayerStore.getState().seekTo(Number(e.target.value))}
            className="h-1 min-w-0 flex-1 cursor-pointer accent-[var(--ink)] disabled:cursor-default disabled:opacity-60"
          />
          <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
            {formatClock(elapsedSec)} / {formatClock(totalSec)}
          </span>
        </div>
      </div>

      {isCurrent && (
        <button
          type="button"
          data-testid={`weft-audio-open-${assetId}`}
          title={t('mdx.audio.openPlayer')}
          aria-label={t('mdx.audio.openPlayer')}
          onClick={() => useAudioPlayerStore.getState().openSheet('player')}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
        >
          <ListMusic className="h-3.5 w-3.5" />
        </button>
      )}
      {onInspect && (
        <button
          type="button"
          title={t('mdx.audio.inspect')}
          aria-label={t('mdx.audio.inspect')}
          onClick={() => onInspect(assetId)}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
        >
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}
