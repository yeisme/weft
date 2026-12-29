import type { CSSProperties } from 'react'
import { Volume1, Volume2, VolumeX } from 'lucide-react'
import { useIsMobile } from '../../app/useIsMobile'
import { Tooltip } from '../../components/ui/Tooltip'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'

/**
 * Horizontal, always-visible volume control (the mini-player keeps its compact popover).
 * `target` decides which surface owns it: the desktop Now Playing view or the mobile sheet, so the
 * same store-backed control is never mounted twice for one viewport (no duplicate sliders).
 *
 * A native `input[type=range]` gives arrow-key/Home/End support for free; the mute toggle is
 * `aria-pressed` and the whole row is ≥44px tall on touch viewports.
 */
export function PlayerVolume({ target }: { target: 'desktop' | 'mobile' }) {
  const isMobile = useIsMobile()
  const t = useM18MusicT()
  const volume = useAudioPlayerStore((s) => s.volume)
  const muted = useAudioPlayerStore((s) => s.muted)
  const setVolume = useAudioPlayerStore((s) => s.setVolume)
  const toggleMuted = useAudioPlayerStore((s) => s.toggleMuted)

  if ((target === 'mobile') !== isMobile) return null

  const percent = muted ? 0 : Math.round(volume * 100)
  const Icon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2

  return (
    <div
      data-testid="player-volume"
      data-target={target}
      className="flex w-full min-w-0 items-center gap-2"
    >
      <Tooltip label={muted ? t('unmute') : t('mute')}>
        <button
          type="button"
          data-testid="player-volume-mute"
          aria-label={muted ? t('unmute') : t('mute')}
          aria-pressed={muted}
          onClick={toggleMuted}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] md:h-9 md:w-9"
        >
          <Icon className="h-[18px] w-[18px]" />
        </button>
      </Tooltip>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={percent}
        aria-label={t('volume')}
        aria-valuetext={t('volumePercent', { percent })}
        onChange={(event) => setVolume(Number(event.target.value) / 100)}
        style={{ '--share': `${percent}%` } as CSSProperties}
        className={`weft-range min-w-0 flex-1 ${
          isMobile ? 'h-11' : 'h-9'
        }`}
      />
      <span className="w-9 shrink-0 text-right text-[12px] tabular-nums text-[var(--ink-2)]">
        {percent}%
      </span>
    </div>
  )
}
