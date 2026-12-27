import { useMemo, useState, type DragEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, GripVertical, Plus, Search, X } from 'lucide-react'
import type { AudioPlaylistDTO, AudioTrackDTO } from '../../api/endpoints/audio'
import { formatActionError } from '../../api/errorMessage'
import { FormSheet } from '../../components/ui/FormSheet'
import { Field, Input } from '../../components/ui/Input'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useUIStore } from '../../state/ui'
import { MusicCoverArt } from './MusicCoverArt'
import { indexTracks, moveItem, sameList } from './musicLibrary'
import { createPlaylistWithUndo, updatePlaylistWithUndo } from './playlistActions'
import { useMusicName } from './trackWords'
import '../../components/ui/picker.css'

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

function Song({ track, id }: { track?: AudioTrackDTO; id: string }) {
  const named = useMusicName()
  return (
    <>
      <em aria-hidden="true">{track && <MusicCoverArt coverUrl={track.cover_url} accentColor={track.accent_color} seed={track.asset_id} peaks={track.waveform_peaks} size="xs" />}</em>
      <span><b>{track?.title ?? id}</b>{track && <small>{named(track.artist)}</small>}</span>
    </>
  )
}

function PlaylistForm({ playlist, seedTrackIds, library, onClose }: Omit<MusicPlaylistModalProps, 'open'>) {
  const t = useMusicMobileT()
  const qc = useQueryClient()
  const [name, setName] = useState(playlist?.name ?? '')
  const [ids, setIds] = useState<string[]>(() => [...(playlist?.track_ids ?? seedTrackIds ?? [])])
  const [query, setQuery] = useState('')
  const [held, setHeld] = useState<number | null>(null)

  const index = useMemo(() => indexTracks(library), [library])
  const inList = useMemo(() => new Set(ids), [ids])
  const candidates = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return library.filter((track) => !inList.has(track.asset_id) && (!needle || `${track.title} ${track.artist} ${track.album}`.toLowerCase().includes(needle))).slice(0, 30)
  }, [inList, library, query])

  const trimmed = name.trim()
  const changed = !playlist || trimmed !== playlist.name || !sameList(ids, playlist.track_ids)
  const save = async () => {
    try {
      if (playlist) await updatePlaylistWithUndo({ qc, t }, playlist, { name: trimmed, trackIds: ids })
      else await createPlaylistWithUndo({ qc, t }, { name: trimmed, trackIds: ids })
    } catch (err) {
      useUIStore.getState().pushToast({ tone: 'error', ...formatActionError(err, t('saveFailed')) })
      return false
    }
  }
  const drop = (event: DragEvent<HTMLLIElement>, to: number) => {
    event.preventDefault()
    if (held !== null && held !== to) setIds((now) => moveItem(now, held, to))
    setHeld(null)
  }

  return (
    <FormSheet testId="playlist" title={playlist ? t('editPlaylist') : t('createPlaylist')} yes={t('savePlaylist')} ready={Boolean(trimmed) && changed} widthClass="max-w-lg" onClose={onClose} onSubmit={save}>
      <Field label={t('playlistName')}><Input autoFocus data-testid="playlist-name" value={name} maxLength={120} placeholder={t('playlistNamePlaceholder')} onChange={(e) => setName(e.target.value)} /></Field>
      <Field as="div" label={`${t('playlistTracks')} ${ids.length || ''}`}>
        {!ids.length ? <p className="py-1.5 text-[13px] leading-5 text-[var(--ink-3)]">{t('playlistEmpty')}</p> : (
          <ul data-testid="playlist-items" className="weft-picker-list weft-songs">
            {ids.map((id, at) => {
              const track = index.get(id)
              const title = track?.title ?? id
              return (
                <li key={id} data-testid={`playlist-item-${id}`} className="weft-picker-row" data-active={held === at || undefined} draggable onDragStart={() => setHeld(at)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, at)} onDragEnd={() => setHeld(null)}>
                  <Song track={track} id={id} />
                  <button type="button" className="weft-icon-btn" data-size="sm" aria-label={`${t('moveUp')}: ${title}`} disabled={at === 0} onClick={() => setIds((now) => moveItem(now, at, at - 1))}><ArrowUp size={15} /></button>
                  <button type="button" className="weft-icon-btn" data-size="sm" aria-label={`${t('moveDown')}: ${title}`} disabled={at === ids.length - 1} onClick={() => setIds((now) => moveItem(now, at, at + 1))}><ArrowDown size={15} /></button>
                  <button type="button" className="weft-icon-btn" data-size="sm" aria-label={`${t('removeTrack')}: ${title}`} onClick={() => setIds((now) => now.filter((other) => other !== id))}><X size={15} /></button>
                  <GripVertical size={15} aria-label={t('dragToReorder')} />
                </li>
              )
            })}
          </ul>
        )}
      </Field>
      <Field as="div" label={t('addSongs')}>
        <Input leadingIcon={<Search size={14} />} data-testid="playlist-search" value={query} placeholder={t('searchSongs')} aria-label={t('searchSongs')} onChange={(e) => setQuery(e.target.value)} />
        <ul className="weft-picker-list weft-songs">
          {!candidates.length && <li className="px-2 py-2 text-[13px] leading-5 text-[var(--ink-3)]">{t(query.trim() || !library.length ? 'noMatches' : 'allInPlaylist')}</li>}
          {candidates.map((track) => (
            <li key={track.asset_id}>
              <button type="button" className="weft-picker-row" data-testid={`playlist-add-${track.asset_id}`} aria-label={`${t('addToPlaylist')}: ${track.title}`} onClick={() => setIds((now) => [...now, track.asset_id])}><Song track={track} id={track.asset_id} /><Plus size={15} /></button>
            </li>
          ))}
        </ul>
      </Field>
    </FormSheet>
  )
}

/** The songs of a playlist and their order. */
export function MusicPlaylistModal({ open, ...form }: MusicPlaylistModalProps) {
  // Another playlist is another form, with nothing left from the last one.
  return open ? <PlaylistForm key={form.playlist?.id ?? 'new'} {...form} /> : null
}
