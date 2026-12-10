import { Disc3, ListMusic, Play, UserRound, type LucideIcon } from 'lucide-react'
import { useMusicMobileT, type MusicMobileT } from '../../i18n/m17MusicMobileCopy'
import type { MusicEntity } from './musicLibrary'
import { tonalStyle } from './musicTint'

interface MusicCardGridProps {
  entities: readonly MusicEntity[]
  onOpen: (entity: MusicEntity) => void
  onPlay: (entity: MusicEntity) => void
}

const PLACEHOLDER_ICON: Record<MusicEntity['kind'], LucideIcon> = {
  album: Disc3,
  artist: UserRound,
  playlist: ListMusic,
}

function subtitleFor(entity: MusicEntity, t: MusicMobileT): string {
  switch (entity.kind) {
    case 'album':
      return entity.item.year > 0 ? `${entity.item.artist} · ${entity.item.year}` : entity.item.artist
    case 'artist':
      return `${t('albumCount', { count: entity.item.album_count })} · ${t('trackCount', { count: entity.item.track_count })}`
    case 'playlist':
      return t('trackCount', { count: entity.item.track_count })
  }
}

/**
 * Artwork-first grid: 2 columns on phones, up to 5 on wide desktops. Title and subtitle sit on a
 * dark tonal scrim (see `.music-card-scrim`) so they stay legible over any cover.
 */
export function MusicCardGrid({ entities, onOpen, onPlay }: MusicCardGridProps) {
  const t = useMusicMobileT()
  return (
    <ul
      data-testid="music-card-grid"
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5"
    >
      {entities.map((entity) => {
        const { item } = entity
        const Icon = PLACEHOLDER_ICON[entity.kind]
        const hires = entity.kind === 'album' && entity.item.is_hires
        return (
          <li key={`${entity.kind}-${item.id}`} className="group relative">
            <button
              type="button"
              data-testid={`music-card-${item.id}`}
              aria-label={item.name}
              onClick={() => onOpen(entity)}
              style={tonalStyle(item.accent_color)}
              className="block w-full text-left"
            >
              <span className="music-cover relative block aspect-square w-full overflow-hidden rounded-[20px] shadow-[var(--shadow-card)] transition-transform duration-300 group-hover:-translate-y-0.5">
                {item.cover_url ? (
                  <img
                    src={item.cover_url}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="flex h-full w-full items-center justify-center">
                    <Icon className="h-12 w-12 text-white/85" aria-hidden="true" />
                  </span>
                )}
                {hires && (
                  <span className="absolute left-2.5 top-2.5 rounded-full bg-black/65 px-2 py-0.5 text-[9px] font-bold tracking-wide text-white">
                    HI-RES
                  </span>
                )}
                <span className="music-card-scrim absolute inset-x-0 bottom-0 block px-3 pb-3 pr-14 pt-12">
                  <span className="block truncate text-sm font-semibold text-white">{item.name}</span>
                  <span className="mt-0.5 block truncate text-xs text-white/85">
                    {subtitleFor(entity, t)}
                  </span>
                </span>
              </span>
            </button>
            <button
              type="button"
              aria-label={`${t('play')} ${item.name}`}
              onClick={() => onPlay(entity)}
              className="absolute bottom-3 right-3 flex h-10 w-10 items-center justify-center rounded-full bg-white text-neutral-900 shadow-[var(--shadow-float)] transition-all hover:scale-105 focus-visible:opacity-100 active:scale-95 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100"
            >
              <Play className="ml-0.5 h-4 w-4 fill-current" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}
