import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, BarChart3 } from 'lucide-react'
import { Tooltip } from '../../components/ui/Tooltip'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useUIStore } from '../../state/ui'
import { resamplePeaks } from './audioPeaks'
import { useAudioAnalyser } from './useAudioAnalyser'

type VisualizerMode = 'bars' | 'scope'

const STORAGE_KEY = 'weft-music-visualizer:v1'
const BAR_COUNT = 48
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
  const still = useUIStore((s) => s.reducedMotion)
  const peaks = useMemo(() => resamplePeaks(waveformPeaks, BAR_COUNT), [waveformPeaks])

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

    const reduced = still || prefersReducedMotion()
    const freqData = analyser ? new Uint8Array(analyser.frequencyBinCount) : null
    const timeData = analyser ? new Uint8Array(analyser.fftSize) : null

    // A double-density backing surface keeps the thin strokes sharp on Retina displays.
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    const drawFrame = () => {
      const w = canvas.width / 2
      const h = canvas.height / 2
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
            const amp = peaks?.[Math.floor((x / w) * BAR_COUNT)] ?? 0
            const phase = (x / w) * Math.PI * 12 + (playing && !reduced ? progress * Math.PI * 10 : 0)
            const y = h / 2 + Math.sin(phase) * amp * (h * 0.4)
            if (x === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
        }
        ctx.stroke()
        ctx.globalAlpha = 1
        return
      }

      // Paused and reduced-motion views retain the song's actual outline.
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
        for (let i = 0; i < BAR_COUNT; i += 1) {
          decayRef.current[i] = peaks?.[i] ?? 0
        }
      }

      if (!decayRef.current.some((level) => level > 0.01)) {
        ctx.fillStyle = inkColor
        ctx.globalAlpha = 0.35
        ctx.fillRect(0, h / 2 - 1, w, 2)
        ctx.globalAlpha = 1
        return
      }

      const gap = 2
      const barW = Math.max(2, (w - gap * (BAR_COUNT - 1)) / BAR_COUNT)
      for (let i = 0; i < BAR_COUNT; i += 1) {
        const level = Math.sqrt(decayRef.current[i])
        const barH = Math.max(4, level * (h - 4))
        const x = i * (barW + gap)
        const y = (h - barH) / 2

        const passed = durationSec > 0 && i / BAR_COUNT < currentTimeSec / durationSec
        ctx.fillStyle = passed ? accentColor : inkColor
        ctx.globalAlpha = passed ? 0.95 : 0.55 + level * 0.25
        ctx.beginPath()
        ctx.roundRect?.(x, y, barW, barH, 2)
        if (!ctx.roundRect) ctx.rect(x, y, barW, barH)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    drawFrame()
    if (reduced || !visible || !playing || (!analyser && mode === 'bars')) return

    let rafId = 0
    const loop = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        drawFrame()
      }
      rafId = requestAnimationFrame(loop)
    }
    rafId = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(rafId)
  }, [analyser, currentTimeSec, durationSec, mode, playing, visible, peaks, still])

  const nextLabel = mode === 'bars' ? t('oscilloscope') : t('spectrumBars')

  return (
    <div
      data-testid="audio-spectrum-visualizer"
      data-mode={mode}
      data-source={analyser ? 'analyser' : 'peaks'}
      className="flex w-full items-center gap-2"
    >
      <canvas
        ref={canvasRef}
        width={528}
        height={72}
        aria-hidden="true"
        className="h-9 min-w-0 flex-1"
      />
      <Tooltip label={`${t('visualizerMode')}: ${nextLabel}`}>
        <button
          type="button"
          data-testid="visualizer-mode-toggle"
          aria-label={`${t('visualizerMode')}: ${nextLabel}`}
          onClick={toggleMode}
          className="weft-icon-btn"
          data-size="sm"
        >
          {mode === 'bars' ? <Activity className="h-4 w-4" /> : <BarChart3 className="h-4 w-4" />}
        </button>
      </Tooltip>
    </div>
  )
}
