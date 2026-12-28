import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, AudioWaveform, Shuffle, SlidersHorizontal } from 'lucide-react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { audioLibraryQuery } from '../../api/endpoints/audio'
import { buildLibraryUrl } from '../../app/router'
import { useIsMobile } from '../../app/useIsMobile'
import { MusicIcon } from '../../components/icons/places'
import { Choice, Kinds } from '../../components/page/PageBar'
import { SheetRow, ToolSheet } from '../../components/page/PageTools'
import { Question } from '../../components/page/Question'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { Skeleton } from '../../components/ui/Skeleton'
import { Switch } from '../../components/ui/Switch'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import { AddToPlaylistPicker } from './AddToPlaylistPicker'
import { roleFilterKey } from './musicCreatorActions'
import { MusicDetail } from './MusicDetail'
import { CREATIVE_ROLES, MUSIC_TABS, countCreativeRoles, entitiesFor, findEntity, indexTracks, parseMusicTab, viewLibrary, type CreativeRole, type MusicEntity } from './musicLibrary'
import { MusicPlaylistModal } from './MusicPlaylistModal'
import { closeMusicSheets, useMusicSheets } from './musicSheets'
import { MusicWall } from './MusicWall'
import { deletePlaylistWithUndo } from './playlistActions'
import { TrackTable } from './TrackTable'
import './musicCraft.css'

/**
 * All that can be heard. Which part of it and what is open are in the address (`?tab=albums&item=…`), so a link leads there and the
 * way back of a phone closes a record instead of leaving the page.
 */
