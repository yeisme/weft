import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Disc3, ListMusic, Music2, UserRound, type LucideIcon } from 'lucide-react'
import {
  audioLibraryQuery,
  type AudioPlaylistDTO,
  type AudioTrackDTO,
} from '../../api/endpoints/audio'
import { buildLibraryUrl } from '../../app/router'
import { EmptyState } from '../../components/ui/EmptyState'
import { Modal } from '../../components/ui/Modal'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { Tooltip } from '../../components/ui/Tooltip'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import { AddToPlaylistPicker } from './AddToPlaylistPicker'
import { AudioEqSelector } from './AudioEqSelector'
import { MusicAlbumHero } from './MusicAlbumHero'
import { MusicCardGrid } from './MusicCardGrid'
import {
  formatAudioCueMarkdown,
  formatEntityCueMarkdown,
  insertOrCopyAudioCue,
  roleFilterKey,
} from './musicCreatorActions'
import { MusicLibraryHeader } from './MusicLibraryHeader'
import { MusicListenNow } from './MusicListenNow'
import {
  CREATIVE_ROLES,
  MUSIC_TABS,
  countCreativeRoles,
  entitiesFor,
  entityTracks,
  findEntity,
  indexTracks,
  parseMusicTab,
  viewLibrary,
  type CreativeRole,
  type MusicEntity,
  type MusicTab,
} from './musicLibrary'
import { MusicPlaylistModal } from './MusicPlaylistModal'
import { MusicEmpty, MusicError, MusicSkeleton } from './MusicStates'
import { MusicTrackList } from './MusicTrackList'
import { deletePlaylistWithUndo } from './playlistActions'

const TAB_ICON: Record<MusicTab, LucideIcon> = {
  songs: Music2,
  albums: Disc3,
  artists: UserRound,
  playlists: ListMusic,
}

interface EditorState {
  playlist?: AudioPlaylistDTO
  seedTrackIds?: readonly string[]
}

/**
 * `/music` — Sosu-inspired library. Tab and open detail live in the URL (`?tab=albums&item=…`),
 * so deep links work and the phone's back gesture closes a detail view instead of leaving the page.
 */
