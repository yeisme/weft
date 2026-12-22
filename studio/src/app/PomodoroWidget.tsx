import { useEffect, useState } from 'react'
import { Coffee, Music2, Pause, Play, RotateCcw, Timer } from 'lucide-react'
import { Tooltip } from '../components/ui/Tooltip'
import { useM20ShellAiT } from '../i18n/m20ShellAiCopy'
import { useAudioPlayerStore } from '../state/audioPlayerStore'
import { useUIStore } from '../state/ui'

type PomodoroPhase = 'focus' | 'break'

const FOCUS_SEC = 25 * 60
const BREAK_SEC = 5 * 60

function formatMmSs(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function PomodoroWidget() {
  const t = useM20ShellAiT()
  const [phase, setPhase] = useState<PomodoroPhase>('focus')
  const [secondsLeft, setSecondsLeft] = useState(FOCUS_SEC)
  const [running, setRunning] = useState(false)
  const [syncMusic, setSyncMusic] = useState(true)

  useEffect(() => {
    if (!running) return
    const id = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev > 1) return prev - 1
        const nextPhase: PomodoroPhase = phase === 'focus' ? 'break' : 'focus'
        setPhase(nextPhase)
        setRunning(false)
        useUIStore.getState().pushToast({
          tone: nextPhase === 'break' ? 'success' : 'info',
          title: t(nextPhase === 'break' ? 'pomodoroFocusDone' : 'pomodoroBreakDone'),
        })
        if (syncMusic && nextPhase === 'break') {
          const audio = useAudioPlayerStore.getState()
          if (audio.playing) audio.setPlaying(false)
        }
        return nextPhase === 'focus' ? FOCUS_SEC : BREAK_SEC
      })
    }, 1000)
    return () => clearInterval(id)
  }, [phase, running, syncMusic, t])

  const switchPhase = (next: PomodoroPhase) => {
    setRunning(false)
    setPhase(next)
    setSecondsLeft(next === 'focus' ? FOCUS_SEC : BREAK_SEC)
  }

  const reset = () => {
    setRunning(false)
    setSecondsLeft(phase === 'focus' ? FOCUS_SEC : BREAK_SEC)
  }

  return (
    <div
      data-testid="pomodoro-widget"
      className="at-well mx-2 mb-2 rounded-[var(--radius-control,10px)] border border-[var(--line)] bg-[var(--bg-well)]/70 px-2.5 py-2"
    >
      <div className="flex items-center justify-between gap-1.5">
        <button
          type="button"
          data-testid="pomodoro-phase-toggle"
          onClick={() => switchPhase(phase === 'focus' ? 'break' : 'focus')}
          className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-2)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          {phase === 'focus' ? (
            <Timer className="h-3 w-3 text-[var(--signal)]" />
          ) : (
            <Coffee className="h-3 w-3 text-[var(--ok)]" />
          )}
          <span>{t(phase === 'focus' ? 'pomodoroFocus' : 'pomodoroBreak')}</span>
        </button>

        <span
          data-testid="pomodoro-clock"
          className="font-mono text-xs font-semibold tabular-nums text-[var(--ink)]"
        >
          {formatMmSs(secondsLeft)}
        </span>
      </div>

      <div className="mt-1.5 flex items-center justify-between gap-1">
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="pomodoro-start-pause"
            aria-label={running ? t('pomodoroPause') : t('pomodoroStart')}
            onClick={() => setRunning((r) => !r)}
            className="inline-flex h-6 items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 text-[10px] font-semibold text-[var(--accent-fg)] cursor-pointer"
          >
            {running ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
            <span>{running ? t('pomodoroPause') : t('pomodoroStart')}</span>
          </button>
          <Tooltip label={t('pomodoroReset')}>
            <button
              type="button"
              data-testid="pomodoro-reset"
              aria-label={t('pomodoroReset')}
              onClick={reset}
              className="flex h-6 w-6 items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          </Tooltip>
        </div>

        <Tooltip label={t('pomodoroSyncMusic')}>
          <button
            type="button"
            data-testid="pomodoro-sync-music"
            aria-label={t('pomodoroSyncMusic')}
            aria-pressed={syncMusic}
            onClick={() => setSyncMusic((v) => !v)}
            className={`flex h-6 w-6 items-center justify-center rounded-full transition-colors cursor-pointer ${
              syncMusic
                ? 'bg-[var(--bg-active)] text-[var(--ink)]'
                : 'text-[var(--ink-3)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Music2 className="h-3 w-3" />
          </button>
        </Tooltip>
      </div>
    </div>
  )
}
