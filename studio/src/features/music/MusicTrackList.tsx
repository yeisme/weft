import { useState } from 'react'
import { Music2 } from 'lucide-react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { useIsMobile } from '../../app/useIsMobile'
import { EmptyState } from '../../components/ui/EmptyState'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { MusicTrackRow } from './MusicTrackRow'
import { TrackActionsSheet } from './TrackActionsSheet'

interface MusicTrackListProps {
  tracks: readonly AudioTrackDTO[]
  /** `index`: 1…n by position (songs, playlists). `track`: an album's own track numbers. */
  numbering?: 'index' | 'track'
  onAddToPlaylist: (track: AudioTrackDTO) => void
  onInspect: (track: AudioTrackDTO) => void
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
      <EmptyState
        icon={<Music2 className="h-5 w-5" aria-hidden="true" />}
        title={t('noTracks')}
        variant="region"
      />
    )
  }

  return (
    <>
      <ul data-testid="music-track-list" className="space-y-0.5">
        {tracks.map((track, index) => {
          const active = current?.asset_id === track.asset_id
          const number = numbering === 'track' && track.track_num > 0 ? track.track_num : index + 1
          return (
            <MusicTrackRow
              key={track.asset_id}
              track={track}
              indexNumber={number}
              active={active}
              playing={playing}
              isMobile={isMobile}
              onPlay={() => playRow(track)}
              onOpenActions={() => setActionTrack(track)}
              onAddToPlaylist={() => onAddToPlaylist(track)}
              onInspect={() => onInspect(track)}
            />
          )
        })}
      </ul>

      <TrackActionsSheet
        track={actionTrack}
        open={isMobile && actionTrack !== null}
        onClose={() => setActionTrack(null)}
        onAddToPlaylist={onAddToPlaylist}
        onInspect={onInspect}
      />
    </>
  )
}
