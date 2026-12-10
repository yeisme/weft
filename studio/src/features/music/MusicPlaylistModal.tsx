import { useMemo, useState, type DragEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, GripVertical, Plus, Search, X } from 'lucide-react'
import type { AudioPlaylistDTO, AudioTrackDTO } from '../../api/endpoints/audio'
import { Modal } from '../../components/ui/Modal'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useUIStore } from '../../state/ui'
import { indexTracks, moveItem, sameList } from './musicLibrary'
import { createPlaylistWithUndo, updatePlaylistWithUndo } from './playlistActions'

interface MusicPlaylistModalProps {
  open: boolean
  /** Present = edit mode; absent = create mode. */
  playlist?: AudioPlaylistDTO
  /** Pre-selected tracks for a new playlist (e.g. from "Add to playlist" → "New playlist…"). */
  seedTrackIds?: readonly string[]
  /** Every track the user may add (the full library, not the filtered view). */
  library: readonly AudioTrackDTO[]
  onClose: () => void
}

const ICON_BUTTON =
  'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-30'

function PlaylistForm({
  playlist,
  seedTrackIds,
  library,
  onClose,
}: Omit<MusicPlaylistModalProps, 'open'>) {
  const t = useMusicMobileT()
  const qc = useQueryClient()
  const [name, setName] = useState(playlist?.name ?? '')
  const [ids, setIds] = useState<string[]>(() => [...(playlist?.track_ids ?? seedTrackIds ?? [])])
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [dragIndex, setDragIndex] = useState<number | null>(null)

  const index = useMemo(() => indexTracks(library), [library])
  const inList = useMemo(() => new Set(ids), [ids])
  const candidates = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return library
      .filter((track) => !inList.has(track.asset_id))
      .filter(
        (track) =>
          !needle ||
          `${track.title} ${track.artist} ${track.album}`.toLowerCase().includes(needle),
      )
      .slice(0, 30)
  }, [inList, library, query])

  const trimmed = name.trim()
  const dirty = playlist
    ? trimmed !== playlist.name || !sameList(ids, playlist.track_ids)
    : true
  const canSave = trimmed.length > 0 && dirty && !busy

  const save = async () => {
    if (!canSave) return
    setBusy(true)
    try {
      const deps = { qc, t }
      if (playlist) await updatePlaylistWithUndo(deps, playlist, { name: trimmed, trackIds: ids })
      else await createPlaylistWithUndo(deps, { name: trimmed, trackIds: ids })
      onClose()
    } catch (error) {
      useUIStore.getState().pushToast({
        tone: 'error',
        title: t('saveFailed'),
        description: error instanceof Error ? error.message : undefined,
      })
    } finally {
      setBusy(false)
    }
  }

  const onDrop = (event: DragEvent<HTMLLIElement>, to: number) => {
    event.preventDefault()
    if (dragIndex !== null && dragIndex !== to) setIds((current) => moveItem(current, dragIndex, to))
    setDragIndex(null)
  }

  return (
    <form
      data-testid="playlist-form"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
      className="space-y-4"
    >
      <label className="block text-xs font-medium text-[var(--ink-2)]">
        {t('playlistName')}
        <input
          data-testid="playlist-name"
          value={name}
          maxLength={120}
          autoFocus
          placeholder={t('playlistNamePlaceholder')}
          onChange={(event) => setName(event.target.value)}
          className="mt-1 h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-canvas)] px-3 text-sm text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
        />
      </label>

      <section aria-label={t('playlistTracks')}>
        <h3 className="mb-1.5 text-xs font-medium text-[var(--ink-2)]">
          {t('playlistTracks')} · {ids.length}
        </h3>
        {ids.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--line-strong)] px-3 py-4 text-center text-xs text-[var(--ink-2)]">
            {t('playlistEmpty')}
          </p>
        ) : (
          <ul
            data-testid="playlist-items"
            className="max-h-56 divide-y divide-[var(--line)] overflow-y-auto rounded-xl border border-[var(--line)]"
          >
            {ids.map((id, position) => {
              const track = index.get(id)
              return (
                <li
                  key={id}
                  data-testid={`playlist-item-${id}`}
                  draggable
                  onDragStart={() => setDragIndex(position)}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => onDrop(event, position)}
                  onDragEnd={() => setDragIndex(null)}
                  className={`flex items-center gap-1 px-1.5 py-1 ${
                    dragIndex === position ? 'bg-[var(--bg-active)]' : ''
                  }`}
                >
                  <GripVertical
                    className="h-4 w-4 shrink-0 cursor-grab text-[var(--ink-3)]"
                    aria-label={t('dragToReorder')}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-[var(--ink)]">
                      {track?.title ?? id}
                    </span>
                    {track && (
                      <span className="block truncate text-[11px] text-[var(--ink-2)]">
                        {track.artist}
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    aria-label={`${t('moveUp')}: ${track?.title ?? id}`}
                    disabled={position === 0}
                    onClick={() => setIds((current) => moveItem(current, position, position - 1))}
                    className={ICON_BUTTON}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`${t('moveDown')}: ${track?.title ?? id}`}
                    disabled={position === ids.length - 1}
                    onClick={() => setIds((current) => moveItem(current, position, position + 1))}
                    className={ICON_BUTTON}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`${t('removeTrack')}: ${track?.title ?? id}`}
                    onClick={() => setIds((current) => current.filter((value) => value !== id))}
                    className={ICON_BUTTON}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section aria-label={t('addSongs')}>
        <h3 className="mb-1.5 text-xs font-medium text-[var(--ink-2)]">{t('addSongs')}</h3>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-3)]" />
          <input
            data-testid="playlist-search"
            value={query}
            placeholder={t('searchSongs')}
            aria-label={t('searchSongs')}
            onChange={(event) => setQuery(event.target.value)}
            className="h-9 w-full rounded-xl border border-[var(--line)] bg-[var(--bg-canvas)] pl-9 pr-3 text-sm text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:border-[var(--line-strong)] focus:outline-none"
          />
        </div>
        <ul className="mt-1.5 max-h-40 divide-y divide-[var(--line)] overflow-y-auto rounded-xl border border-[var(--line)]">
          {candidates.length === 0 && (
            <li className="px-3 py-3 text-center text-xs text-[var(--ink-2)]">{t('noMatches')}</li>
          )}
          {candidates.map((track) => (
            <li key={track.asset_id} className="flex items-center gap-2 px-2 py-1">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-[var(--ink)]">{track.title}</span>
                <span className="block truncate text-[11px] text-[var(--ink-2)]">{track.artist}</span>
              </span>
              <button
                type="button"
                data-testid={`playlist-add-${track.asset_id}`}
                aria-label={`${t('addToPlaylist')}: ${track.title}`}
                onClick={() => setIds((current) => [...current, track.asset_id])}
                className={ICON_BUTTON}
              >
                <Plus className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <div className="flex justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onClose}
          className="h-9 rounded-full px-4 text-sm text-[var(--ink-2)] hover:bg-[var(--bg-hover)]"
        >
          {t('cancel')}
        </button>
        <button
          type="submit"
          data-testid="playlist-save"
          disabled={!canSave}
          className="h-9 rounded-full bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)] disabled:opacity-40"
        >
          {t('savePlaylist')}
        </button>
      </div>
    </form>
  )
}

export function MusicPlaylistModal(props: MusicPlaylistModalProps) {
  const t = useMusicMobileT()
  const { open, playlist, onClose } = props
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={playlist ? t('editPlaylist') : t('createPlaylist')}
      widthClass="max-w-lg"
    >
      {/* Re-keyed per target so a fresh form (and fresh state) mounts each time it opens. */}
      <PlaylistForm key={playlist?.id ?? 'new'} {...props} />
    </Modal>
  )
}
