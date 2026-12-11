import { useEffect, useRef, useState } from 'react'
import { Moon } from 'lucide-react'
import { Tooltip } from '../../components/ui/Tooltip'
import { useM18MusicT } from '../../i18n/m18MusicCopy'
import { useAudioPlayerStore } from '../../state/audioPlayerStore'

const PRESETS = [15, 30, 60] as const

export function SleepTimerMenu() {
  const t = useM18MusicT()
  const mode = useAudioPlayerStore((s) => s.sleepTimerMode)
  const endAt = useAudioPlayerStore((s) => s.sleepTimerEndAt)
  const durationMs = useAudioPlayerStore((s) => s.sleepTimerDurationMs)
  const setSleepTimer = useAudioPlayerStore((s) => s.setSleepTimer)
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (mode !== 'minutes' || !endAt) return
    const id = setInterval(() => setNow(Date.now()), 15_000)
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
  const progress =
    mode === 'minutes' && durationMs && durationMs > 0
      ? Math.max(0, Math.min(1, remainingMs / durationMs))
      : 0

  const statusLabel =
    mode === 'minutes'
      ? t('sleepRemaining', { minutes: remainingMinutes })
      : mode === 'end_of_track'
        ? t('sleepEndOfTrackActive')
        : t('sleepTimer')

  return (
    <div ref={rootRef} className="relative hidden md:flex">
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
          aria-label={t('sleepTimer')}
          className="absolute bottom-full right-0 z-[80] mb-2 w-44 rounded-[var(--radius-card)] bg-[var(--bg-elevated)] p-1.5 shadow-[var(--shadow-popover)]"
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
              <span>
                {minutes === 15 ? t('sleep15m') : minutes === 30 ? t('sleep30m') : t('sleep60m')}
              </span>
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
