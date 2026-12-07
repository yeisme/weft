import { useEffect, useRef, useState } from 'react'
import { Pause, Play, Repeat, Volume2 } from 'lucide-react'
import { useI18n } from '../../../i18n'
import { formatTimeSeconds } from './mediaKind'

const SPEEDS = [0.5, 1, 1.5, 2] as const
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
  title: string
  mime?: string
  durationMs?: number
}

export function AudioStage({ src, title, mime, durationMs }: AudioStageProps) {
  const { t } = useI18n()
  const audioRef = useRef<HTMLAudioElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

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
        ? (window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext)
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
      .catch(() => {
        // Keep graceful fallback peaks when audio decoding is unavailable (e.g. jsdom).
      })

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [src])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const width = canvas.width
    const height = canvas.height
    ctx.clearRect(0, 0, width, height)

    const progress = duration > 0 ? currentTime / duration : 0
    const aPct = loopA !== null && duration > 0 ? loopA / duration : null
    const bPct = loopB !== null && duration > 0 ? loopB / duration : null

    if (aPct !== null && bPct !== null && bPct > aPct) {
      ctx.fillStyle = 'rgba(226, 177, 102, 0.14)'
      ctx.fillRect(aPct * width, 0, (bPct - aPct) * width, height)
    }

    const barWidth = width / peaks.length
    peaks.forEach((amp, idx) => {
      const pct = idx / peaks.length
      const barH = Math.max(8, amp * (height - 16))
      const x = idx * barWidth + 1
      const y = (height - barH) / 2
      ctx.fillStyle = pct <= progress ? '#e2b166' : 'rgba(154, 156, 166, 0.35)'
      ctx.fillRect(x, y, Math.max(2, barWidth - 2.5), barH)
    })
  }, [currentTime, duration, loopA, loopB, peaks])

  const handleTogglePlay = () => {
    const el = audioRef.current
    if (!el) return
    if (el.paused) {
      void el.play()
    } else {
      el.pause()
    }
  }

  const handleSeekClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    const el = audioRef.current
    if (!canvas || !el || duration <= 0) return
    const rect = canvas.getBoundingClientRect()
    const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    el.currentTime = pct * duration
    setCurrentTime(el.currentTime)
  }

  return (
    <div
      data-testid="media-stage-audio"
      className="flex h-full w-full flex-col items-center justify-center bg-[var(--bg-canvas)] px-8 py-12"
    >
      <div className="weft-card w-full max-w-2xl space-y-5 rounded-3xl p-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--pal-teal-bg)] text-[var(--pal-teal)]">
              <Volume2 className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-[var(--text-primary)]">
                {title}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[var(--text-muted)]">
                <span>{mime || 'audio/*'}</span>
                {channels && <span>· {channels}ch</span>}
                <span>
                  · {formatTimeSeconds(currentTime)} / {formatTimeSeconds(duration)}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            data-testid="audio-play-toggle"
            onClick={handleTogglePlay}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] shadow-md transition-transform hover:scale-105 cursor-pointer"
          >
            {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5 translate-x-0.5" />}
          </button>
        </div>

        <canvas
          ref={canvasRef}
          width={640}
          height={120}
          data-testid="audio-waveform-canvas"
          onClick={handleSeekClick}
          className="h-28 w-full cursor-pointer rounded-2xl bg-[var(--bg-well)]"
        />

        <audio
          ref={audioRef}
          src={src}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration
            if (Number.isFinite(d) && d > 0) setDuration(d)
          }}
          onTimeUpdate={(e) => {
            const ct = e.currentTarget.currentTime
            if (loopA !== null && loopB !== null && loopB > loopA && ct >= loopB) {
              e.currentTarget.currentTime = loopA
              setCurrentTime(loopA)
              return
            }
            setCurrentTime(ct)
          }}
        />

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1 rounded-full bg-[var(--bg-well)] p-0.5">
            {SPEEDS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => {
                  setSpeed(sp)
                  if (audioRef.current) audioRef.current.playbackRate = sp
                }}
                className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] cursor-pointer ${
                  speed === sp
                    ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {sp}x
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="audio-ab-set-a"
              onClick={() => setLoopA(currentTime)}
              className={`rounded-full px-2.5 py-1 text-[10px] font-medium cursor-pointer ${
                loopA !== null
                  ? 'bg-[var(--amber-bg)] text-[var(--amber)]'
                  : 'bg-[var(--bg-well)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t('lightbox.abLoopSetA')}
              {loopA !== null ? ` (${formatTimeSeconds(loopA)})` : ''}
            </button>
            <button
              type="button"
              data-testid="audio-ab-set-b"
              onClick={() => setLoopB(currentTime)}
              className={`rounded-full px-2.5 py-1 text-[10px] font-medium cursor-pointer ${
                loopB !== null
                  ? 'bg-[var(--amber-bg)] text-[var(--amber)]'
                  : 'bg-[var(--bg-well)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t('lightbox.abLoopSetB')}
              {loopB !== null ? ` (${formatTimeSeconds(loopB)})` : ''}
            </button>
            {(loopA !== null || loopB !== null) && (
              <button
                type="button"
                data-testid="audio-ab-clear"
                onClick={() => {
                  setLoopA(null)
                  setLoopB(null)
                }}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-well)] px-2.5 py-1 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Repeat className="h-3 w-3" />
                {t('lightbox.abLoopClear')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
