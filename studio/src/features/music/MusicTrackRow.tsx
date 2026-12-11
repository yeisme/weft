import { Info, ListEnd, ListPlus, MoreHorizontal, Play, Radio } from 'lucide-react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { Tooltip } from '../../components/ui/Tooltip'
import { useMusicMobileT, type MusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { formatAudioSpec, formatTrackLength } from './musicFormat'
import { queueWithFeedback } from './musicQueue'
import { tonalStyle } from './musicTint'

interface MusicTrackRowProps {
  track: AudioTrackDTO
  indexNumber: number
  active: boolean
  playing: boolean
  isMobile: boolean
  onPlay: () => void
  onOpenActions: () => void
  onAddToPlaylist: () => void
  onInspect: () => void
}

const ACTION_BUTTON =
  'flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'

function SyncedChip({ devices, t }: { devices: readonly string[]; t: MusicMobileT }) {
  const extra = devices.length > 1 ? ` +${devices.length - 1}` : ''
  return (
    <span
      data-testid="sync-indicator"
      className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--ink-2)]"
    >
      <Radio className="h-3 w-3" aria-hidden="true" />
      {t('synced', { device: devices[0] })}
      {extra}
    </span>
  )
}

export function MusicTrackRow({
  track,
  indexNumber,
  active,
  playing,
  isMobile,
  onPlay,
  onOpenActions,
  onAddToPlaylist,
  onInspect,
}: MusicTrackRowProps) {
  const t = useMusicMobileT()
  const devices = track.synced_devices ?? []
  const spec = formatAudioSpec(track)

  return (
    <li
      data-testid={`track-row-${track.asset_id}`}
      data-active={active ? 'true' : 'false'}
      className={`group flex min-h-16 items-center gap-2 rounded-2xl px-1.5 transition-colors ${
        active ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
      }`}
    >
      <button
        type="button"
        aria-label={`${active && playing ? t('pause') : t('play')} ${track.title}`}
        aria-current={active ? 'true' : undefined}
        onClick={onPlay}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-2xl text-left"
      >
        <span className="hidden w-6 shrink-0 text-right font-mono text-xs tabular-nums text-[var(--ink-3)] md:inline-block">
          {String(indexNumber).padStart(2, '0')}
        </span>
        <span
          style={tonalStyle(track.accent_color)}
          className="music-cover relative h-11 w-11 shrink-0 overflow-hidden rounded-[var(--radius-control-sm)] shadow-[var(--shadow-card)]"
        >
          {track.cover_url ? (
            <img src={track.cover_url} alt="" className="h-full w-full object-cover" />
          ) : (
            <span aria-hidden="true" className="text-base">
              ♫
            </span>
          )}
          <span
            className={`absolute inset-0 flex items-center justify-center bg-black/45 text-white transition-opacity duration-[var(--dur-micro)] ${
              active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
            }`}
          >
            {active ? (
              <span
                className="music-equalizer text-white"
                data-playing={playing ? 'true' : 'false'}
                aria-hidden="true"
              >
                <i />
                <i />
                <i />
              </span>
            ) : (
              <Play className="h-4 w-4 fill-current" />
            )}
          </span>
        </span>

        <span className="min-w-0 flex-1 py-2">
          <span className="block truncate text-[length:var(--text-emph)] font-medium text-[var(--ink)]">
            {track.title}
          </span>
          <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--ink-2)]">
            <span className="truncate">
              {track.artist}
              {track.album ? <span className="lg:hidden"> · {track.album}</span> : null}
            </span>
            {devices.length > 0 && <SyncedChip devices={devices} t={t} />}
          </span>
        </span>
      </button>

      {track.album && (
        <span className="hidden w-44 shrink-0 truncate text-xs text-[var(--ink-2)] lg:block">
          {track.album}
        </span>
      )}

      {track.is_hires && (
        <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] tabular-nums text-[var(--ink-3)]">
          <span className="text-[10px] font-semibold uppercase tracking-wide">HI-RES</span>
          {spec && <span className="hidden md:inline">{spec}</span>}
        </span>
      )}

      <span className="shrink-0 px-1 font-mono text-xs tabular-nums text-[var(--ink-2)]">
        {formatTrackLength(track.duration_ms)}
      </span>

      {isMobile ? (
        <button
          type="button"
          aria-label={`${t('trackActions')}: ${track.title}`}
          onClick={onOpenActions}
          className={`${ACTION_BUTTON} h-11 w-11`}
        >
          <MoreHorizontal className="h-5 w-5" />
        </button>
      ) : (
        <div
          className={`flex shrink-0 items-center transition-opacity focus-within:opacity-100 group-hover:opacity-100 ${
            active ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <Tooltip label={t('addToQueue')}>
            <button
              type="button"
              aria-label={`${t('addToQueue')}: ${track.title}`}
              onClick={() => queueWithFeedback([track], 'end', t)}
              className={ACTION_BUTTON}
            >
              <ListEnd className="h-4 w-4" />
            </button>
          </Tooltip>
          <Tooltip label={t('addToPlaylist')}>
            <button
              type="button"
              aria-label={`${t('addToPlaylist')}: ${track.title}`}
              onClick={onAddToPlaylist}
              className={ACTION_BUTTON}
            >
              <ListPlus className="h-4 w-4" />
            </button>
          </Tooltip>
          <Tooltip label={t('inspect')}>
            <button
              type="button"
              aria-label={`${t('inspect')}: ${track.title}`}
              onClick={onInspect}
              className={ACTION_BUTTON}
            >
              <Info className="h-4 w-4" />
            </button>
          </Tooltip>
        </div>
      )}
    </li>
  )
}