export function MusicPage() {
  const t = useMusicMobileT()
  const m = useM18MusicT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const phone = useIsMobile()
  const [params, setParams] = useSearchParams()
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const library = useQuery(audioLibraryQuery)
  const { editing, filing, deleting } = useMusicSheets()
  useEffect(() => closeMusicSheets, [])
  const [hires, setHires] = useState(false)
  const [role, setRole] = useState<CreativeRole>('all')
  const [words, setWords] = useState('')

  const tab = parseMusicTab(params.get('tab'))
  const item = params.get('item')
  const data = library.data
  const index = useMemo(() => indexTracks(data?.tracks ?? []), [data?.tracks])
  const view = useMemo(() => (data ? viewLibrary(data, index, hires, role) : null), [data, hires, index, role])
  const roles = useMemo(() => countCreativeRoles((data?.tracks ?? []).filter((track) => !hires || track.is_hires)), [data?.tracks, hires])

  if (!data || !view) return (
    <PageFrame testId="music-page" title={t('music')}>
      {library.isError ? (
        <EmptyState variant="error" testId="music-error" icon={<AlertTriangle className="h-6 w-6" strokeWidth={1.6} />} title={t('libraryError')} action={{ label: t('retry'), onClick: () => void library.refetch() }} />
      ) : (
        <div data-testid="music-loading" role="status" aria-label={t('loading')} className="grid gap-3 py-5">{[0, 1, 2, 3, 4].map((row) => <Skeleton key={row} shape="block" h={44} />)}</div>
      )}
    </PageFrame>
  )
  if (!data.tracks.length) return (
    <PageFrame testId="music-page" title={t('music')}>
      <EmptyState variant="region" testId="music-empty" icon={<MusicIcon size={30} />} title={t('emptyLibrary')} body={t('emptyLibraryHint')} action={{ label: t('openLibrary'), onClick: () => navigate(buildLibraryUrl({ q: 'type:audio' })) }} />
    </PageFrame>
  )

  const open = (entity: MusicEntity) => setParams({ tab, item: entity.item.id }, { state: { fromList: true } })
  const back = () => {
    if ((location.state as { fromList?: boolean } | null)?.fromList) navigate(-1)
    else setParams({ tab }, { replace: true })
  }
  const wanted = words.trim().toLowerCase()
  const has = (...texts: (string | undefined)[]) => !wanted || texts.join(' ').toLowerCase().includes(wanted)
  const tracks = view.tracks.filter((track) => has(track.title, track.artist, track.album, track.genre, ...(track.tags ?? [])))
  const entities = entitiesFor(tab, view).filter((entity) => has(entity.item.name, entity.kind === 'album' ? entity.item.artist : undefined))
  const entity = findEntity(data, tab, item)
  const shown = tab === 'songs' ? tracks.length : entities.length
  const kinds = CREATIVE_ROLES.filter((value) => value === 'all' || roles[value] > 0 || role === value)
  const roleOptions = kinds.map((value) => ({ value, label: m(roleFilterKey(value)), count: roles[value], testId: `music-role-${value}` }))
  const clear = () => { setWords(''); setRole('all'); setHires(false) }

  const page = item ? (
    entity ? <MusicDetail entity={entity} index={index} onBack={back} /> : (
      <PageFrame testId="music-page" title={t('music')}><EmptyState testId="music-not-found" icon={<MusicIcon size={30} />} title={t('notFound')} action={{ label: t('back'), onClick: back }} /></PageFrame>
    )
  ) : (
    <PageFrame testId="music-page" title={t(tab)} count={shown}
      main={readOnly ? undefined : { label: t('createPlaylist'), onClick: () => useMusicSheets.setState({ editing: {} }), testId: 'music-new-playlist' }}
      search={{ value: words, onChange: setWords, label: t('searchMusic'), testId: 'music-search' }}
      toolbar={phone
        ? <Kinds label={t('sections')} value={tab} onChange={(next) => setParams({ tab: next }, { replace: true })} options={MUSIC_TABS.map((value) => ({ value, label: t(value), testId: `music-tab-${value}` }))} />
        : kinds.length > 2 && <Kinds label={m('creativeRoleFilter')} value={role} onChange={setRole} options={roleOptions} />}
      actions={(
        <>
          <button type="button" className="weft-tool" data-testid="music-shuffle" aria-label={t('shuffle')} disabled={!view.tracks.length} onClick={() => useAudioPlayerStore.getState().playQueue([...view.tracks], 0, true)}><Shuffle size={16} strokeWidth={1.8} /><span>{t('shuffle')}</span></button>
          {phone ? (
            <ToolSheet name="music-filter" label={t('filter')} icon={<SlidersHorizontal className="h-4 w-4" />} count={Number(role !== 'all') + Number(hires)} testId="music-filter-btn">
              <SheetRow label={m('creativeRoleFilter')} tall><Choice wide label={m('creativeRoleFilter')} value={role} onChange={setRole} options={roleOptions} /></SheetRow>
              <SheetRow label={t('hiresOnly')}><Switch ariaLabel={t('hiresOnly')} checked={hires} onCheckedChange={setHires} /></SheetRow>
            </ToolSheet>
          ) : data.hires_count > 0 && (
            <button type="button" className="weft-tool" data-testid="music-hires-toggle" aria-pressed={hires} aria-label={t('hiresOnly')} onClick={() => setHires(!hires)}><AudioWaveform size={16} strokeWidth={1.8} /><span>{t('hires')}</span><small>{data.hires_count}</small></button>
          )}
        </>
      )}>
      {!shown ? (
        <EmptyState testId="music-no-match" icon={<MusicIcon size={30} />} title={t(wanted || role !== 'all' || hires ? 'noMatches' : tab === 'playlists' ? 'noPlaylists' : 'noTracks')} action={wanted || role !== 'all' || hires ? { label: t('clearFilter'), onClick: clear } : undefined} />
      ) : tab === 'songs' ? <TrackTable tracks={tracks} /> : <MusicWall entities={entities} index={index} onOpen={open} />}
    </PageFrame>
  )

  return (
    <>
      {page}
      <MusicPlaylistModal open={editing !== null} playlist={editing?.playlist} seedTrackIds={editing?.seedTrackIds} library={data.tracks} onClose={() => useMusicSheets.setState({ editing: null })} />
      <AddToPlaylistPicker track={filing} playlists={data.playlists} onClose={() => useMusicSheets.setState({ filing: null })} onCreateNew={(track) => useMusicSheets.setState({ editing: { seedTrackIds: [track.asset_id] } })} />
      {deleting && (
        <Question testId="delete-playlist" title={t('deleteAsk', { name: deleting.name })} body={t('deleteBody')} yes={t('delete')} onNo={() => useMusicSheets.setState({ deleting: null })}
          onYes={() => {
            useMusicSheets.setState({ deleting: null })
            deletePlaylistWithUndo({ qc, t }, deleting)
              .then(() => { if (item === deleting.id) setParams({ tab: 'playlists' }, { replace: true }) })
              .catch(() => useUIStore.getState().pushToast({ tone: 'error', title: t('saveFailed') }))
          }} />
      )}
    </>
  )
}