export function MusicPage() {
  const t = useMusicMobileT()
  const tM18 = useM18MusicT()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const library = useQuery(audioLibraryQuery)
  const [hiresOnly, setHiresOnly] = useState(false)
  const [creativeRole, setCreativeRole] = useState<CreativeRole>('all')
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [pickerTrack, setPickerTrack] = useState<AudioTrackDTO | null>(null)
  const [pendingDelete, setPendingDelete] = useState<AudioPlaylistDTO | null>(null)

  const tab = parseMusicTab(params.get('tab'))
  const itemId = params.get('item')
  const data = library.data
  const index = useMemo(() => indexTracks(data?.tracks ?? []), [data?.tracks])
  const view = useMemo(
    () => (data ? viewLibrary(data, index, hiresOnly, creativeRole) : null),
    [creativeRole, data, hiresOnly, index],
  )
  const roleCounts = useMemo(() => {
    const base = data?.tracks ?? []
    return countCreativeRoles(hiresOnly ? base.filter((track) => track.is_hires) : base)
  }, [data?.tracks, hiresOnly])

  const openEntity = (entity: MusicEntity) =>
    setParams({ tab, item: entity.item.id }, { state: { fromList: true } })
  const closeDetail = () => {
    if ((location.state as { fromList?: boolean } | null)?.fromList) navigate(-1)
    else setParams({ tab }, { replace: true })
  }
  const playEntity = (entity: MusicEntity) =>
    useAudioPlayerStore.getState().playQueue(entityTracks(entity, index), 0, false)
  const inspect = (track: AudioTrackDTO) => navigate(buildLibraryUrl({ asset: track.asset_id }))

  if (library.isPending) return <MusicSkeletonPage />
  if (library.isError || !data || !view) {
    return (
      <PageFrame>
        <MusicError onRetry={() => void library.refetch()} />
      </PageFrame>
    )
  }
  if (data.tracks.length === 0) {
    return (
      <PageFrame>
        <MusicEmpty onOpenLibrary={() => navigate(buildLibraryUrl({ q: 'type:audio' }))} />
      </PageFrame>
    )
  }

  const entity = findEntity(data, tab, itemId)
  const counts: Record<MusicTab, number> = {
    songs: view.tracks.length,
    albums: view.albums.length,
    artists: view.artists.length,
    playlists: view.playlists.length,
  }
  const labels: Record<MusicTab, string> = {
    songs: t('songs'),
    albums: t('albums'),
    artists: t('artists'),
    playlists: t('playlists'),
  }

  const overlays = (
    <>
      <MusicPlaylistModal
        open={editor !== null}
        playlist={editor?.playlist}
        seedTrackIds={editor?.seedTrackIds}
        library={data.tracks}
        onClose={() => setEditor(null)}
      />
      <AddToPlaylistPicker
        track={pickerTrack}
        playlists={data.playlists}
        onClose={() => setPickerTrack(null)}
        onCreateNew={(track) => setEditor({ seedTrackIds: [track.asset_id] })}
      />
      <Modal
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title={t('deletePlaylist')}
        subtitle={pendingDelete?.name}
        widthClass="max-w-sm"
      >
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setPendingDelete(null)}
            className="h-9 rounded-full px-4 text-sm text-[var(--ink-2)] hover:bg-[var(--bg-hover)]"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            data-testid="confirm-delete-playlist"
            onClick={() => {
              const target = pendingDelete
              setPendingDelete(null)
              if (!target) return
              deletePlaylistWithUndo({ qc, t }, target)
                .then(() => setParams({ tab: 'playlists' }, { replace: true }))
                .catch(() =>
                  useUIStore.getState().pushToast({
                    tone: 'error',
                    title: t('saveFailed'),
                  }),
                )
            }}
            className="h-9 rounded-full bg-[var(--danger)] px-5 text-sm font-semibold text-[var(--danger-fg,#fff)]"
          >
            {t('delete')}
          </button>
        </div>
      </Modal>
    </>
  )

  if (itemId) {
    return (
      <PageFrame>
        {entity ? (
          <MusicAlbumHero
            entity={entity}
            tracks={entityTracks(entity, index)}
            onBack={closeDetail}
            onEditPlaylist={(playlist) => setEditor({ playlist })}
            onDeletePlaylist={setPendingDelete}
            onAddToPlaylist={setPickerTrack}
            onInspect={inspect}
          />
        ) : (
          <EmptyState
            testId="music-not-found"
            icon={<Music2 className="h-5 w-5" aria-hidden="true" />}
            title={t('notFound')}
            action={{ label: t('back'), onClick: closeDetail }}
          />
        )}
        {overlays}
      </PageFrame>
    )
  }

  return (
    <PageFrame>
      <MusicLibraryHeader
        hasTracks={view.tracks.length > 0}
        onShuffle={() => useAudioPlayerStore.getState().playQueue([...view.tracks], 0, true)}
        onNewPlaylist={() => setEditor({})}
      />

      <MusicListenNow
        library={data}
        index={index}
        onOpenEntity={openEntity}
        onPlayEntity={playEntity}
      />

      <div className="@container flex flex-wrap items-center gap-2 px-4 pb-3 md:gap-3 md:px-8">
        <SegmentedPill
          value={tab}
          onChange={(next) => setParams({ tab: next }, { replace: true })}
          ariaLabel={t('sections')}
          className="max-w-full [&>button]:px-2 md:[&>button]:px-3"
          options={MUSIC_TABS.map((value) => {
            const Icon = TAB_ICON[value]
            return {
              value,
              label: labels[value],
              count: counts[value],
              icon: <Icon className="h-3.5 w-3.5 max-md:hidden" aria-hidden="true" />,
              testId: `music-tab-${value}`,
            }
          })}
        />
        <Tooltip label={t('hiresOnly')}>
          <button
            type="button"
            data-testid="music-hires-toggle"
            aria-pressed={hiresOnly}
            onClick={() => setHiresOnly((value) => !value)}
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
              hiresOnly
                ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]'
                : 'border-[var(--line)] text-[var(--ink-2)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            {t('hires')}
            <span className="font-mono tabular-nums opacity-80">{data.hires_count}</span>
          </button>
        </Tooltip>
        <div className="ml-auto hidden @min-[720px]:block">
          <AudioEqSelector compact />
        </div>
      </div>

      <div data-testid="music-role-filter-strip" className="px-4 pb-4 md:px-8">
        <SegmentedPill
          value={creativeRole}
          onChange={setCreativeRole}
          size="xs"
          ariaLabel={tM18('creativeRoleFilter')}
          className="max-w-full"
          options={CREATIVE_ROLES.map((role) => ({
            value: role,
            label: tM18(roleFilterKey(role)),
            count: roleCounts[role],
            testId: `music-role-${role}`,
          }))}
        />
      </div>

      <div className="px-3 md:px-7">
        {tab === 'songs' ? (
          <MusicTrackList
            tracks={view.tracks}
            onAddToPlaylist={setPickerTrack}
            onInspect={inspect}
            onQuoteTrack={(track) =>
              void insertOrCopyAudioCue(formatAudioCueMarkdown(track), track.title, {
                qc,
                t: tM18,
              })
            }
          />
        ) : view[tab].length === 0 ? (
          <EmptyState
            icon={<Music2 className="h-5 w-5" aria-hidden="true" />}
            title={t('noTracks')}
          />
        ) : (
          <MusicCardGrid
            entities={entitiesFor(tab, view)}
            index={index}
            onOpen={openEntity}
            onPlay={playEntity}
            onQuote={(entity) =>
              void insertOrCopyAudioCue(
                formatEntityCueMarkdown(entity, index),
                entity.item.name,
                { qc, t: tM18 },
              )
            }
          />
        )}
      </div>
      {overlays}
    </PageFrame>
  )
}

/** Own scroll container (the shell's `<main>` is overflow-hidden); bottom padding clears the mini-player. */
function PageFrame({ children }: { children: React.ReactNode }) {
  return (
    <div data-testid="music-page" className="music-page weft-reveal-body weft-paper h-full overflow-y-auto overscroll-contain pb-36">
      <div className="mx-auto max-w-6xl">{children}</div>
    </div>
  )
}

function MusicSkeletonPage() {
  return (
    <PageFrame>
      <MusicSkeleton />
    </PageFrame>
  )
}
