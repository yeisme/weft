import { useEffect, useRef, useState } from 'react'
import { Activity, BarChart3 } from 'lucide-react'
import { Tooltip } from '../../components/ui/Tooltip'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useAudioAnalyser } from './useAudioAnalyser'

type VisualizerMode = 'bars' | 'scope'

const STORAGE_KEY = 'weft-music-visualizer:v1'
const BAR_COUNT = 24
/** Last-resort ink when a canvas is measured before the theme stylesheet resolves. */
const FALLBACK_INK = '#161513'

function loadVisualizerMode(): VisualizerMode {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null
    if (!raw) return 'bars'
    const parsed = JSON.parse(raw) as { v?: number; mode?: string }
    if (parsed.v === 1 && (parsed.mode === 'bars' || parsed.mode === 'scope')) {
      return parsed.mode
    }
  } catch {
    // ignore invalid persisted data
  }
  return 'bars'
}

function saveVisualizerMode(mode: VisualizerMode): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, mode }))
    }
  } catch {
    // ignore storage errors
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

interface AudioSpectrumCanvasProps {
  playing: boolean
  currentTimeSec: number
  durationSec: number
  waveformPeaks: readonly number[]
}

export function AudioSpectrumCanvas({
  playing,
  currentTimeSec,
  durationSec,
  waveformPeaks,
}: AudioSpectrumCanvasProps) {
  const t = useM18MusicT()
  const [mode, setMode] = useState<VisualizerMode>(loadVisualizerMode)
  const [visible, setVisible] = useState(true)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const decayRef = useRef<number[]>(Array.from({ length: BAR_COUNT }, () => 0))
  const { analyser } = useAudioAnalyser(playing)

  const toggleMode = () => {
    const next: VisualizerMode = mode === 'bars' ? 'scope' : 'bars'
    setMode(next)
    saveVisualizerMode(next)
  }

  useEffect(() => {
    const el = canvasRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => setVisible(entries[0]?.isIntersecting ?? true),
      { threshold: 0.05 },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const reduced = prefersReducedMotion()
    const freqData = analyser ? new Uint8Array(analyser.frequencyBinCount) : null
    const timeData = analyser ? new Uint8Array(analyser.fftSize) : null

    const drawFrame = () => {
      const w = canvas.width
      const h = canvas.height
      ctx.clearRect(0, 0, w, h)

      const styles = getComputedStyle(canvas)
      const inkColor = styles.getPropertyValue('--ink').trim() || FALLBACK_INK
      const accentColor =
        styles.getPropertyValue('--music-accent').trim() ||
        styles.getPropertyValue('--chart-1').trim() ||
        inkColor

      if (mode === 'scope') {
        ctx.beginPath()
        ctx.lineWidth = 2
        ctx.strokeStyle = inkColor
        ctx.globalAlpha = 0.85

        if (analyser && timeData && playing && !reduced) {
          analyser.getByteTimeDomainData(timeData)
          const step = Math.max(1, Math.floor(timeData.length / w))
          for (let x = 0; x < w; x += 2) {
            const sample = (timeData[Math.min(timeData.length - 1, x * step)] - 128) / 128
            const y = h / 2 + sample * (h * 0.42)
            if (x === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
        } else {
          const progress = durationSec > 0 ? currentTimeSec / durationSec : 0
          for (let x = 0; x < w; x += 2) {
            const peakIdx = Math.floor((x / w) * Math.max(1, waveformPeaks.length))
            const amp = waveformPeaks[peakIdx] ?? 0.25
            const phase = (x / w) * Math.PI * 6 + progress * Math.PI * 10
            const y = h / 2 + (playing && !reduced ? Math.sin(phase) * amp * (h * 0.36) : 0)
            if (x === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
        }
        ctx.stroke()
        ctx.globalAlpha = 1
        return
      }

      // 24-bar spectrum
      if (analyser && freqData && playing && !reduced) {
        analyser.getByteFrequencyData(freqData)
        const minBin = 2
        const maxBin = Math.min(freqData.length - 1, 380)
        for (let i = 0; i < BAR_COUNT; i += 1) {
          const ratio = i / (BAR_COUNT - 1)
          const bin = Math.round(minBin * Math.pow(maxBin / minBin, ratio))
          const level = (freqData[bin] ?? 0) / 255
          decayRef.current[i] = Math.max(level, decayRef.current[i] * 0.86)
        }
      } else {
        const progress = durationSec > 0 ? currentTimeSec / durationSec : 0
        for (let i = 0; i < BAR_COUNT; i += 1) {
          if (playing && !reduced) {
            const peakIdx = Math.floor((i / BAR_COUNT) * Math.max(1, waveformPeaks.length))
            const base = waveformPeaks[peakIdx] ?? 0.3
            const wave = 0.65 + 0.35 * Math.sin(progress * 40 + i * 0.9)
            decayRef.current[i] = Math.min(1, base * wave)
          } else if (reduced) {
            const peakIdx = Math.floor((i / BAR_COUNT) * Math.max(1, waveformPeaks.length))
            decayRef.current[i] = waveformPeaks[peakIdx] ?? 0.25
          } else {
            decayRef.current[i] = decayRef.current[i] * 0.82
          }
        }
      }

      const gap = 4
      const barW = Math.max(2, (w - gap * (BAR_COUNT - 1)) / BAR_COUNT)
      for (let i = 0; i < BAR_COUNT; i += 1) {
        const level = Math.max(0.06, decayRef.current[i])
        const barH = Math.max(3, level * (h - 6))
        const x = i * (barW + gap)
        const y = h - barH

        ctx.fillStyle = inkColor
        ctx.globalAlpha = 0.85
        ctx.beginPath()
        ctx.roundRect?.(x, y, barW, barH, 2)
        if (!ctx.roundRect) ctx.rect(x, y, barW, barH)
        ctx.fill()

        ctx.fillStyle = accentColor
        ctx.globalAlpha = 0.9
        ctx.fillRect(x, Math.max(0, y - 3), barW, 2)
      }
      ctx.globalAlpha = 1
    }

    drawFrame()
    if (reduced || !visible || !playing) return

    let rafId = 0
    const loop = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        drawFrame()
      }
      rafId = requestAnimationFrame(loop)
    }
    rafId = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(rafId)
  }, [analyser, currentTimeSec, durationSec, mode, playing, visible, waveformPeaks])

  const nextLabel = mode === 'bars' ? t('oscilloscope') : t('spectrumBars')

  return (
    <div
      data-testid="audio-spectrum-visualizer"
      data-mode={mode}
      data-source={analyser ? 'analyser' : 'peaks'}
      className="flex w-full items-center gap-2 rounded-2xl bg-[var(--bg-well)] px-3 py-2"
    >
      <canvas
        ref={canvasRef}
        width={264}
        height={36}
        aria-hidden="true"
        className="h-9 min-w-0 flex-1"
      />
      <Tooltip label={`${t('visualizerMode')}: ${nextLabel}`}>
        <button
          type="button"
          data-testid="visualizer-mode-toggle"
          aria-label={`${t('visualizerMode')}: ${nextLabel}`}
          onClick={toggleMode}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
        >
          {mode === 'bars' ? <Activity className="h-4 w-4" /> : <BarChart3 className="h-4 w-4" />}
        </button>
      </Tooltip>
    </div>
  )
}
