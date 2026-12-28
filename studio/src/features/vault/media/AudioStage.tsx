import { useEffect, useRef, useState } from 'react'
import { FastForward, Pause, Play, Rewind, X } from 'lucide-react'
import { useI18n } from '../../../i18n'
import { SpeedPicker } from '../look/SpeedPicker'
import { formatTimeSeconds } from './mediaKind'
import '../look/look.css'

const BAR_COUNT = 96

function generateFallbackPeaks(seed: string): number[] {
  let hash = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return Array.from({ length: BAR_COUNT }, (_, idx) => {
    const wave = Math.sin(idx * 0.22 + (hash & 7)) * 0.3 + 0.55
    const mod = ((Math.imul(hash + idx * 31, 2654435761) >>> 24) / 255) * 0.35
    return Math.max(0.12, Math.min(0.95, wave * 0.7 + mod))
  })
}

interface AudioStageProps {
  src: string
  onError?: () => void
  title: string
  durationMs?: number
}

/** Sound as its waveform: a press on it goes there, and a part of it can be played over and over. */
export function AudioStage({ onError, src, title, durationMs }: AudioStageProps) {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const audioRef = useRef<HTMLAudioElement>(null)

  const [peaks, setPeaks] = useState<number[]>(() => generateFallbackPeaks(src))
  const [channels, setChannels] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(durationMs ? durationMs / 1000 : 0)
  const [speed, setSpeed] = useState<number>(1)
  const [loopA, setLoopA] = useState<number | null>(null)
  const [loopB, setLoopB] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined
    if (!AudioCtx) return

    const controller = new AbortController()
    void fetch(src, { signal: controller.signal, credentials: 'same-origin' })
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error('Audio fetch failed'))))
      .then(async (buf) => {
        const ctx = new AudioCtx()
        try {
          const decoded = await ctx.decodeAudioData(buf.slice(0))
          if (cancelled) return
          const channelData = decoded.getChannelData(0)
          const blockSize = Math.max(1, Math.floor(channelData.length / BAR_COUNT))
          const nextPeaks: number[] = []
          for (let i = 0; i < BAR_COUNT; i += 1) {
            let max = 0
            const start = i * blockSize
            const end = Math.min(channelData.length, start + blockSize)
            for (let j = start; j < end; j += 1) {
              const abs = Math.abs(channelData[j])
              if (abs > max) max = abs
            }
            nextPeaks.push(Math.max(0.08, Math.min(1, max)))
          }
          setPeaks(nextPeaks)
          setChannels(decoded.numberOfChannels)
          if (decoded.duration > 0) setDuration(decoded.duration)
        } finally {
          void ctx.close().catch(() => undefined)
        }
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [src])

  const handleTogglePlay = () => {
    const el = audioRef.current
    if (!el) return
    if (el.paused) void el.play()
    else el.pause()
  }

  const seek = (to: number) => {
    const el = audioRef.current
    if (!el || duration <= 0) return
    el.currentTime = Math.max(0, Math.min(duration, to))
    setCurrentTime(el.currentTime)
  }
  const at = (seconds: number | null) => (seconds !== null && duration > 0 ? (seconds / duration) * 100 : 0)
  const heard = at(currentTime) / 100

  return (
    <div data-testid="media-stage-audio" className="weft-look-player">
      <div className="weft-look-player-body">
        <div className="weft-look-sound">
          <div className="weft-look-wave" data-testid="audio-waveform" onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); seek(((e.clientX - box.left) / box.width) * duration) }}>
            {loopA !== null && <i style={{ left: `${at(loopA)}%`, right: `${100 - (loopB !== null && loopB > loopA ? at(loopB) : 100)}%` }} />}
            <svg viewBox={`0 0 ${BAR_COUNT * 4 - 1.6} 100`} preserveAspectRatio="none" aria-hidden="true">
              {peaks.map((peak, i) => <rect key={i} data-heard={(i + 0.5) / BAR_COUNT <= heard || undefined} x={i * 4} y={50 - peak * 48} width="2.4" height={Math.max(2, peak * 96)} rx="1.2" />)}
            </svg>
          </div>
          <div className="weft-look-times"><span>{formatTimeSeconds(currentTime)}</span><span>{[channels === 1 ? (zh ? '单声道' : 'Mono') : channels === 2 ? (zh ? '立体声' : 'Stereo') : '', formatTimeSeconds(duration)].filter(Boolean).join(' · ')}</span></div>
          <div className="weft-look-transport">
            <button type="button" className="weft-icon-btn" aria-label={zh ? '后退 5 秒' : 'Back 5 seconds'} title={zh ? '后退 5 秒' : 'Back 5 seconds'} onClick={() => seek(currentTime - 5)}><Rewind size={18} strokeWidth={1.7} /></button>
            <button type="button" className="weft-look-play" data-testid="audio-play-toggle" aria-pressed={playing} aria-label={playing ? (zh ? '暂停' : 'Pause') : zh ? '播放' : 'Play'} onClick={handleTogglePlay}>{playing ? <Pause size={22} className="fill-current" /> : <Play size={22} className="translate-x-0.5 fill-current" />}</button>
            <button type="button" className="weft-icon-btn" aria-label={zh ? '前进 5 秒' : 'Forward 5 seconds'} title={zh ? '前进 5 秒' : 'Forward 5 seconds'} onClick={() => seek(currentTime + 5)}><FastForward size={18} strokeWidth={1.7} /></button>
          </div>
        </div>
      </div>
      <audio
        ref={audioRef}
        src={src}
        aria-label={title}
        onError={onError}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration
          if (Number.isFinite(d) && d > 0) setDuration(d)
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget
          if (loopA !== null && loopB !== null && loopB > loopA && el.currentTime >= loopB) el.currentTime = loopA
          setCurrentTime(el.currentTime)
        }}
      />
      <div className="weft-look-tools" role="group" aria-label={zh ? '播放' : 'Playback'}>
        <SpeedPicker value={speed} testId="audio-speed" onChange={(next) => { setSpeed(next); if (audioRef.current) audioRef.current.playbackRate = next }} />
        <button type="button" className="weft-tool" data-testid="audio-ab-set-a" aria-pressed={loopA !== null} onClick={() => { setLoopA(currentTime); if (loopB !== null && loopB <= currentTime) setLoopB(null) }}><span>{zh ? '循环起点' : 'Loop from'}{loopA !== null ? ` ${formatTimeSeconds(loopA)}` : ''}</span></button>
        <button type="button" className="weft-tool" data-testid="audio-ab-set-b" aria-pressed={loopB !== null} onClick={() => setLoopB(currentTime)}><span>{zh ? '循环终点' : 'to'}{loopB !== null ? ` ${formatTimeSeconds(loopB)}` : ''}</span></button>
        {(loopA !== null || loopB !== null) && <button type="button" className="weft-icon-btn" data-testid="audio-ab-clear" aria-label={t('lightbox.abLoopClear')} title={t('lightbox.abLoopClear')} onClick={() => { setLoopA(null); setLoopB(null) }}><X size={15} /></button>}
      </div>
    </div>
  )
}
