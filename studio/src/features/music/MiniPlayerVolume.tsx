import { useEffect, useRef, useState } from 'react'
import { Volume1, Volume2, VolumeX } from 'lucide-react'
import { Tooltip } from '../../components/ui/Tooltip'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'

export function MiniPlayerVolume() {
  const t = useM18MusicT()
  const volume = useAudioPlayerStore((s) => s.volume)
  const muted = useAudioPlayerStore((s) => s.muted)
  const setVolume = useAudioPlayerStore((s) => s.setVolume)
  const toggleMuted = useAudioPlayerStore((s) => s.toggleMuted)
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const percent = muted ? 0 : Math.round(volume * 100)
  const Icon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2

  return (
    <div
      ref={rootRef}
      className="relative hidden md:flex"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <Tooltip label={t('volumePercent', { percent })}>
        <button
          type="button"
          data-testid="mini-player-volume-btn"
          aria-label={t('volumePercent', { percent })}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--ink)] transition-colors hover:bg-[var(--bg-hover)] active:scale-95"
        >
          <Icon className="h-[18px] w-[18px]" />
        </button>
      </Tooltip>

      {open && (
        <div
          data-testid="mini-player-volume-popover"
          role="dialog"
          aria-label={t('volume')}
          className="absolute bottom-full left-1/2 z-[80] mb-2 flex -translate-x-1/2 flex-col items-center gap-2 rounded-[var(--radius-card)] bg-[var(--bg-elevated)] p-2.5 shadow-[var(--shadow-popover)]"
        >
          <div className="flex h-[120px] items-center justify-center">
            <input
              type="range"
              min={0}
              max={100}
              value={percent}
              aria-label={t('volume')}
              aria-valuetext={t('volumePercent', { percent })}
              onChange={(e) => setVolume(Number(e.target.value) / 100)}
              className="h-24 w-1.5 cursor-pointer accent-[var(--accent)]"
              style={{ writingMode: 'vertical-lr', direction: 'rtl' }}
            />
          </div>
          <button
            type="button"
            aria-label={muted ? t('unmute') : t('mute')}
            onClick={toggleMuted}
            className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]"
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  )
}
