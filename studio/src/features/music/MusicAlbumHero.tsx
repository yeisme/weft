import { ArrowLeft, ListEnd, ListStart, MoreHorizontal, Pencil, Play, Shuffle, Trash2 } from 'lucide-react'
import type { AudioPlaylistDTO, AudioTrackDTO } from '../../api/endpoints/audio'
import { ContextMenu, useContextMenu, type ContextMenuItem } from '../../components/ui/ContextMenu'
import { useMusicMobileT, type MusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { wholeMinutes } from './musicFormat'
import { groupByDisc, type MusicEntity } from './musicLibrary'
import { queueWithFeedback } from './musicQueue'
import { tonalStyle } from './musicTint'
import { MusicTrackList } from './MusicTrackList'

interface MusicAlbumHeroProps {
  entity: MusicEntity
  tracks: readonly AudioTrackDTO[]
  onBack: () => void
  onEditPlaylist: (playlist: AudioPlaylistDTO) => void
  onDeletePlaylist: (playlist: AudioPlaylistDTO) => void
  onAddToPlaylist: (track: AudioTrackDTO) => void
  onInspect: (track: AudioTrackDTO) => void
}

function metaLine(entity: MusicEntity, tracks: readonly AudioTrackDTO[], t: MusicMobileT): string {
  const totalMs =
    entity.kind === 'artist'
      ? tracks.reduce((sum, track) => sum + track.duration_ms, 0)
      : entity.item.total_duration_ms
  const parts: string[] = []
  if (entity.kind === 'album') {
    parts.push(entity.item.year > 0 ? `${entity.item.artist} · ${entity.item.year}` : entity.item.artist)
  } else if (entity.kind === 'artist') {
    parts.push(t('albumCount', { count: entity.item.album_count }))
  } else if (entity.item.description.trim()) {
    parts.push(entity.item.description.trim())
  }
  parts.push(t('trackCount', { count: tracks.length }))
  if (totalMs > 0) parts.push(t('minutes', { count: wholeMinutes(totalMs) }))
  return parts.join(' · ')
}

const KIND_LABEL: Record<MusicEntity['kind'], 'kindAlbum' | 'kindArtist' | 'kindPlaylist'> = {
  album: 'kindAlbum',
  artist: 'kindArtist',
  playlist: 'kindPlaylist',
}

/**
 * Immersive detail header for an album, artist or playlist. Everything on the hero wash uses
 * `--ink` only: that is the one text token with a contrast guarantee at the strong tint
 * (see musicTint.ts); `--ink-2` / `--ink-3` are not safe there.
 */
export function MusicAlbumHero({
  entity,
  tracks,
  onBack,
  onEditPlaylist,
  onDeletePlaylist,
  onAddToPlaylist,
  onInspect,
}: MusicAlbumHeroProps) {
  const t = useMusicMobileT()
  const { menu, openAt, closeMenu } = useContextMenu()
  const { item } = entity
  const empty = tracks.length === 0
  const groups = entity.kind === 'album' ? groupByDisc(tracks) : [{ disc: 0, tracks: [...tracks] }]

  const play = (shuffle: boolean) => useAudioPlayerStore.getState().playQueue([...tracks], 0, shuffle)

  const menuItems: ContextMenuItem[] = [
    {
      id: 'play-next',
      label: t('playNext'),
      icon: <ListStart className="h-3.5 w-3.5" />,
      disabled: empty,
      onSelect: () => queueWithFeedback(tracks, 'next', t),
    },
    {
      id: 'add-queue',
      label: t('addToQueue'),
      icon: <ListEnd className="h-3.5 w-3.5" />,
      disabled: empty,
      onSelect: () => queueWithFeedback(tracks, 'end', t),
    },
    ...(entity.kind === 'playlist'
      ? [
          { id: 'divider', divider: true },
          {
            id: 'edit-playlist',
            label: t('editPlaylist'),
            icon: <Pencil className="h-3.5 w-3.5" />,
            onSelect: () => onEditPlaylist(entity.item),
          },
          {
            id: 'delete-playlist',
            label: t('deletePlaylist'),
            icon: <Trash2 className="h-3.5 w-3.5" />,
            danger: true,
            onSelect: () => onDeletePlaylist(entity.item),
          },
        ]
      : []),
  ]

  return (
    <section data-testid="music-detail" className="min-h-full pb-10">
      <div
        data-testid="music-hero"
        style={tonalStyle(item.accent_color)}
        className="music-tonal-hero px-4 pb-8 pt-3 sm:px-8"
      >
        <div className="mx-auto max-w-6xl">
          <button
            type="button"
            data-testid="music-back"
            onClick={onBack}
            className="-ml-2 mb-5 inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-[var(--ink)] hover:bg-[var(--bg-hover)]"
          >
            <ArrowLeft className="h-4 w-4" />
            {t('back')}
          </button>

          <div className="flex flex-col items-center gap-6 text-center sm:flex-row sm:items-end sm:text-left">
            <div className="music-cover music-cover-hero shrink-0">
              {item.cover_url ? (
                <img src={item.cover_url} alt="" className="h-full w-full object-cover" />
              ) : (
                <span aria-hidden="true">♫</span>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--ink)]">
                {t(KIND_LABEL[entity.kind])}
              </p>
              <h1 className="mt-2 text-balance text-5xl font-semibold leading-[0.95] tracking-[-0.05em] text-[var(--ink)] sm:text-7xl">
                {item.name}
              </h1>
              <p className="mt-3 text-sm font-medium text-[var(--ink)]">
                {metaLine(entity, tracks, t)}
              </p>

              <div className="mt-6 flex items-center justify-center gap-3 sm:justify-start">
                <button
                  type="button"
                  data-testid="hero-shuffle"
                  aria-label={t('shuffle')}
                  title={t('shuffle')}
                  disabled={empty}
                  onClick={() => play(true)}
                  className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)]/70 text-[var(--ink)] transition-colors hover:bg-[var(--bg-surface)] disabled:opacity-40"
                >
                  <Shuffle className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  data-testid="hero-play"
                  disabled={empty}
                  onClick={() => play(false)}
                  className="inline-flex h-14 min-w-[9.5rem] items-center justify-center gap-2 rounded-full bg-[var(--accent)] px-8 text-base font-semibold text-[var(--accent-fg)] shadow-[var(--shadow-float)] transition-transform active:scale-[0.98] disabled:opacity-40"
                >
                  <Play className="h-5 w-5 fill-current" />
                  {t('play')}
                </button>
                <button
                  type="button"
                  data-testid="hero-more"
                  aria-label={t('more')}
                  aria-haspopup="menu"
                  onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect()
                    openAt(rect.left, rect.bottom + 6)
                  }}
                  className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)]/70 text-[var(--ink)] transition-colors hover:bg-[var(--bg-surface)]"
                >
                  <MoreHorizontal className="h-5 w-5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-3 pt-4 sm:px-7">
        {groups.map((group) => (
          <div key={group.disc} data-testid={group.disc > 0 ? `disc-group-${group.disc}` : undefined}>
            {group.disc > 0 && (
              <h3 className="mb-1 mt-4 px-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--ink-2)]">
                {t('disc', { n: group.disc })}
              </h3>
            )}
            <MusicTrackList
              tracks={group.tracks}
              numbering={entity.kind === 'album' ? 'track' : 'index'}
              onAddToPlaylist={onAddToPlaylist}
              onInspect={onInspect}
            />
          </div>
        ))}
        {groups.length === 0 && (
          <MusicTrackList tracks={[]} onAddToPlaylist={onAddToPlaylist} onInspect={onInspect} />
        )}
      </div>

      <ContextMenu
        open={menu.open}
        x={menu.x}
        y={menu.y}
        items={menuItems}
        onClose={closeMenu}
        ariaLabel={t('more')}
        testId="music-more-menu"
      />
    </section>
  )
}
