import { useQueryClient } from '@tanstack/react-query'
import { AtSign, Info, ListEnd, ListPlus, ListStart, Pencil, Play, Sparkles, Trash2, type LucideIcon } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { buildLibraryUrl } from '../../app/router'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import { formatAudioCueMarkdown, formatEntityCueMarkdown, insertOrCopyAudioCue, sendTrackToAgent } from './musicCreatorActions'
import { entityTracks, type MusicEntity, type TrackIndex } from './musicLibrary'
import { queueWithFeedback } from './musicQueue'
import { useMusicSheets } from './musicSheets'

export interface TrackAct {
  id: string
  label: string
  Icon: LucideIcon
  run: () => void
}

/** What can be done with one song, the same in its menu and in the sheet of a phone. */
export function useTrackActs() {
  const t = useMusicMobileT()
  const m = useM18MusicT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  return (track: AudioTrackDTO): TrackAct[] => [
    { id: 'next', label: t('playNext'), Icon: ListStart, run: () => queueWithFeedback([track], 'next', t) },
    { id: 'queue', label: t('addToQueue'), Icon: ListEnd, run: () => queueWithFeedback([track], 'end', t) },
    ...(readOnly ? [] : [{ id: 'playlist', label: t('addToPlaylist'), Icon: ListPlus, run: () => useMusicSheets.setState({ filing: track }) }]),
    { id: 'quote', label: m('quoteToDoc'), Icon: AtSign, run: () => void insertOrCopyAudioCue(formatAudioCueMarkdown(track), track.title, { qc, t: m }) },
    { id: 'agent', label: m('sendToAgentScore'), Icon: Sparkles, run: () => sendTrackToAgent(track, m) },
    { id: 'inspect', label: t('inspect'), Icon: Info, run: () => navigate(buildLibraryUrl({ asset: track.asset_id })) },
  ]
}

/** What can be done with an album, somebody's songs or a playlist. */
export function useEntityMenu(index: TrackIndex) {
  const t = useMusicMobileT()
  const m = useM18MusicT()
  const qc = useQueryClient()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  return (entity: MusicEntity): ContextMenuItem[] => {
    const tracks = entityTracks(entity, index)
    const none = !tracks.length
    return [
      { id: 'play', label: t('play'), icon: <Play size={16} />, disabled: none, onSelect: () => useAudioPlayerStore.getState().playQueue(tracks, 0, false) },
      { id: 'play-next', label: t('playNext'), icon: <ListStart size={16} />, disabled: none, onSelect: () => queueWithFeedback(tracks, 'next', t) },
      { id: 'add-queue', label: t('addToQueue'), icon: <ListEnd size={16} />, disabled: none, onSelect: () => queueWithFeedback(tracks, 'end', t) },
      { id: 'quote', label: m('quoteToDoc'), icon: <AtSign size={16} />, disabled: none, onSelect: () => void insertOrCopyAudioCue(formatEntityCueMarkdown(entity, index), entity.item.name, { qc, t: m }) },
      ...(entity.kind === 'playlist' && !readOnly ? [
        { id: 'line', divider: true },
        { id: 'edit-playlist', label: t('editPlaylist'), icon: <Pencil size={16} />, onSelect: () => useMusicSheets.setState({ editing: { playlist: entity.item } }) },
        { id: 'delete-playlist', label: t('deletePlaylist'), icon: <Trash2 size={16} />, danger: true, onSelect: () => useMusicSheets.setState({ deleting: entity.item }) },
      ] : []),
    ]
  }
}
