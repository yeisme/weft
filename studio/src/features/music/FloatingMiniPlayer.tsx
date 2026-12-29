import { useContext, useState } from 'react'
import { UNSAFE_LocationContext } from 'react-router-dom'
import { Captions, ListMusic, Mic2, Music2, Pause, Play, SkipForward, X, type LucideIcon } from 'lucide-react'
import { Tooltip } from '../../components/ui/Tooltip'
import { useDockStack } from '../../components/ui/useDockStack'
import { useI18n } from '../../i18n'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import {
  MiniLyricsPill,
  loadMiniLyricsEnabled,
  saveMiniLyricsEnabled,
} from './MiniLyricsPill'
import { MiniPlayerVolume } from './MiniPlayerVolume'
import { clamp01 } from './musicFormat'
import { useMusicName } from './trackWords'
import { tonalStyle } from './musicTint'
import { SleepTimerMenu } from './SleepTimerMenu'

interface FloatingMiniPlayerProps {
  /**
   * The mini-player is anchored to the bottom of the stage, exactly where the FloatingAgentBar lives.
   * When the bar is mounted the capsule lifts above it instead of covering it.
   */
  liftForAgentBar?: boolean
  /** Anchor at bottom-left on desktop routes with bottom-right canvas chrome (e.g. /tasks). */
  anchorLeft?: boolean
}

