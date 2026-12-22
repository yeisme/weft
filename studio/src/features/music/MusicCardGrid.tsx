import { useQueryClient } from '@tanstack/react-query'
import { AtSign, Play } from 'lucide-react'
import { Tooltip } from '../../components/ui/Tooltip'
import { useMusicMobileT, type MusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { MusicCoverArt } from './MusicCoverArt'
import {
  formatEntityCueMarkdown,
  insertOrCopyAudioCue,
  roleBadgeKey,
} from './musicCreatorActions'
import {
  dominantRoleForTracks,
  entityTracks,
  type MusicEntity,
  type TrackIndex,
} from './musicLibrary'
import { tonalStyle } from './musicTint'

interface MusicCardGridProps {
  entities: readonly MusicEntity[]
  index?: TrackIndex
  onOpen: (entity: MusicEntity) => void
  onPlay: (entity: MusicEntity) => void
  onQuote?: (entity: MusicEntity) => void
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
 * strengthened dark tonal scrim (`.music-card-scrim` + gradient veil) with dedicated right clearance
 * for the Play + quick-quote `@` cluster.
 */
export function MusicCardGrid({ entities, index, onOpen, onPlay, onQuote }: MusicCardGridProps) {
  const qc = useQueryClient()
  const t = useMusicMobileT()
  const tM18 = useM18MusicT()

  const handleQuote = (entity: MusicEntity) => {
    if (onQuote) {
      onQuote(entity)
      return
    }
    const cue = index
      ? formatEntityCueMarkdown(entity, index)
      : `@[${entity.item.name}](weft://asset/${entity.item.id})`
    void insertOrCopyAudioCue(cue, entity.item.name, { qc, t: tM18 })
  }

  return (
    <div className="@container">
      <ul
        data-testid="music-card-grid"
        className="grid grid-cols-2 gap-3 @min-[480px]:grid-cols-3 @min-[480px]:gap-4 @min-[650px]:grid-cols-4 @min-[815px]:grid-cols-5"
      >
        {entities.map((entity) => {
          const { item } = entity
          const hires = entity.kind === 'album' && entity.item.is_hires
          const tracks = index ? entityTracks(entity, index) : []
          const role = dominantRoleForTracks(tracks)
          const leadPeaks = tracks[0]?.waveform_peaks ?? []
          return (
            <li key={`${entity.kind}-${item.id}`} className="group relative at-paper at-press">
              <button
                type="button"
                data-testid={`music-card-${item.id}`}
                aria-label={item.name}
                onClick={() => onOpen(entity)}
                style={tonalStyle(item.accent_color)}
                className="block w-full text-left"
              >
                <span className="music-cover relative block aspect-square w-full overflow-hidden rounded-[20px] shadow-[var(--shadow-card)] transition-transform duration-300 group-hover:-translate-y-0.5">
                  <MusicCoverArt
                    bare
                    coverUrl={item.cover_url}
                    accentColor={item.accent_color}
                    seed={item.id}
                    peaks={leadPeaks}
                    size="md"
                  />
                  {(hires || role) && (
                    <span className="absolute left-2.5 top-2.5 flex items-center gap-1">
                      {hires && (
                        <span className="rounded-full border border-[var(--signal-border)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[9px] font-bold tracking-wide text-[var(--signal)] shadow-xs">
                          HI-RES
                        </span>
                      )}
                      {role && (
                        <span
                          data-testid="card-role-badge"
                          className="rounded-full border border-white/20 bg-black/60 px-2 py-0.5 text-[9px] font-semibold tracking-wide text-white/95 backdrop-blur-xs"
                        >
                          {tM18(roleBadgeKey(role))}
                        </span>
                      )}
                    </span>
                  )}
                  <span className="music-card-scrim absolute inset-x-0 bottom-0 block bg-gradient-to-t from-black/75 via-black/35 to-transparent px-3 pb-3 pr-[4.75rem] pt-16 sm:pr-[5.25rem]">
                    <span className="block truncate text-sm font-semibold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]">
                      {item.name}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)]">
                      {subtitleFor(entity, t)}
                    </span>
                  </span>
                </span>
              </button>
              <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5">
                <Tooltip label={tM18('quoteToDoc')}>
                  <button
                    type="button"
                    data-testid={`music-card-quote-${item.id}`}
                    aria-label={`${tM18('quoteToDoc')}: ${item.name}`}
                    onClick={() => handleQuote(entity)}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/70 text-white shadow-[var(--shadow-card)] backdrop-blur-xs transition-[transform,scale,opacity] duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:scale-105 hover:bg-black/85 focus-visible:opacity-100 active:scale-95 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100"
                  >
                    <AtSign className="h-3.5 w-3.5" />
                  </button>
                </Tooltip>
                <button
                  type="button"
                  aria-label={`${t('play')} ${item.name}`}
                  onClick={() => onPlay(entity)}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-elevated)] text-[var(--ink)] shadow-[var(--shadow-float)] transition-[transform,scale,opacity] duration-[var(--dur-micro)] ease-[var(--ease-spring)] hover:scale-105 focus-visible:opacity-100 active:scale-95 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100"
                >
                  <Play className="ml-0.5 h-4 w-4 fill-current" />
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
