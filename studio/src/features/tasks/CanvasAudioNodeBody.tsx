import { useMemo } from 'react'
import { Pause, Play } from 'lucide-react'
import type { AssetDTO } from '../../api/types.gen'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { deterministicPeaks, resamplePeaks, trackFromAsset } from '../music/audioPeaks'
import { givenName } from '../music/trackWords'

export interface CanvasAudioNodeBodyProps {
  asset: AssetDTO
}

const WAVE_BARS = 48

/**
 * Playable audio node (#34): 48-bar waveform + a 32px play button that hands the track to the
 * global player so playback continues in the mini-player after leaving the canvas.
 */
export function CanvasAudioNodeBody({ asset }: CanvasAudioNodeBodyProps) {
  const spt = useM18SpacesT()
  const track = useMemo(() => trackFromAsset(asset), [asset])
  const isCurrent = useAudioPlayerStore((s) => s.currentTrack()?.asset_id === asset.id)
  const playing = useAudioPlayerStore((s) => s.playing)
  const time = useAudioPlayerStore((s) => s.currentTimeSec)
  const bars = useMemo(
    () => resamplePeaks(track.waveform_peaks, WAVE_BARS) ?? deterministicPeaks(asset.blob_sha256 || asset.id, 40),
    [asset.blob_sha256, asset.id, track.waveform_peaks],
  )
  const durationSec = track.duration_ms > 0 ? track.duration_ms / 1000 : 0
  const progress = isCurrent && durationSec > 0 ? Math.min(1, time / durationSec) : 0

  const accent = asset.blob?.palette?.[0] || 'var(--signal)'
  const activeBars = isCurrent ? Math.round(progress * bars.length) : 0

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation()
    const player = useAudioPlayerStore.getState()
    if (player.currentTrack()?.asset_id === asset.id) player.togglePlay()
    else player.playTrack(track)
  }

  const seek = (e: React.MouseEvent<SVGSVGElement>) => {
    e.stopPropagation()
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || durationSec <= 0) return
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
    const player = useAudioPlayerStore.getState()
    if (player.currentTrack()?.asset_id !== asset.id) player.playTrack(track)
    useAudioPlayerStore.getState().seekTo(ratio * durationSec)
  }

  const playLabel = isCurrent && playing ? spt('audioNodePause', { title: asset.title }) : spt('audioNodePlay', { title: asset.title })
  const durationLabel = useMemo(() => {
    if (durationSec <= 0) return ''
    const m = Math.floor(durationSec / 60)
    const s = Math.round(durationSec % 60)
    return `${m}:${String(s).padStart(2, '0')}`
  }, [durationSec])

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2" data-testid={`canvas-audio-body-${asset.id}`}>
      <svg
        viewBox="0 0 192 40"
        preserveAspectRatio="none"
        role="slider"
        aria-label={spt('audioNodeWaveAria', { title: asset.title })}
        aria-valuenow={Math.round(progress * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        data-testid={`canvas-audio-wave-${asset.id}`}
        onClick={seek}
        className="h-10 w-full cursor-pointer"
      >
        {bars.map((peak, i) => {
          const h = Math.max(2, Math.round(peak * 36))
          const y = 20 - h / 2
          const filled = i < activeBars
          return (
            <rect
              key={i}
              x={i * 4}
              y={y}
              width={2.5}
              height={h}
              rx={1.25}
              fill={filled ? accent : 'var(--ink-3)'}
              fillOpacity={filled ? 1 : 0.4}
            />
          )
        })}
      </svg>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          data-testid={`canvas-audio-play-${asset.id}`}
          aria-label={playLabel}
          title={playLabel}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={toggle}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--ink)] text-[var(--bg-surface)] transition-transform active:scale-95 cursor-pointer"
        >
          {isCurrent && playing ? (
            <Pause className="h-3.5 w-3.5 fill-current" />
          ) : (
            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
          )}
        </button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[11.5px] font-semibold text-[var(--ink)]">{asset.title}</div>
          <div className="truncate text-[10px] text-[var(--ink-3)]">
            {[track.artist, track.album].map(givenName).filter(Boolean).join(' · ')}
          </div>
        </div>
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
          {durationLabel}
        </span>
      </div>
    </div>
  )
}
