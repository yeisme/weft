import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ListMusic, Plus } from 'lucide-react'
import type { AudioPlaylistDTO, AudioTrackDTO } from '../../api/endpoints/audio'
import { useIsMobile } from '../../app/useIsMobile'
import { MobileBottomSheet } from '../../components/ui/MobileBottomSheet'
import { Modal } from '../../components/ui/Modal'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useUIStore } from '../../state/ui'
import { appendToPlaylistWithUndo } from './playlistActions'

interface AddToPlaylistPickerProps {
  /** The track to add; `null` keeps the picker closed. */
  track: AudioTrackDTO | null
  playlists: readonly AudioPlaylistDTO[]
  onClose: () => void
  /** Hand off to the full editor with this track pre-selected. */
  onCreateNew: (track: AudioTrackDTO) => void
}

const ROW =
  'flex min-h-12 w-full items-center gap-3 rounded-xl px-2 text-left text-sm text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50'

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
    } catch (error) {
      useUIStore.getState().pushToast({
        tone: 'error',
        title: t('saveFailed'),
        description: error instanceof Error ? error.message : undefined,
      })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <ul data-testid="playlist-picker" className="space-y-0.5 pb-1">
      <li>
        <button
          type="button"
          data-testid="picker-new-playlist"
          onClick={() => {
            onClose()
            onCreateNew(track)
          }}
          className={ROW}
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--bg-active)]">
            <Plus className="h-4 w-4" />
          </span>
          {t('newPlaylistOption')}
        </button>
      </li>
      {playlists.map((playlist) => (
        <li key={playlist.id}>
          <button
            type="button"
            data-testid={`picker-playlist-${playlist.id}`}
            disabled={busyId !== null}
            onClick={() => void add(playlist)}
            className={ROW}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[var(--bg-active)]">
              {playlist.cover_url ? (
                <img src={playlist.cover_url} alt="" className="h-full w-full object-cover" />
              ) : (
                <ListMusic className="h-4 w-4 text-[var(--ink-2)]" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{playlist.name}</span>
              <span className="block text-xs text-[var(--ink-2)]">
                {t('trackCount', { count: playlist.track_count })}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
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