function CircleButton({
  label,
  Icon,
  onClick,
  className = '',
}: {
  label: string
  Icon: LucideIcon
  onClick: () => void
  className?: string
}) {
  return (
    <Tooltip label={label}>
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] active:scale-95 md:h-9 md:w-9 ${className}`}
      >
        <Icon className="h-[18px] w-[18px]" />
      </button>
    </Tooltip>
  )
}

/**
 * Persistent Sosu-style capsule. Stacking: z-[55] keeps it under every Modal (z-[75]), the
 * NowPlayingSheet (z-[72]) and the ToastViewport (z-[85]), but above the page and mobile nav (z-[50]).
 */
export function FloatingMiniPlayer({ liftForAgentBar = false, anchorLeft = false }: FloatingMiniPlayerProps) {
  const { t: tCommon } = useI18n()
  const t = useMusicMobileT()
  const named = useMusicName()
  const tM18 = useM18MusicT()
  const track = useAudioPlayerStore((state) => state.currentTrack())
  const playing = useAudioPlayerStore((state) => state.playing)
  const currentTime = useAudioPlayerStore((state) => state.currentTimeSec)
  const duration = useAudioPlayerStore((state) => state.durationSec)
  const sheetOpen = useAudioPlayerStore((state) => state.sheetOpen)
  const togglePlay = useAudioPlayerStore((state) => state.togglePlay)
  const next = useAudioPlayerStore((state) => state.next)
  const openSheet = useAudioPlayerStore((state) => state.openSheet)
  const stopAndClear = useAudioPlayerStore((state) => state.stopAndClear)
  const [miniLyrics, setMiniLyrics] = useState(loadMiniLyricsEnabled)
  const dock = useDockStack({ floatingAgentVisible: liftForAgentBar })

  const locCtx = useContext(UNSAFE_LocationContext)
  const onMusicPage = Boolean(locCtx?.location?.pathname?.startsWith('/music'))

  // The full-screen sheet owns the controls while it is open.
  if (!track || sheetOpen) return null

  const progress = duration > 0 ? clamp01(currentTime / duration) : 0
  const by = [named(track.artist), track.synced_devices?.[0]].filter(Boolean).join(' · ')
  const hasLyrics = Boolean(track.lyrics_lrc?.trim())
  const toggleMiniLyrics = () => {
    const nextVal = !miniLyrics
    setMiniLyrics(nextVal)
    saveMiniLyricsEnabled(nextVal)
  }

  // Both desktop anchors use 504px with tight gaps so all 8 action buttons (including × close)
  // fit comfortably inside the capsule alongside a 100px+ track title floor without overflowing.
  const desktopAnchorClass = anchorLeft
    ? 'md:inset-x-auto md:left-4 md:right-auto md:mx-0 md:w-[504px] md:gap-0.5'
    : 'md:inset-x-auto md:right-4 md:mx-0 md:w-[504px] md:gap-0.5'

  // `useDockStack` owns every bottom offset. Safe-area-inset-bottom is already reserved by the
  // shell's own padding (`pb-[calc(var(--mobile-nav-h)+env(safe-area-inset-bottom))]`), so the
  // capsule must NOT add a second inset here — it would float above the home indicator.

  if (dock.miniPlayer.island || (onMusicPage && liftForAgentBar)) {
    return (
      <Tooltip label={t('nowPlaying')}>
        <button
          type="button"
          data-testid="floating-mini-player"
          aria-label={t('nowPlaying')}
          onClick={() => openSheet('player')}
          style={tonalStyle(track.accent_color)}
          className={`music-mini-player weft-dynamic-pill absolute ${anchorLeft ? 'left-4' : 'right-4'} flex h-[52px] w-[52px] items-center justify-center rounded-full border border-[var(--line-strong)] p-1 shadow-[var(--shadow-float)] ${dock.miniPlayer.className}`}
        >
          <span className="music-artwork-disc h-full w-full overflow-hidden rounded-full">
            {track.cover_url ? (
              <img src={track.cover_url} alt="" className="h-full w-full object-cover" />
            ) : (
              <span aria-hidden="true" className="music-cover h-full w-full">
                <Music2 className="h-5 w-5" />
              </span>
            )}
          </span>
        </button>
      </Tooltip>
    )
  }

  return (
    <div
      data-testid="floating-mini-player"
      role="region"
      aria-label={t('nowPlaying')}
      style={tonalStyle(track.accent_color)}
      className={`music-mini-player weft-dynamic-pill absolute inset-x-2 mx-auto flex max-w-xl items-center gap-2 rounded-full border border-[var(--line-strong)] p-1.5 pr-2 shadow-[var(--shadow-float)] backdrop-blur-xl max-[344px]:inset-x-1 max-[344px]:px-0.5 ${desktopAnchorClass} ${dock.miniPlayer.className}`}
    >
      {miniLyrics && hasLyrics && <MiniLyricsPill rawLyrics={track.lyrics_lrc} />}

      <Tooltip label={t('nowPlaying')}>
        <button
          type="button"
          aria-label={t('nowPlaying')}
          onClick={() => openSheet('player')}
          className="relative h-[52px] w-[52px] shrink-0 rounded-full max-[344px]:size-11"
        >
          <svg
            viewBox="0 0 52 52"
            role="progressbar"
            aria-label={t('seek')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            className="absolute inset-0 -rotate-90"
          >
            <circle cx="26" cy="26" r="24" fill="none" stroke="var(--line-strong)" strokeWidth="2.5" />
            <circle
              data-testid="mini-player-ring"
              cx="26"
              cy="26"
              r="24"
              fill="none"
              stroke="var(--ink)"
              strokeWidth="2.5"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={`${(progress * 100).toFixed(2)} 100`}
            />
          </svg>
          <span className="music-artwork-disc absolute inset-[5px] overflow-hidden rounded-full">
            {track.cover_url ? (
              <img src={track.cover_url} alt="" className="h-full w-full object-cover" />
            ) : (
              <span aria-hidden="true" className="music-cover h-full w-full">
                <Music2 className="h-5 w-5" />
              </span>
            )}
          </span>
        </button>
      </Tooltip>

      <button
        type="button"
        data-testid="mini-player-track"
        onClick={() => openSheet('player')}
        className="flex min-h-11 min-w-[100px] max-md:!min-w-11 flex-1 flex-col justify-center text-left md:min-h-0"
      >
        <span data-testid="mini-player-track-title" className="block truncate text-[13px] font-semibold text-[var(--ink)]">
          {track.title}
        </span>
        <span data-testid="mini-player-track-artist" className="block truncate text-xs text-[var(--ink-2)]">
          {by}
        </span>
      </button>

      <MiniPlayerVolume />
      <SleepTimerMenu />

      {hasLyrics && (
        <Tooltip label={miniLyrics ? tM18('miniLyricsHide') : tM18('miniLyricsShow')}>
          <button
            type="button"
            data-testid="mini-lyrics-toggle"
            aria-label={miniLyrics ? tM18('miniLyricsHide') : tM18('miniLyricsShow')}
            aria-pressed={miniLyrics}
            onClick={toggleMiniLyrics}
            className={`hidden h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)] md:flex ${
              miniLyrics ? 'bg-[var(--bg-active)] text-[var(--ink)]' : 'text-[var(--ink)]'
            }`}
          >
            <Captions className="h-[18px] w-[18px]" />
          </button>
        </Tooltip>
      )}

      <CircleButton label={t('queue')} Icon={ListMusic} onClick={() => openSheet('queue')} />
      {hasLyrics && (
        <CircleButton
          label={t('lyrics')}
          Icon={Mic2}
          onClick={() => openSheet('lyrics')}
          className="max-md:hidden"
        />
      )}
      <Tooltip label={playing ? t('pause') : t('play')}>
        <button
          type="button"
          aria-label={playing ? t('pause') : t('play')}
          onClick={togglePlay}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] transition-transform active:scale-95 md:h-10 md:w-10"
        >
          {playing ? (
            <Pause className="h-[18px] w-[18px] fill-current" />
          ) : (
            <Play className="ml-0.5 h-[18px] w-[18px] fill-current" />
          )}
        </button>
      </Tooltip>
      <CircleButton label={t('next')} Icon={SkipForward} onClick={() => next()} />
      <Tooltip label={tCommon('common.close')}>
        <button
          type="button"
          data-testid="mini-player-close"
          aria-label={tCommon('common.close')}
          onClick={stopAndClear}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full md:h-8 md:w-8 text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] active:scale-95 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </Tooltip>
    </div>
  )
}
