import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AtSign, Pause, Play, Shuffle, Sparkles } from 'lucide-react'
import type { AudioLibraryResponse, AudioPlaylistDTO } from '../../api/endpoints/audio'
import { Tooltip } from '../../components/ui/Tooltip'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { ListenNowScrubber } from './ListenNowScrubber'
import { MusicCoverArt } from './MusicCoverArt'
import {
  formatAudioCueMarkdown,
  insertOrCopyAudioCue,
  roleBadgeKey,
  sendTrackToAgent,
} from './musicCreatorActions'
import { formatAudioSpec, formatClock, formatTrackLength } from './musicFormat'
import {
  classifyTrackRole,
  pickFeaturedAudio,
  resolveTracks,
  sortRecentAlbums,
  type MusicEntity,
  type TrackIndex,
} from './musicLibrary'
import { formatCodecRate, playHistoryLabels, useMusicMetaT } from './musicMetaCopy'
import { tonalStyle } from './musicTint'

interface MusicListenNowProps {
  library: AudioLibraryResponse
  index: TrackIndex
  onOpenEntity: (entity: MusicEntity) => void
  onPlayEntity: (entity: MusicEntity) => void
}

/**
 * Unified Studio Soundstage card: ambient tonal stage, cover art, primary transport + creator
 * cue/Agent actions, integrated 48-point scrubber, and a borderless recent-crate strip below.
 * The play button remains the single `--accent`-filled focal point on `/music`.
 */
