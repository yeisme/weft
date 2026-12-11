import { useMemo } from 'react'
import { Play, Shuffle } from 'lucide-react'
import type {
  AudioAlbumDTO,
  AudioLibraryResponse,
  AudioPlaylistDTO,
  AudioTrackDTO,
} from '../../api/endpoints/audio'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { formatAudioSpec, formatClock } from './musicFormat'
import { resolveTracks, type MusicEntity, type TrackIndex } from './musicLibrary'
import { tonalStyle } from './musicTint'

interface MusicListenNowProps {
  library: AudioLibraryResponse
  index: TrackIndex
  onOpenEntity: (entity: MusicEntity) => void
  onPlayEntity: (entity: MusicEntity) => void
}

function albumLastPlayed(album: AudioAlbumDTO, index: TrackIndex): number {
  let latest = 0
  for (const id of album.track_ids) {
    const raw = index.get(id)?.last_played_at
    if (!raw) continue
    const ts = Date.parse(raw)
    if (Number.isFinite(ts) && ts > latest) latest = ts
  }
  return latest
}

function albumPlayCount(album: AudioAlbumDTO, index: TrackIndex): number {
  let total = 0
  for (const id of album.track_ids) {
    total += index.get(id)?.play_count ?? 0
  }
  return total
}

function pickFeatured(
  library: AudioLibraryResponse,
  index: TrackIndex,
  currentTrack: AudioTrackDTO | null,
): {
  album: AudioAlbumDTO | null
  track: AudioTrackDTO | null
  hasHistory: boolean
} {
  if (currentTrack) {
    const album = library.albums.find((a) => a.track_ids.includes(currentTrack.asset_id)) ?? null
    return { album, track: currentTrack, hasHistory: true }
  }
  const playedTracks = library.tracks
    .filter((tr) => Boolean(tr.last_played_at))
    .sort((a, b) => Date.parse(b.last_played_at ?? '') - Date.parse(a.last_played_at ?? ''))
  if (playedTracks.length > 0) {
    const latest = playedTracks[0]
    const album = library.albums.find((a) => a.track_ids.includes(latest.asset_id)) ?? null
    return { album, track: latest, hasHistory: true }
  }
  const album = library.albums[0] ?? null
  const track = (album ? resolveTracks(album.track_ids, index)[0] : undefined) ?? library.tracks[0] ?? null
  return { album, track, hasHistory: false }
}

