import { AtSign, Info, ListEnd, ListPlus, MoreHorizontal, Play, Radio } from 'lucide-react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { Tooltip } from '../../components/ui/Tooltip'
import { useMusicMobileT, type MusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { MusicCoverArt } from './MusicCoverArt'
import { roleBadgeKey } from './musicCreatorActions'
import { formatAudioSpec, formatTrackLength } from './musicFormat'
import { classifyTrackRole } from './musicLibrary'
import { formatCodecRate, playHistoryLabels, useMusicMetaT } from './musicMetaCopy'
import { queueWithFeedback } from './musicQueue'
import { tonalStyle } from './musicTint'

interface MusicTrackRowProps {
  track: AudioTrackDTO
  indexNumber: number
  active: boolean
  playing: boolean
  isMobile: boolean
  onPlay: () => void
  onQuote: () => void
  onOpenActions: () => void
  onAddToPlaylist: () => void
  onInspect: () => void
}

const ACTION_BUTTON =
  'flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'

const META_SEPARATOR = ' · '

function SyncedChip({ devices, t }: { devices: readonly string[]; t: MusicMobileT }) {
  const extra = devices.length > 1 ? ` +${devices.length - 1}` : ''
  return (
    <span
      data-testid="sync-indicator"
      className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--ink-2)]"
    >
      <Radio className="h-3 w-3" aria-hidden="true" />
      {t('synced', { device: devices[0] })}
      {extra}
    </span>
  )
}

/**
 * One scannable row: a single title line and at most two metadata lines.
 * Line 1 — creative-role pill, artist (+ album below `lg`) and the multi-device chip.
 * Line 2 — play history (`play_count`, localized `last_played_at`).
 * Desktop rows expose an always-accessible `@引用` button ahead of the hover-reveal menu.
 */
