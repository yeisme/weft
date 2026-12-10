import type { QueryClient } from '@tanstack/react-query'
import {
  audioQueryKeys,
  createAudioPlaylist,
  deleteAudioPlaylist,
  replacePlaylistItems,
  updateAudioPlaylist,
  type AudioPlaylistDTO,
} from '../../api/endpoints/audio'
import type { MusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useUIStore } from '../../state/ui'
import { dispatchRegisterUndo } from '../../state/undoStore'
import { sameList } from './musicLibrary'

export interface PlaylistDeps {
  qc: QueryClient
  t: MusicMobileT
}

const refresh = ({ qc }: PlaylistDeps) => qc.invalidateQueries({ queryKey: audioQueryKeys.library })

function toast(tone: 'success' | 'info', title: string) {
  useUIStore.getState().pushToast({ tone, title })
}

/**
 * Creating a playlist yields a server-assigned id, so undo (delete) and redo (create again) must
 * keep tracking whichever id is current — hence the mutable binding captured by both closures.
 */
export async function createPlaylistWithUndo(
  deps: PlaylistDeps,
  input: { name: string; trackIds: readonly string[] },
): Promise<AudioPlaylistDTO> {
  const create = () => createAudioPlaylist({ name: input.name, track_ids: [...input.trackIds] })
  const created = await create()
  let currentId = created.id
  dispatchRegisterUndo({
    scope: 'audio',
    coalesceKey: `playlist:${created.id}`,
    label: deps.t('undoCreatePlaylist', { name: input.name }),
    undo: async () => {
      await deleteAudioPlaylist(currentId)
      await refresh(deps)
    },
    redo: async () => {
      currentId = (await create()).id
      await refresh(deps)
    },
  })
  await refresh(deps)
  toast('success', deps.t('playlistSaved', { name: input.name }))
  return created
}

interface PlaylistState {
  name: string
  trackIds: readonly string[]
}

/** Writes only what differs between two states, so a rename never rewrites the track list (and vice versa). */
async function transition(id: string, to: PlaylistState, from: PlaylistState) {
  if (to.name !== from.name) await updateAudioPlaylist(id, { name: to.name })
  if (!sameList(to.trackIds, from.trackIds)) await replacePlaylistItems(id, [...to.trackIds])
}

export async function updatePlaylistWithUndo(
  deps: PlaylistDeps,
  playlist: AudioPlaylistDTO,
  next: PlaylistState,
): Promise<void> {
  const before: PlaylistState = { name: playlist.name, trackIds: [...playlist.track_ids] }
  const after: PlaylistState = { name: next.name, trackIds: [...next.trackIds] }
  if (before.name === after.name && sameList(before.trackIds, after.trackIds)) return
  await transition(playlist.id, after, before)
  dispatchRegisterUndo({
    scope: 'audio',
    coalesceKey: `playlist:${playlist.id}`,
    label: deps.t('undoEditPlaylist', { name: after.name }),
    undo: async () => {
      await transition(playlist.id, before, after)
      await refresh(deps)
    },
    redo: async () => {
      await transition(playlist.id, after, before)
      await refresh(deps)
    },
  })
  await refresh(deps)
  toast('success', deps.t('playlistSaved', { name: after.name }))
}

export async function appendToPlaylistWithUndo(
  deps: PlaylistDeps,
  playlist: AudioPlaylistDTO,
  trackIds: readonly string[],
): Promise<'added' | 'duplicate'> {
  const fresh = trackIds.filter((id) => !playlist.track_ids.includes(id))
  if (fresh.length === 0) {
    toast('info', deps.t('alreadyInPlaylist', { name: playlist.name }))
    return 'duplicate'
  }
  await updatePlaylistWithUndo(deps, playlist, {
    name: playlist.name,
    trackIds: [...playlist.track_ids, ...fresh],
  })
  toast('success', deps.t('addedToPlaylist', { name: playlist.name }))
  return 'added'
}

export async function deletePlaylistWithUndo(
  deps: PlaylistDeps,
  playlist: AudioPlaylistDTO,
): Promise<void> {
  await deleteAudioPlaylist(playlist.id)
  let currentId = playlist.id
  dispatchRegisterUndo({
    scope: 'audio',
    coalesceKey: `playlist:${playlist.id}`,
    label: deps.t('undoDeletePlaylist', { name: playlist.name }),
    undo: async () => {
      const restored = await createAudioPlaylist({
        name: playlist.name,
        description: playlist.description,
        accent_color: playlist.accent_color,
        cover_asset_id: playlist.cover_asset_id,
        track_ids: [...playlist.track_ids],
      })
      currentId = restored.id
      await refresh(deps)
    },
    redo: async () => {
      await deleteAudioPlaylist(currentId)
      await refresh(deps)
    },
  })
  await refresh(deps)
  toast('info', deps.t('playlistDeleted', { name: playlist.name }))
}