export function MusicListenNow({
  library,
  index,
  onOpenEntity,
  onPlayEntity,
}: MusicListenNowProps) {
  const qc = useQueryClient()
  const t17 = useMusicMobileT()
  const t = useM18MusicT()
  const tMeta = useMusicMetaT()
  const currentTrack = useAudioPlayerStore((s) => s.currentTrack())
  const playing = useAudioPlayerStore((s) => s.playing)
  const currentTimeSec = useAudioPlayerStore((s) => s.currentTimeSec)
  const durationSec = useAudioPlayerStore((s) => s.durationSec)
  const togglePlay = useAudioPlayerStore((s) => s.togglePlay)
  const seekTo = useAudioPlayerStore((s) => s.seekTo)

  const featured = useMemo(
    () => pickFeaturedAudio(library, index, currentTrack),
    [currentTrack, index, library],
  )

  const recentAlbums = useMemo(
    () => sortRecentAlbums(library.albums, index, 8),
    [index, library.albums],
  )

  const featuredTracks = useMemo(() => {
    if (featured.album) return resolveTracks(featured.album.track_ids, index)
    return featured.track ? [featured.track] : library.tracks
  }, [featured.album, featured.track, index, library.tracks])

  if (!featured.track && library.albums.length === 0) return null

  const active = featured.track
  const isCurrent = Boolean(active && currentTrack?.asset_id === active.asset_id)
  const coverUrl = featured.album?.cover_url ?? active?.cover_url
  const accentColor = featured.album?.accent_color ?? active?.accent_color
  const heroTitle = featured.album?.name ?? active?.title ?? t('listenNow')
  const heroArtist = featured.album?.artist ?? active?.artist ?? ''
  const heroMeta = [
    heroArtist,
    featured.album && featured.album.year > 0 ? String(featured.album.year) : active?.genre,
    active?.album && !featured.album ? active.album : '',
  ].filter(Boolean)
  const plays = active ? playHistoryLabels(active, tMeta) : []
  const spec = active && active.is_hires ? formatAudioSpec(active) : ''
  const codec = active ? formatCodecRate(active) : ''
  const duration = isCurrent ? durationSec : (active?.duration_ms ?? 0) / 1000
  const elapsed = isCurrent ? currentTimeSec : 0
  const role = active ? classifyTrackRole(active) : null

  const playFeatured = (shuffle = false) => {
    if (featuredTracks.length === 0) return
    useAudioPlayerStore.getState().playQueue(featuredTracks, 0, shuffle)
  }

  const eyebrow = isCurrent
    ? t17('nowPlaying')
    : featured.hasHistory
      ? t('continueListening')
      : t('newlyAdded')

  return (
    <section
      data-testid="music-listen-now"
      aria-label={t('listenNow')}
      className="px-4 pb-3 md:px-8"
    >
      <div
        data-testid="music-soundstage"
        className="music-deck at-sheet overflow-hidden rounded-[var(--radius-stage)] border border-[var(--line)] bg-[var(--bg-surface)] shadow-[var(--shadow-card)]"
      >
        <div style={tonalStyle(accentColor)} className="music-tonal-hero relative p-3 md:p-4">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-16 h-56 w-56 rounded-full opacity-25 blur-3xl"
            style={{ backgroundColor: 'var(--music-accent, var(--accent))' }}
          />

          <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center">
            <MusicCoverArt
              coverUrl={coverUrl}
              accentColor={accentColor}
              seed={active?.asset_id ?? heroTitle}
              peaks={active?.waveform_peaks}
              size="md"
              playing={isCurrent && playing}
              loading="eager"
              className="h-16 w-16 shrink-0 rounded-[10px] shadow-[var(--shadow-card)] sm:h-20 sm:w-20"
            />

            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-2)]">
                  {eyebrow}
                </p>
                {role && (
                  <span
                    data-testid="listen-now-role"
                    className="rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)]/75 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[var(--ink)]"
                  >
                    {t(roleBadgeKey(role))}
                  </span>
                )}
                {active && active.duration_ms > 0 && (
                  <span
                    data-testid="listen-now-duration"
                    className="rounded-full bg-[var(--bg-surface)]/65 px-2 py-0.5 font-mono text-[10px] tabular-nums text-[var(--ink-2)]"
                  >
                    {formatTrackLength(active.duration_ms)}
                  </span>
                )}
                {active?.is_hires && (
                  <span className="rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--signal)]">
                    {t17('hires')}
                  </span>
                )}
              </div>

              <h2 className="truncate text-lg font-semibold leading-tight tracking-[-0.02em] text-[var(--ink)]">
                {heroTitle}
              </h2>
              {heroMeta.length > 0 && (
                <p className="truncate text-sm text-[var(--ink-2)]">{heroMeta.join(' · ')}</p>
              )}

              {(spec || codec || plays.length > 0) && (
                <ul
                  role="list"
                  aria-label={tMeta('trackMeta')}
                  className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--ink-2)]"
                >
                  {spec && <li className="font-mono tabular-nums">{spec}</li>}
                  {codec && <li className="font-mono tabular-nums max-sm:hidden">{codec}</li>}
                  {plays.map((label) => (
                    <li key={label} className="truncate">
                      {label}
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-1 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="listen-now-play"
                  aria-label={
                    isCurrent && playing
                      ? `${t17('pause')} ${heroTitle}`
                      : `${t17('play')} ${heroTitle}`
                  }
                  onClick={() => (isCurrent ? togglePlay() : playFeatured(false))}
                  className="music-deck-key at-ink at-press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] shadow-[var(--shadow-card)] transition-transform active:scale-[0.98]"
                >
                  {isCurrent && playing ? (
                    <Pause className="h-4 w-4 fill-current" />
                  ) : (
                    <Play className="h-4 w-4 fill-current" />
                  )}
                  {isCurrent && playing ? t17('pause') : t17('play')}
                </button>
                <Tooltip label={t17('shuffle')}>
                  <button
                    type="button"
                    aria-label={t17('shuffle')}
                    onClick={() => playFeatured(true)}
                    className="music-deck-key at-press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)]/70 text-[var(--ink)] transition-colors hover:bg-[var(--bg-surface)]"
                  >
                    <Shuffle className="h-4 w-4" />
                  </button>
                </Tooltip>
                {active && (
                  <>
                    <button
                      type="button"
                      data-testid="listen-now-insert-doc"
                      onClick={() =>
                        void insertOrCopyAudioCue(formatAudioCueMarkdown(active), active.title, {
                          qc,
                          t,
                        })
                      }
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)]/80 px-3.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--bg-surface)] active:scale-[0.98]"
                    >
                      <AtSign className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('insertDocCue')}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="listen-now-send-agent"
                      onClick={() => sendTrackToAgent(active, t)}
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)]/80 px-3.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--bg-surface)] active:scale-[0.98]"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t('sendToAgentScore')}</span>
                    </button>
                  </>
                )}
                <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-[var(--ink-2)] max-sm:hidden">
                  {formatClock(elapsed)} / {formatClock(duration)}
                </span>
              </div>
            </div>
          </div>

          <div className="relative mt-4 flex min-w-0 items-center gap-3 border-t border-[var(--line)]/60 pt-3">
            <ListenNowScrubber
              seed={active?.asset_id ?? heroTitle}
              peaks={active?.waveform_peaks ?? []}
              current={elapsed}
              duration={duration}
              playing={isCurrent && playing}
              onSeek={seekTo}
              ariaLabel={`${t17('seek')}: ${heroTitle}`}
            />
            <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--ink-2)] sm:hidden">
              {formatClock(elapsed)} / {formatClock(duration)}
            </span>
          </div>
        </div>

        {(recentAlbums.length > 0 || library.playlists.length > 0) && (
          <div
            data-testid="music-recent-crate"
            className="flex flex-col gap-3 border-t border-[var(--line)] bg-[var(--bg-surface)] px-4 py-3 sm:flex-row sm:items-start md:px-6"
          >
            {recentAlbums.length > 0 && (
              <div className="min-w-0 flex-1">
                <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-2)]">
                  {t('recentCrate')}
                </h3>
                <ul role="list" className="flex gap-3 overflow-x-auto pb-0.5">
                  {recentAlbums.map((album) => (
                    <li key={album.id} className="w-20 shrink-0 sm:w-22">
                      <button
                        type="button"
                        aria-label={`${album.name} · ${album.artist}`}
                        onClick={() => onOpenEntity({ kind: 'album', item: album })}
                        className="group flex w-full flex-col text-left"
                      >
                        <MusicCoverArt
                          coverUrl={album.cover_url}
                          accentColor={album.accent_color}
                          seed={album.id}
                          size="sm"
                          className="aspect-square w-full rounded-[var(--radius-art)] shadow-[var(--shadow-card)] transition-transform duration-[var(--dur-micro)] group-hover:-translate-y-0.5"
                        />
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
            )}

            {library.playlists.length > 0 && (
              <div className="min-w-0 shrink-0 border-t border-[var(--line)] pt-3 sm:w-56 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
                <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-2)]">
                  {t('curatedPlaylists')}
                </h3>
                <ul
                  role="list"
                  className="flex gap-2 overflow-x-auto pb-0.5 sm:flex-col sm:overflow-visible"
                >
                  {library.playlists.slice(0, 4).map((playlist: AudioPlaylistDTO) => (
                    <li key={playlist.id} className="shrink-0 sm:w-full">
                      <button
                        type="button"
                        aria-label={playlist.name}
                        onClick={() => onPlayEntity({ kind: 'playlist', item: playlist })}
                        className="flex w-full items-center gap-2 rounded-[var(--radius-control-sm)] px-1.5 py-1 transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        <MusicCoverArt
                          coverUrl={playlist.cover_url}
                          accentColor={playlist.accent_color}
                          seed={playlist.id}
                          size="xs"
                          className="h-8 w-8 shrink-0 rounded-[var(--radius-control-sm)]"
                        />
                        <span className="max-w-[120px] truncate text-xs font-medium text-[var(--ink)] sm:max-w-none">
                          {playlist.name}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