export function MusicTrackRow({
  track,
  indexNumber,
  active,
  playing,
  isMobile,
  onPlay,
  onQuote,
  onOpenActions,
  onAddToPlaylist,
  onInspect,
}: MusicTrackRowProps) {
  const t = useMusicMobileT()
  const tM18 = useM18MusicT()
  const tMeta = useMusicMetaT()
  const devices = track.synced_devices ?? []
  const spec = track.is_hires ? formatAudioSpec(track) : ''
  const codec = formatCodecRate(track)
  const history = playHistoryLabels(track, tMeta)
  const role = classifyTrackRole(track)
  const genreYear = [track.genre, track.release_year > 0 ? String(track.release_year) : '']
    .filter(Boolean)
    .join(META_SEPARATOR)

  return (
    <li
      data-testid={`track-row-${track.asset_id}`}
      data-active={active ? 'true' : 'false'}
      className={`music-track-row group flex min-h-[68px] items-center gap-2 rounded-2xl px-1.5 transition-colors ${
        active ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
      }`}
    >
      <button
        type="button"
        aria-label={`${active && playing ? t('pause') : t('play')} ${track.title}`}
        aria-current={active ? 'true' : undefined}
        onClick={onPlay}
        className="flex min-h-[68px] min-w-0 flex-1 items-center gap-3 rounded-2xl text-left"
      >
        <span className="hidden w-6 shrink-0 text-right font-mono text-xs tabular-nums text-[var(--ink-3)] md:inline-block">
          {String(indexNumber).padStart(2, '0')}
        </span>
        <span
          style={tonalStyle(track.accent_color)}
          className="music-cover relative h-11 w-11 shrink-0 overflow-hidden rounded-[var(--radius-control-sm)] shadow-[var(--shadow-card)]"
        >
          <MusicCoverArt
            bare
            coverUrl={track.cover_url}
            accentColor={track.accent_color}
            seed={track.asset_id}
            peaks={track.waveform_peaks}
            size="xs"
            playing={active && playing}
          />
          {/* Scrim over artwork is decoration; white glyphs keep contrast on any cover. */}
          <span
            className={`absolute inset-0 flex items-center justify-center bg-black/45 text-white transition-opacity duration-[var(--dur-micro)] ${
              active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
            }`}
          >
            {active ? (
              <span
                className="music-equalizer text-white"
                data-playing={playing ? 'true' : 'false'}
                aria-hidden="true"
              >
                <i />
                <i />
                <i />
              </span>
            ) : (
              <Play className="h-4 w-4 fill-current" />
            )}
          </span>
        </span>

        <span className="min-w-0 flex-1 py-2">
          <span className="block truncate text-[length:var(--text-emph)] font-medium text-[var(--ink)]">
            {track.title}
          </span>
          <span className="mt-0.5 flex min-w-0 items-center gap-x-2 overflow-hidden text-xs text-[var(--ink-2)]">
            <span
              data-testid="track-role-badge"
              className="shrink-0 rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-1.5 py-px text-[10px] font-medium text-[var(--ink-2)]"
            >
              {tM18(roleBadgeKey(role))}
            </span>
            <span className="truncate">
              {track.artist}
              {track.album ? <span className="@min-[700px]:hidden"> · {track.album}</span> : null}
            </span>
            {devices.length > 0 && <SyncedChip devices={devices} t={t} />}
          </span>
          {history.length > 0 && (
            <span
              data-testid="track-meta"
              className="mt-0.5 block truncate text-[11px] tabular-nums text-[var(--ink-3)]"
            >
              {history.join(META_SEPARATOR)}
            </span>
          )}
        </span>
      </button>

      <span className="hidden w-40 shrink-0 flex-col text-xs text-[var(--ink-2)] @min-[700px]:flex">
        <span className="truncate">{track.album || track.album_artist || ''}</span>
        {genreYear && <span className="mt-0.5 truncate text-[11px] text-[var(--ink-3)]">{genreYear}</span>}
      </span>

      {(track.is_hires || codec) && (
        <span className="flex shrink-0 flex-col items-end gap-0.5">
          {track.is_hires && (
            <span className="rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-[var(--signal)]">
              HI-RES
            </span>
          )}
          {spec && (
            <span className="hidden font-mono text-[11px] tabular-nums text-[var(--ink-3)] @min-[600px]:inline">
              {spec}
            </span>
          )}
          {codec && (
            <span className="hidden font-mono text-[11px] tabular-nums text-[var(--ink-3)] @min-[600px]:inline">
              {codec}
            </span>
          )}
        </span>
      )}

      <span className="shrink-0 px-1 font-mono text-xs tabular-nums text-[var(--ink-2)]">
        {formatTrackLength(track.duration_ms)}
      </span>

      {isMobile ? (
        <button
          type="button"
          aria-label={`${t('trackActions')}: ${track.title}`}
          onClick={onOpenActions}
          className={`${ACTION_BUTTON} h-11 w-11`}
        >
          <MoreHorizontal className="h-5 w-5" />
        </button>
      ) : (
        <div className="flex shrink-0 items-center">
          <Tooltip label={tM18('quoteToDoc')}>
            <button
              type="button"
              data-testid={`track-quote-${track.asset_id}`}
              aria-label={`${tM18('quoteToDoc')}: ${track.title}`}
              onClick={onQuote}
              className={ACTION_BUTTON}
            >
              <AtSign className="h-4 w-4" />
            </button>
          </Tooltip>
          <div
            className={`flex shrink-0 items-center transition-opacity focus-within:opacity-100 group-hover:opacity-100 ${
              active ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <Tooltip label={t('addToQueue')}>
              <button
                type="button"
                aria-label={`${t('addToQueue')}: ${track.title}`}
                onClick={() => queueWithFeedback([track], 'end', t)}
                className={ACTION_BUTTON}
              >
                <ListEnd className="h-4 w-4" />
              </button>
            </Tooltip>
            <Tooltip label={t('addToPlaylist')}>
              <button
                type="button"
                aria-label={`${t('addToPlaylist')}: ${track.title}`}
                onClick={onAddToPlaylist}
                className={ACTION_BUTTON}
              >
                <ListPlus className="h-4 w-4" />
              </button>
            </Tooltip>
            <Tooltip label={t('inspect')}>
              <button
                type="button"
                aria-label={`${t('inspect')}: ${track.title}`}
                onClick={onInspect}
                className={ACTION_BUTTON}
              >
                <Info className="h-4 w-4" />
              </button>
            </Tooltip>
          </div>
        </div>
      )}
    </li>
  )
}
