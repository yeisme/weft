import { useState } from 'react'
import { Info, ListEnd, ListPlus, ListStart, MoreHorizontal, Play, Radio } from 'lucide-react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { MobileBottomSheet } from '../../components/ui/MobileBottomSheet'
import { useIsMobile } from '../../app/useIsMobile'
import { useMusicMobileT, type MusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { formatAudioSpec, formatTrackLength } from './musicFormat'
import { queueWithFeedback } from './musicQueue'

interface MusicTrackListProps {
  tracks: readonly AudioTrackDTO[]
  /** `index`: 1…n by position (songs, playlists). `track`: an album's own track numbers. */
  numbering?: 'index' | 'track'
  onAddToPlaylist: (track: AudioTrackDTO) => void
  onInspect: (track: AudioTrackDTO) => void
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

function RowMarker({ active, playing, label }: { active: boolean; playing: boolean; label: string }) {
  if (active) {
    return (
      <span
        className="music-equalizer text-[var(--ink)]"
        data-playing={playing ? 'true' : 'false'}
        aria-hidden="true"
      >
        <i />
        <i />
        <i />
      </span>
    )
  }
  return (
    <>
      <span className="font-mono text-xs tabular-nums text-[var(--ink-2)] group-hover:hidden">
        {label}
      </span>
      <Play className="hidden h-4 w-4 fill-current text-[var(--ink)] group-hover:block" />
    </>
  )
}

export function MusicTrackList({
  tracks,
  numbering = 'index',
  onAddToPlaylist,
  onInspect,
}: MusicTrackListProps) {
  const t = useMusicMobileT()
  const isMobile = useIsMobile()
  const current = useAudioPlayerStore((state) => state.currentTrack())
  const playing = useAudioPlayerStore((state) => state.playing)
  const [actionTrack, setActionTrack] = useState<AudioTrackDTO | null>(null)

  const playRow = (track: AudioTrackDTO) => {
    const player = useAudioPlayerStore.getState()
    if (player.currentTrack()?.asset_id === track.asset_id) player.togglePlay()
    else player.playTrack(track, [...tracks])
  }

  if (tracks.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--line-strong)] p-8 text-center text-sm text-[var(--ink-2)]">
        {t('noTracks')}
      </div>
    )
  }

  const sheetActions = (track: AudioTrackDTO) => [
    { id: 'next', label: t('playNext'), Icon: ListStart, run: () => queueWithFeedback([track], 'next', t) },
    { id: 'queue', label: t('addToQueue'), Icon: ListEnd, run: () => queueWithFeedback([track], 'end', t) },
    { id: 'playlist', label: t('addToPlaylist'), Icon: ListPlus, run: () => onAddToPlaylist(track) },
    { id: 'inspect', label: t('inspect'), Icon: Info, run: () => onInspect(track) },
  ]

  return (
    <>
      <ul data-testid="music-track-list" className="space-y-0.5">
        {tracks.map((track, index) => {
          const active = current?.asset_id === track.asset_id
          const number = numbering === 'track' && track.track_num > 0 ? track.track_num : index + 1
          const devices = track.synced_devices ?? []
          return (
            <li
              key={track.asset_id}
              data-testid={`track-row-${track.asset_id}`}
              data-active={active ? 'true' : 'false'}
              className={`group flex min-h-16 items-center gap-1 rounded-2xl pr-1 transition-colors ${
                active ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
              }`}
            >
              <button
                type="button"
                aria-label={`${active && playing ? t('pause') : t('play')} ${track.title}`}
                aria-current={active ? 'true' : undefined}
                onClick={() => playRow(track)}
                className="flex min-h-16 min-w-0 flex-1 items-center gap-1 rounded-2xl text-left"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center">
                  <RowMarker
                    active={active}
                    playing={playing}
                    label={String(number).padStart(2, '0')}
                  />
                </span>
                <span className="min-w-0 flex-1 py-2">
                  <span className="block truncate text-sm font-medium text-[var(--ink)]">
                    {track.title}
                  </span>
                  <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--ink-2)]">
                    <span className="truncate">
                      {track.artist}
                      {track.album ? ` · ${track.album}` : ''}
                    </span>
                    {track.is_hires && (
                      <span
                        title={formatAudioSpec(track) || undefined}
                        className="shrink-0 rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-1.5 py-px text-[9px] font-bold tracking-wide text-[var(--signal)]"
                      >
                        HI-RES
                      </span>
                    )}
                    {devices.length > 0 && <SyncedChip devices={devices} t={t} />}
                  </span>
                </span>
              </button>

              <span className="shrink-0 px-1 font-mono text-xs tabular-nums text-[var(--ink-2)]">
                {formatTrackLength(track.duration_ms)}
              </span>

              {isMobile ? (
                <button
                  type="button"
                  aria-label={`${t('trackActions')}: ${track.title}`}
                  onClick={() => setActionTrack(track)}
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
                  <button
                    type="button"
                    aria-label={`${t('addToQueue')}: ${track.title}`}
                    title={t('addToQueue')}
                    onClick={() => queueWithFeedback([track], 'end', t)}
                    className={ACTION_BUTTON}
                  >
                    <ListEnd className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`${t('addToPlaylist')}: ${track.title}`}
                    title={t('addToPlaylist')}
                    onClick={() => onAddToPlaylist(track)}
                    className={ACTION_BUTTON}
                  >
                    <ListPlus className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`${t('inspect')}: ${track.title}`}
                    title={t('inspect')}
                    onClick={() => onInspect(track)}
                    className={ACTION_BUTTON}
                  >
                    <Info className="h-4 w-4" />
                  </button>
                </div>
              )}
            </li>
          )
        })}
      </ul>

      <MobileBottomSheet
        open={isMobile && actionTrack !== null}
        onClose={() => setActionTrack(null)}
        title={actionTrack?.title}
        closeLabel={t('close')}
        testId="track-actions-sheet"
      >
        <ul className="pb-1">
          {actionTrack &&
            sheetActions(actionTrack).map(({ id, label, Icon, run }) => (
              <li key={id}>
                <button
                  type="button"
                  data-testid={`track-action-${id}`}
                  onClick={() => {
                    setActionTrack(null)
                    run()
                  }}
                  className="flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left text-sm text-[var(--ink)] hover:bg-[var(--bg-hover)]"
                >
                  <Icon className="h-5 w-5 text-[var(--ink-2)]" />
                  {label}
                </button>
              </li>
            ))}
        </ul>
      </MobileBottomSheet>
    </>
  )
}
