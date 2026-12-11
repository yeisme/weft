import { useEffect, useRef, useState } from 'react'
import { Moon, X } from 'lucide-react'
import { Tooltip } from '../../components/ui/Tooltip'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'
import { formatClock } from './musicFormat'

const PRESETS = [15, 30, 45, 60] as const

export function MusicSleepTimer({
  showCountdownPill = true,
  popoverAlign = 'bottom-right',
  className = '',
}: {
  showCountdownPill?: boolean
  popoverAlign?: 'bottom-right' | 'top-right'
  className?: string
}) {
  const t = useM18MusicT()
  const tM20 = useM20ShellAiT()
  const mode = useAudioPlayerStore((s) => s.sleepTimerMode)
  const endAt = useAudioPlayerStore((s) => s.sleepTimerEndAt)
  const durationMs = useAudioPlayerStore((s) => s.sleepTimerDurationMs)
  const setSleepTimer = useAudioPlayerStore((s) => s.setSleepTimer)
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (mode !== 'minutes' || !endAt) return
    const id = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(id)
  }, [endAt, mode])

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

  const remainingMs = mode === 'minutes' && endAt ? Math.max(0, endAt - now) : 0
  const remainingMinutes = Math.max(1, Math.ceil(remainingMs / 60_000))
  const remainingClock = formatClock(Math.ceil(remainingMs / 1000))
  const progress =
    mode === 'minutes' && durationMs && durationMs > 0
      ? Math.max(0, Math.min(1, remainingMs / durationMs))
      : 0

  const statusLabel =
    mode === 'minutes'
      ? t('sleepRemaining', { minutes: remainingMinutes })
      : mode === 'end_of_track'
        ? t('sleepEndOfTrackActive')
        : tM20('sleepTimerLabel')

  const popoverPosClass =
    popoverAlign === 'top-right'
      ? 'top-full right-0 mt-2'
      : 'bottom-full right-0 mb-2'

  return (
    <div ref={rootRef} className={`relative flex items-center gap-1 ${className}`}>
      {showCountdownPill && mode === 'minutes' && (
        <span
          data-testid="sleep-countdown-pill"
          className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--signal)]/15 px-2 font-mono text-[11px] font-semibold tabular-nums text-[var(--signal)]"
        >
          <span>{remainingClock}</span>
          <button
            type="button"
            aria-label={tM20('sleepTimerCancel')}
            onClick={() => setSleepTimer('off')}
            className="rounded-full p-0.5 hover:bg-[var(--bg-hover)]"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      )}

      <Tooltip label={statusLabel}>
        <button
          type="button"
          data-testid="sleep-timer-btn"
          aria-label={statusLabel}
          aria-expanded={open}
          aria-pressed={mode !== 'off'}
          onClick={() => setOpen((v) => !v)}
          className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)] active:scale-95 ${
            mode !== 'off' ? 'text-[var(--signal)]' : 'text-[var(--ink)]'
          }`}
        >
          {mode === 'minutes' && (
            <svg viewBox="0 0 36 36" aria-hidden="true" className="absolute inset-0 -rotate-90">
              <circle
                cx="18"
                cy="18"
                r="16"
                fill="none"
                stroke="var(--line)"
                strokeWidth="2"
              />
              <circle
                cx="18"
                cy="18"
                r="16"
                fill="none"
                stroke="var(--signal)"
                strokeWidth="2"
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray={`${(progress * 100).toFixed(1)} 100`}
              />
            </svg>
          )}
          <Moon className="h-[17px] w-[17px]" />
        </button>
      </Tooltip>

      {open && (
        <div
          data-testid="sleep-timer-popover"
          role="dialog"
          aria-label={tM20('sleepTimerLabel')}
          className={`absolute ${popoverPosClass} z-[80] w-44 rounded-[var(--radius-card)] bg-[var(--bg-elevated)] p-1.5 shadow-[var(--shadow-popover)]`}
        >
          <div className="px-2 py-1 text-[11px] font-semibold text-[var(--ink-2)]">
            {statusLabel}
          </div>
          {PRESETS.map((minutes) => (
            <button
              key={minutes}
              type="button"
              data-testid={`sleep-preset-${minutes}m`}
              onClick={() => {
                setNow(Date.now())
                setSleepTimer(minutes)
                setOpen(false)
              }}
              className="flex w-full items-center justify-between rounded-[var(--radius-chip)] px-2.5 py-1.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--bg-hover)]"
            >
              <span>{tM20('sleepTimerMinutes', { min: minutes })}</span>
            </button>
          ))}
          <button
            type="button"
            data-testid="sleep-preset-end"
            onClick={() => {
              setSleepTimer('end_of_track')
              setOpen(false)
            }}
            className={`flex w-full items-center justify-between rounded-[var(--radius-chip)] px-2.5 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)] ${
              mode === 'end_of_track' ? 'font-semibold text-[var(--signal)]' : 'text-[var(--ink)]'
            }`}
          >
            <span>{t('sleepEndOfTrack')}</span>
          </button>
          {mode !== 'off' && (
            <button
              type="button"
              data-testid="sleep-preset-off"
              onClick={() => {
                setSleepTimer('off')
                setOpen(false)
              }}
              className="mt-1 flex w-full items-center justify-between rounded-[var(--radius-chip)] border-t border-[var(--line)] px-2.5 py-1.5 text-left text-xs text-[var(--danger)] hover:bg-[var(--bg-hover)]"
            >
              <span>{t('sleepOff')}</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
