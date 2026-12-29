import type { ReactNode } from 'react'
import { ChevronDown, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, SlidersHorizontal } from 'lucide-react'
import type { AudioTrackDTO } from '../../api/endpoints/audio'
import { Choice } from '../../components/page/PageBar'
import { SetRow } from '../../components/page/Part'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'
import { useMusicMobileT } from '../../i18n/m17MusicMobileCopy'
import { useAudioPlayerStore, type PlaybackSpeed } from '../../state/audioPlayerStore'
import { ABLoopControl } from './ABLoopControl'
import { AudioEqSelector, useEqName } from './AudioEqSelector'
import { AudioSpectrumCanvas } from './AudioSpectrumCanvas'
import { formatClock, largeCover } from './musicFormat'
import { PlayerVolume } from './PlayerVolume'
import { useMusicName } from './trackWords'
import { VinylDiscArtwork } from './VinylDiscArtwork'
import { WavyAudioScrubber } from './WavyAudioScrubber'

const SPEEDS: readonly PlaybackSpeed[] = [0.75, 1, 1.25, 1.5, 2]

function ControlButton({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip label={label}>
      <button type="button" className="weft-player-key" aria-label={label} aria-pressed={pressed} onClick={onClick}>{children}</button>
    </Tooltip>
  )
}

/** The song itself: its cover on one side, on the other its name, where it stands, and how it plays. */
export function NowPlayingPlayerView({ track, vinylMode = false }: { track: AudioTrackDTO; vinylMode?: boolean }) {
  const zh = useI18n().locale === 'zh-CN'
  const t = useMusicMobileT()
  const named = useMusicName()
  const current = useAudioPlayerStore((state) => state.currentTimeSec)
  const duration = useAudioPlayerStore((state) => state.durationSec)
  const playing = useAudioPlayerStore((state) => state.playing)
  const speed = useAudioPlayerStore((state) => state.playbackRate)
  const eqName = useEqName()
  const shuffle = useAudioPlayerStore((state) => state.shuffle)
  const repeat = useAudioPlayerStore((state) => state.repeat)
  const loopA = useAudioPlayerStore((state) => state.loopA)
  const loopB = useAudioPlayerStore((state) => state.loopB)
  const { seekTo, togglePlay, prev, next, toggleShuffle, cycleRepeat, setPlaybackRate } = useAudioPlayerStore.getState()
  const repeatLabel = repeat === 'one' ? t('repeatOne') : repeat === 'all' ? t('repeatAll') : t('repeatOff')

  return (
    <div className="weft-player">
      <div className="weft-player-cover">
        {vinylMode ? <VinylDiscArtwork track={track} playing={playing} /> : (
          <div data-testid="now-playing-artwork" className="music-cover">{track.cover_url ? <img src={largeCover(track.cover_url)} alt="" className="h-full w-full object-cover" /> : <span aria-hidden="true">♫</span>}</div>
        )}
      </div>
      <div className="weft-player-side">
        <header>
          <h2>{track.title}</h2>
          <p>{[named(track.artist), track.album && named(track.album)].filter(Boolean).join(' · ')}</p>
        </header>
        <AudioSpectrumCanvas playing={playing} currentTimeSec={current} durationSec={duration} waveformPeaks={track.waveform_peaks ?? []} />
        <div>
          <WavyAudioScrubber current={current} duration={duration} playing={playing} loop={loopA !== null && loopB !== null ? { a: loopA, b: loopB } : null} onSeek={seekTo} ariaLabel={t('seek')} />
          <p className="weft-player-clock"><span>{formatClock(current)}</span><span>{formatClock(duration)}</span></p>
        </div>
        <div className="weft-player-keys">
          <ControlButton label={t('shuffleToggle')} pressed={shuffle} onClick={toggleShuffle}><Shuffle size={19} /></ControlButton>
          <ControlButton label={t('previous')} onClick={prev}><SkipBack size={23} fill="currentColor" /></ControlButton>
          <Tooltip label={playing ? t('pause') : t('play')}>
            <button type="button" data-testid="now-playing-toggle" aria-label={playing ? t('pause') : t('play')} onClick={togglePlay} className="weft-player-go">
              {playing ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" className="ml-0.5" />}
            </button>
          </Tooltip>
          <ControlButton label={t('next')} onClick={() => next()}><SkipForward size={23} fill="currentColor" /></ControlButton>
          <ControlButton label={repeatLabel} pressed={repeat !== 'off'} onClick={cycleRepeat}>{repeat === 'one' ? <Repeat1 size={19} /> : <Repeat size={19} />}</ControlButton>
        </div>
        <div className="weft-player-rows">
          <PlayerVolume target="desktop" />
          <details className="weft-player-settings">
            <summary data-testid="playback-settings">
              <SlidersHorizontal size={15} aria-hidden="true" />
              <span className="sr-only">{zh ? '播放设置' : 'Playback settings'}</span>
              <span>{speed}× · {eqName} · {loopA === null ? 'A–B' : `${formatClock(loopA)}–${loopB === null ? 'B' : formatClock(loopB)}`}</span>
              <ChevronDown size={15} aria-hidden="true" />
            </summary>
            <SetRow name={t('speed')}>
              <Choice label={t('speed')} value={String(speed)} onChange={(value) => {
                const match = SPEEDS.find((one) => String(one) === value)
                if (match) setPlaybackRate(match)
              }} options={SPEEDS.map((value) => ({ value: String(value), label: `${value}×`, testId: `speed-${value}` }))} />
            </SetRow>
            <SetRow name={zh ? '音色' : 'Sound'} testId="audio-eq-selector"><AudioEqSelector /></SetRow>
            <ABLoopControl />
          </details>
        </div>
      </div>
    </div>
  )
}