export function MusicListenNow({
  library,
  index,
  onOpenEntity,
  onPlayEntity,
}: MusicListenNowProps) {
  const t17 = useMusicMobileT()
  const t = useM18MusicT()
  const currentTrack = useAudioPlayerStore((s) => s.currentTrack())
  const currentTimeSec = useAudioPlayerStore((s) => s.currentTimeSec)
  const durationSec = useAudioPlayerStore((s) => s.durationSec)

  const featured = useMemo(
    () => pickFeatured(library, index, currentTrack),
    [currentTrack, index, library],
  )

  const recentAlbums = useMemo(() => {
    return [...library.albums]
      .sort((a, b) => {
        const diff = albumLastPlayed(b, index) - albumLastPlayed(a, index)
        if (diff !== 0) return diff
        return albumPlayCount(b, index) - albumPlayCount(a, index)
      })
      .slice(0, 8)
  }, [index, library.albums])

  const featuredTracks = useMemo(() => {
    if (featured.album) return resolveTracks(featured.album.track_ids, index)
    return featured.track ? [featured.track] : library.tracks
  }, [featured.album, featured.track, index, library.tracks])

  if (!featured.track && library.albums.length === 0) return null

  const coverUrl = featured.album?.cover_url ?? featured.track?.cover_url
  const accentColor = featured.album?.accent_color ?? featured.track?.accent_color
  const heroTitle = featured.album?.name ?? featured.track?.title ?? t('listenNow')
  const heroSubtitle = featured.album
    ? [featured.album.artist, featured.album.year > 0 ? String(featured.album.year) : '']
        .filter(Boolean)
        .join(' · ')
    : [featured.track?.artist, featured.track?.album].filter(Boolean).join(' · ')
  const specLabel = featured.track?.is_hires ? formatAudioSpec(featured.track) : ''

  const playFeatured = (shuffle: boolean) => {
    if (featuredTracks.length === 0) return
    useAudioPlayerStore.getState().playQueue(featuredTracks, 0, shuffle)
  }

  return (
    <section
      data-testid="music-listen-now"
      aria-label={t('listenNow')}
      className="grid grid-cols-1 gap-4 px-4 pb-6 md:grid-cols-2 md:px-8"
    >
      <div
        style={tonalStyle(accentColor)}
        className="music-tonal-hero flex flex-col justify-between gap-4 rounded-[var(--radius-stage)] border border-[var(--line)] p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center"
      >
        <div className="music-cover h-32 w-32 shrink-0 overflow-hidden rounded-[var(--radius-art)] shadow-[var(--shadow-card)] md:h-[168px] md:w-[168px]">
          {coverUrl ? (
            <img src={coverUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <span aria-hidden="true">♫</span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--ink)] opacity-80">
              {featured.hasHistory ? t('continueListening') : t('newlyAdded')}
            </p>
            <h2 className="mt-1 truncate text-[length:var(--text-hero)] font-semibold leading-tight tracking-[-0.02em] text-[var(--ink)]">
              {heroTitle}
            </h2>
            {heroSubtitle && (
              <p className="mt-1 truncate text-sm text-[var(--ink)] opacity-85">{heroSubtitle}</p>
            )}
            {specLabel && (
              <p className="mt-1 font-mono text-[11px] tabular-nums text-[var(--ink)] opacity-75">
                {specLabel}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => playFeatured(false)}
              className="inline-flex h-14 items-center gap-2 rounded-full bg-[var(--accent)] px-6 text-sm font-semibold text-[var(--accent-fg)] shadow-[var(--shadow-card)] transition-transform active:scale-[0.98]"
            >
              <Play className="h-4 w-4 fill-current" />
              {t17('play')}
            </button>
            <button
              type="button"
              aria-label={t17('shuffle')}
              onClick={() => playFeatured(true)}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--bg-surface)]/80 text-[var(--ink)] transition-colors hover:bg-[var(--bg-surface)]"
            >
              <Shuffle className="h-4 w-4" />
            </button>
            {currentTrack && durationSec > 0 && (
              <span className="ml-auto font-mono text-xs tabular-nums text-[var(--ink)] opacity-80">
                {formatClock(currentTimeSec)} / {formatClock(durationSec)}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex min-w-0 flex-col justify-between gap-4 rounded-[var(--radius-stage)] border border-[var(--line)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-card)]">
        <div className="min-w-0">
          <div className="mb-2.5 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--ink-2)]">
              {t('recentlyPlayed')}
            </h3>
          </div>
          <ul role="list" className="flex gap-3 overflow-x-auto pb-1">
            {recentAlbums.map((album) => (
              <li key={album.id} className="w-24 shrink-0">
                <button
                  type="button"
                  aria-label={`${album.name} · ${album.artist}`}
                  onClick={() => onOpenEntity({ kind: 'album', item: album })}
                  className="group flex w-full flex-col text-left"
                >
                  <span
                    style={tonalStyle(album.accent_color)}
                    className="music-cover aspect-square w-full overflow-hidden rounded-[var(--radius-art)] shadow-[var(--shadow-card)] transition-transform duration-[var(--dur-micro)] group-hover:-translate-y-0.5"
                  >
                    {album.cover_url ? (
                      <img src={album.cover_url} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <span aria-hidden="true" className="text-xl">
                        ♫
                      </span>
                    )}
                  </span>
                  <span className="mt-1.5 block truncate text-xs font-medium text-[var(--ink)]">
                    {album.name}
                  </span>
                  <span className="block truncate text-[11px] text-[var(--ink-2)]">
                    {album.artist}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        {library.playlists.length > 0 && (
          <div className="min-w-0 border-t border-[var(--line)] pt-3">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--ink-2)]">
              {t('curatedPlaylists')}
            </h3>
            <ul role="list" className="flex gap-2.5 overflow-x-auto pb-1">
              {library.playlists.slice(0, 6).map((playlist: AudioPlaylistDTO) => (
                <li key={playlist.id} className="shrink-0">
                  <button
                    type="button"
                    aria-label={playlist.name}
                    onClick={() => onPlayEntity({ kind: 'playlist', item: playlist })}
                    className="flex items-center gap-2 rounded-[var(--radius-card)] bg-[var(--bg-well)] pr-3 transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <span
                      style={tonalStyle(playlist.accent_color)}
                      className="music-cover h-10 w-10 shrink-0 overflow-hidden rounded-[var(--radius-card)]"
                    >
                      {playlist.cover_url ? (
                        <img src={playlist.cover_url} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <span aria-hidden="true" className="text-sm">
                          ♫
                        </span>
                      )}
                    </span>
                    <span className="max-w-[120px] truncate text-xs font-medium text-[var(--ink)]">
                      {playlist.name}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}
