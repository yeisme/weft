import { Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, X } from 'lucide-react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useAudioPlayerStore, type PlaybackSpeed } from '../../state/audioPlayerStore'
import { AudioSpectrumCanvas } from './AudioSpectrumCanvas'
import { formatClock } from './musicFormat'
import { VinylDiscArtwork } from './VinylDiscArtwork'
import { WavyAudioScrubber } from './WavyAudioScrubber'

const SPEEDS: readonly PlaybackSpeed[] = [0.75, 1, 1.25, 1.5, 2]

function ControlButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string
  pressed?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors active:scale-95 ${
        pressed ? 'bg-[var(--bg-active)] text-[var(--ink)]' : 'text-[var(--ink)] hover:bg-[var(--bg-hover)]'
      }`}
    >
      {children}
    </button>
  )
}

/** A-B loop creator: one button walks idle → A set → A-B active → cleared (the store owns the cycle). */
function AbLoopBar() {
  const t = useMusicMobileT()
  const loopA = useAudioPlayerStore((state) => state.loopA)
  const loopB = useAudioPlayerStore((state) => state.loopB)
  const setLoopPoint = useAudioPlayerStore((state) => state.setLoopPoint)
  const clearLoop = useAudioPlayerStore((state) => state.clearLoop)

  const armed = loopA !== null && loopB === null
  const active = loopA !== null && loopB !== null
  const status = active
    ? t('loopRange', { a: formatClock(loopA), b: formatClock(loopB) })
    : armed
      ? t('loopArmed', { a: formatClock(loopA) })
      : t('loopIdle')

  return (
    <div
      role="group"
      aria-label={t('loop')}
      data-testid="ab-loop-bar"
      data-loop-state={active ? 'active' : armed ? 'armed' : 'idle'}
      className="flex items-center gap-2 rounded-2xl border border-[var(--line-strong)] bg-[var(--bg-surface)]/60 px-3 py-2"
    >
      <Repeat className="h-4 w-4 shrink-0 text-[var(--ink)]" aria-hidden="true" />
      <p className="min-w-0 flex-1 truncate text-left text-xs text-[var(--ink)]">{status}</p>
      {armed && (
        <button
          type="button"
          aria-label={t('loopClear')}
          onClick={clearLoop}
          className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--bg-hover)]"
        >
          <X className="h-4 w-4" />
        </button>
      )}
      <button
        type="button"
        data-testid="ab-loop-toggle"
        onClick={active ? clearLoop : setLoopPoint}
        className="h-8 shrink-0 rounded-full bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-fg)]"
      >
        {active ? t('loopClear') : armed ? t('loopSetB') : t('loopSetA')}
      </button>
    </div>
  )
}

export function NowPlayingPlayerView({
  track,
  vinylMode = false,
}: {
  track: AudioTrackDTO
  vinylMode?: boolean
}) {
  const t = useMusicMobileT()
  const current = useAudioPlayerStore((state) => state.currentTimeSec)
  const duration = useAudioPlayerStore((state) => state.durationSec)
  const playing = useAudioPlayerStore((state) => state.playing)
  const speed = useAudioPlayerStore((state) => state.playbackRate)
  const shuffle = useAudioPlayerStore((state) => state.shuffle)
  const repeat = useAudioPlayerStore((state) => state.repeat)
  const loopA = useAudioPlayerStore((state) => state.loopA)
  const loopB = useAudioPlayerStore((state) => state.loopB)
  const { seekTo, togglePlay, prev, next, toggleShuffle, cycleRepeat, setPlaybackRate } =
    useAudioPlayerStore.getState()

  const repeatLabel =
    repeat === 'one' ? t('repeatOne') : repeat === 'all' ? t('repeatAll') : t('repeatOff')

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-6 pb-6 text-center">
      {vinylMode ? (
        <VinylDiscArtwork track={track} playing={playing} />
      ) : (
        <div
          data-testid="now-playing-artwork"
          className="music-cover aspect-square w-[min(74vw,21rem)] shrink-0 rounded-[28px] shadow-[var(--shadow-float)]"
        >
          {track.cover_url ? (
            <img src={track.cover_url} alt="" className="h-full w-full object-cover" />
          ) : (
            <span aria-hidden="true">♫</span>
          )}
        </div>
      )}

      <div className="w-full min-w-0">
        <h2 className="truncate text-2xl font-semibold tracking-tight text-[var(--ink)]">
          {track.title}
        </h2>
        <p className="mt-1 truncate text-sm text-[var(--ink-2)]">
          {track.artist}
          {track.album ? ` · ${track.album}` : ''}
        </p>
      </div>

      <AudioSpectrumCanvas
        playing={playing}
        currentTimeSec={current}
        durationSec={duration}
        waveformPeaks={track.waveform_peaks ?? []}
      />

      <div className="w-full">
        <WavyAudioScrubber
          current={current}
          duration={duration}
          playing={playing}
          loop={loopA !== null && loopB !== null ? { a: loopA, b: loopB } : null}
          onSeek={seekTo}
          ariaLabel={t('seek')}
        />
        <div className="mt-1 flex justify-between font-mono text-[11px] tabular-nums text-[var(--ink-2)]">
          <span>{formatClock(current)}</span>
          <span>{formatClock(duration)}</span>
        </div>
      </div>

      <div className="flex w-full items-center justify-between">
        <ControlButton label={t('shuffleToggle')} pressed={shuffle} onClick={toggleShuffle}>
          <Shuffle className="h-5 w-5" />
        </ControlButton>
        <ControlButton label={t('previous')} onClick={prev}>
          <SkipBack className="h-6 w-6 fill-current" />
        </ControlButton>
        <button
          type="button"
          data-testid="now-playing-toggle"
          aria-label={playing ? t('pause') : t('play')}
          onClick={togglePlay}
          className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-[var(--shadow-float)] transition-transform active:scale-95"
        >
          {playing ? (
            <Pause className="h-7 w-7 fill-current" />
          ) : (
            <Play className="ml-1 h-7 w-7 fill-current" />
          )}
        </button>
        <ControlButton label={t('next')} onClick={() => next()}>
          <SkipForward className="h-6 w-6 fill-current" />
        </ControlButton>
        <ControlButton label={repeatLabel} pressed={repeat !== 'off'} onClick={cycleRepeat}>
          {repeat === 'one' ? <Repeat1 className="h-5 w-5" /> : <Repeat className="h-5 w-5" />}
        </ControlButton>
      </div>

      <div className="flex w-full flex-col items-center gap-3">
        <div className="flex max-w-full items-center gap-2 overflow-x-auto">
          <span className="shrink-0 text-xs text-[var(--ink-2)]">{t('speed')}</span>
          <SegmentedPill
            size="xs"
            ariaLabel={t('speed')}
            value={String(speed)}
            onChange={(value) => {
              const match = SPEEDS.find((candidate) => String(candidate) === value)
              if (match) setPlaybackRate(match)
            }}
            options={SPEEDS.map((value) => ({
              value: String(value),
              label: `${value}x`,
              testId: `speed-${value}`,
            }))}
          />
        </div>
        <AbLoopBar />
      </div>
    </div>
  )
}
