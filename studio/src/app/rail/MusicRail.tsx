import { useMemo, useState, type DragEvent, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { audioLibraryQuery, type AudioPlaylistDTO } from '../../api/endpoints/audio'
import { AlbumIcon, ArtistIcon, PlaylistIcon } from '../../components/icons/music'
import { MusicIcon } from '../../components/icons/places'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { useEntityMenu } from '../../features/music/musicActs'
import { indexTracks, parseMusicTab, type MusicTab } from '../../features/music/musicLibrary'
import { useMusicSheets } from '../../features/music/musicSheets'
import { appendToPlaylistWithUndo } from '../../features/music/playlistActions'
import { TRACK_DRAG } from '../../features/music/trackDrag'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useUIStore } from '../../state/ui'
import { RailRow } from './RailRow'

const PARTS: readonly { id: Exclude<MusicTab, 'playlists'>; icon: ReactNode }[] = [
  { id: 'songs', icon: <MusicIcon /> },
  { id: 'albums', icon: <AlbumIcon /> },
  { id: 'artists', icon: <ArtistIcon /> },
]

/** The library by songs, albums and people, and every playlist. A song dropped on a playlist is added to it. */
export function MusicRail() {
  const t = useMusicMobileT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const { data } = useQuery(audioLibraryQuery)
  const index = useMemo(() => indexTracks(data?.tracks ?? []), [data?.tracks])
  const itemsOf = useEntityMenu(index)
  const menu = useContextMenu<AudioPlaylistDTO>()
  const [over, setOver] = useState('')
  const tab = parseMusicTab(params.get('tab'))
  const here = params.get('item')
  const counts = { songs: data?.tracks.length, albums: data?.albums.length, artists: data?.artists.length }
  const chosen = menu.menu.data
  const drop = (e: DragEvent, playlist: AudioPlaylistDTO) => {
    setOver('')
    const track = e.dataTransfer.getData(TRACK_DRAG)
    if (!track) return
    e.preventDefault()
    void appendToPlaylistWithUndo({ qc, t }, playlist, [track]).catch(() => useUIStore.getState().pushToast({ tone: 'error', title: t('saveFailed') }))
  }
  return (
    <>
      <div className="weft-rail-group">
        {PARTS.map(({ id, icon }) => <RailRow key={id} testId={`music-rail-${id}`} label={t(id)} count={counts[id]} icon={icon} active={tab === id && !here} onClick={() => navigate(id === 'songs' ? '/music' : `/music?tab=${id}`)} />)}
      </div>
      <div className="weft-rail-group">
        <div className="weft-rail-heading">
          <span>{t('playlists')}</span>
          {!readOnly && (
            <span className="weft-rail-tools">
              <button type="button" className="weft-icon-btn" data-size="sm" data-testid="music-rail-new" aria-label={t('createPlaylist')} title={t('createPlaylist')} onClick={() => useMusicSheets.setState({ editing: {} })}><Plus size={15} /></button>
            </span>
          )}
        </div>
        {data?.playlists.map((playlist) => (
          <RailRow key={playlist.id} testId={`music-rail-${playlist.id}`} label={playlist.name} count={playlist.track_count} icon={<PlaylistIcon />} active={tab === 'playlists' && here === playlist.id} spot={over === playlist.id ? 'into' : undefined}
            onClick={() => navigate(`/music?tab=playlists&item=${encodeURIComponent(playlist.id)}`)} onContextMenu={(e) => menu.openMenu(e, playlist)}
            onDragOver={(e) => { if (readOnly || !e.dataTransfer.types.includes(TRACK_DRAG)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(playlist.id) }} onDragLeave={() => setOver('')} onDrop={(e) => drop(e, playlist)} />
        ))}
        {data && !data.playlists.length && !readOnly && <button type="button" className="weft-rail-empty" onClick={() => useMusicSheets.setState({ editing: {} })}>{t('firstPlaylist')}</button>}
      </div>
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={chosen?.name} testId="music-rail-menu" items={chosen ? itemsOf({ kind: 'playlist', item: chosen }) : []} />
    </>
  )
}
