import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Disc3, ListMusic, Music2, Plus, Shuffle, UserRound, type LucideIcon } from 'lucide-react'
import {
  audioLibraryQuery,
  type AudioPlaylistDTO,
  type AudioTrackDTO,
} from '../../api/endpoints/audio'
import { buildLibraryUrl } from '../../app/router'
import { Modal } from '../../components/ui/Modal'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { useUIStore } from '../../state/ui'
import { AddToPlaylistPicker } from './AddToPlaylistPicker'
import { MusicAlbumHero } from './MusicAlbumHero'
import { MusicCardGrid } from './MusicCardGrid'
import {
  MUSIC_TABS,
  entitiesFor,
  entityTracks,
  findEntity,
  indexTracks,
  parseMusicTab,
  viewLibrary,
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
  const qc = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const library = useQuery(audioLibraryQuery)
  const [hiresOnly, setHiresOnly] = useState(false)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [pickerTrack, setPickerTrack] = useState<AudioTrackDTO | null>(null)
  const [pendingDelete, setPendingDelete] = useState<AudioPlaylistDTO | null>(null)

  const tab = parseMusicTab(params.get('tab'))
  const itemId = params.get('item')
  const data = library.data
  const index = useMemo(() => indexTracks(data?.tracks ?? []), [data?.tracks])
  const view = useMemo(
    () => (data ? viewLibrary(data, index, hiresOnly) : null),
    [data, hiresOnly, index],
  )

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
                .catch((error: unknown) =>
                  useUIStore.getState().pushToast({
                    tone: 'error',
                    title: t('saveFailed'),
                    description: error instanceof Error ? error.message : undefined,
                  }),
                )
            }}
            className="h-9 rounded-full bg-[var(--danger)] px-5 text-sm font-semibold text-white"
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
          <div data-testid="music-not-found" className="mx-4 rounded-3xl border border-dashed border-[var(--line-strong)] p-10 text-center text-sm text-[var(--ink-2)] sm:mx-8">
            <p>{t('notFound')}</p>
            <button
              type="button"
              onClick={closeDetail}
              className="mt-4 h-9 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)]"
            >
              {t('back')}
            </button>
          </div>
        )}
        {overlays}
      </PageFrame>
    )
  }

  return (
    <PageFrame>
      <header className="flex flex-wrap items-end justify-between gap-4 px-4 pb-5 pt-5 sm:px-8">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--ink-2)]">
            {t('eyebrow')}
          </p>
          <h1 className="mt-1 text-4xl font-semibold tracking-[-0.05em] text-[var(--ink)] sm:text-5xl">
            {t('music')}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="music-shuffle"
            disabled={view.tracks.length === 0}
            onClick={() => useAudioPlayerStore.getState().playQueue([...view.tracks], 0, true)}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)] shadow-[var(--shadow-card)] transition-transform active:scale-[0.98] disabled:opacity-40"
          >
            <Shuffle className="h-4 w-4" />
            {t('shuffle')}
          </button>
          <button
            type="button"
            data-testid="music-new-playlist"
            aria-label={t('createPlaylist')}
            title={t('createPlaylist')}
            onClick={() => setEditor({})}
            className="inline-flex h-11 items-center gap-2 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3.5 text-sm text-[var(--ink)] hover:bg-[var(--bg-hover)]"
          >
            <Plus className="h-4 w-4" />
            <span className="max-sm:hidden">{t('createPlaylist')}</span>
          </button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 px-4 pb-5 sm:gap-3 sm:px-8">
        <SegmentedPill
          value={tab}
          onChange={(next) => setParams({ tab: next }, { replace: true })}
          ariaLabel={t('sections')}
          className="max-w-full [&>button]:px-2 sm:[&>button]:px-3"
          options={MUSIC_TABS.map((value) => {
            const Icon = TAB_ICON[value]
            return {
              value,
              label: labels[value],
              count: counts[value],
              icon: <Icon className="h-3.5 w-3.5 max-sm:hidden" aria-hidden="true" />,
              testId: `music-tab-${value}`,
            }
          })}
        />
        <button
          type="button"
          data-testid="music-hires-toggle"
          aria-pressed={hiresOnly}
          title={t('hiresOnly')}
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
      </div>

      <div className="px-3 sm:px-7">
        {tab === 'songs' ? (
          <MusicTrackList
            tracks={view.tracks}
            onAddToPlaylist={setPickerTrack}
            onInspect={inspect}
          />
        ) : view[tab].length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[var(--line-strong)] p-8 text-center text-sm text-[var(--ink-2)]">
            {t('noTracks')}
          </p>
        ) : (
          <MusicCardGrid
            entities={entitiesFor(tab, view)}
            onOpen={openEntity}
            onPlay={playEntity}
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
    <div data-testid="music-page" className="h-full overflow-y-auto overscroll-contain pb-36">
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
