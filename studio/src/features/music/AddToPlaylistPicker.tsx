import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import type { AudioPlaylistDTO, AudioTrackDTO } from '../../api/endpoints/audio'
import { useIsMobile } from '../../app/useIsMobile'
import { PlaylistIcon } from '../../components/icons/music'
import { stepThrough } from '../../components/page/useArrowFocus'
import { MobileBottomSheet } from '../../components/ui/MobileBottomSheet'
import { Modal } from '../../components/ui/Modal'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useUIStore } from '../../state/ui'
import { appendToPlaylistWithUndo } from './playlistActions'
import '../../components/ui/picker.css'

interface AddToPlaylistPickerProps {
  /** The track to add; `null` keeps the picker closed. */
  track: AudioTrackDTO | null
  playlists: readonly AudioPlaylistDTO[]
  onClose: () => void
  /** Hand off to the full editor with this track pre-selected. */
  onCreateNew: (track: AudioTrackDTO) => void
}

function PickerList({
  track,
  playlists,
  onClose,
  onCreateNew,
}: Omit<AddToPlaylistPickerProps, 'track'> & { track: AudioTrackDTO }) {
  const t = useMusicMobileT()
  const qc = useQueryClient()
  const [busyId, setBusyId] = useState<string | null>(null)

  const add = async (playlist: AudioPlaylistDTO) => {
    setBusyId(playlist.id)
    try {
      await appendToPlaylistWithUndo({ qc, t }, playlist, [track.asset_id])
      onClose()
    } catch {
      useUIStore.getState().pushToast({
        tone: 'error',
        title: t('saveFailed'),
      })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div data-testid="playlist-picker" className="weft-picker-free" onKeyDown={stepThrough}>
      {playlists.map((playlist, i) => (
        <button key={playlist.id} type="button" autoFocus={i === 0} className="weft-picker-row" data-testid={`picker-playlist-${playlist.id}`} disabled={busyId !== null} onClick={() => void add(playlist)}>
          <em aria-hidden="true">{playlist.cover_url ? <img src={playlist.cover_url} alt="" /> : <PlaylistIcon />}</em>
          <span><b>{playlist.name}</b><small>{t('trackCount', { count: playlist.track_count })}</small></span>
        </button>
      ))}
      <button type="button" className="weft-picker-row" data-testid="picker-new-playlist" onClick={() => { onClose(); onCreateNew(track) }}><em aria-hidden="true"><Plus size={17} strokeWidth={1.9} /></em><span><b>{t('newPlaylistOption')}</b></span></button>
    </div>
  )
}

export function AddToPlaylistPicker(props: AddToPlaylistPickerProps) {
  const t = useMusicMobileT()
  const isMobile = useIsMobile()
  const { track, onClose } = props
  const body = track ? <PickerList {...props} track={track} /> : null

  if (isMobile) {
    return (
      <MobileBottomSheet
        open={track !== null}
        onClose={onClose}
        title={t('addToPlaylist')}
        closeLabel={t('close')}
        testId="add-to-playlist-sheet"
      >
        {body}
      </MobileBottomSheet>
    )
  }
  return (
    <Modal
      open={track !== null}
      onClose={onClose}
      title={t('addToPlaylist')}
      subtitle={track?.title}
      widthClass="max-w-sm"
    >
      {body}
    </Modal>
  )
}
