import { useMemo, useState } from 'react'
import { Flame, Minus, Plus, Target } from 'lucide-react'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'

const GOAL_STORAGE_KEY = 'weft:insights-weekly-goal'

function loadWeeklyTarget(): number {
  if (typeof window === 'undefined') return 10
  try {
    const n = Number(window.localStorage.getItem(GOAL_STORAGE_KEY))
    if (Number.isFinite(n) && n >= 1 && n <= 200) return Math.round(n)
  } catch {
    // ignore storage errors
  }
  return 10
}

function saveWeeklyTarget(target: number): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(GOAL_STORAGE_KEY, String(target))
  } catch {
    // ignore storage errors
  }
}

export interface InsightsGoalCardProps {
  dailyVelocity: ReadonlyArray<{ date: string; count: number }>
  buildsThisWeek?: number
}

export function InsightsGoalCard({ dailyVelocity, buildsThisWeek = 0 }: InsightsGoalCardProps) {
  const { m20t } = useM20CanvasT()
  const [target, setTarget] = useState<number>(() => loadWeeklyTarget())

  const { doneThisWeek, streakDays } = useMemo(() => {
    const recent7 = dailyVelocity.slice(-7)
    const sum = recent7.reduce((acc, pt) => acc + pt.count, 0)
    let streak = 0
    for (let i = dailyVelocity.length - 1; i >= 0; i -= 1) {
      if (dailyVelocity[i].count > 0) streak += 1
      else break
    }
    return { doneThisWeek: sum, streakDays: streak }
  }, [dailyVelocity])

  const updateTarget = (next: number) => {
    const clamped = Math.max(1, Math.min(200, next))
    setTarget(clamped)
    saveWeeklyTarget(clamped)
  }

  const pct = Math.min(100, Math.round((doneThisWeek / Math.max(1, target)) * 100))
  const remaining = Math.max(0, target - doneThisWeek)
  const radius = 26
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference * (1 - pct / 100)

  return (
    <section
      data-testid="insights-goal-card"
      className="weft-card flex flex-wrap items-center justify-between gap-4 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
    >
      <div className="flex items-center gap-4">
        <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
          <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90" aria-hidden>
            <circle
              cx="32"
              cy="32"
              r={radius}
              fill="none"
              stroke="var(--bg-well)"
              strokeWidth="6"
            />
            <circle
              cx="32"
              cy="32"
              r={radius}
              fill="none"
              stroke={remaining === 0 ? 'var(--ok)' : 'var(--signal)'}
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="transition-all duration-[var(--dur-drawer)]"
            />
          </svg>
          <span
            data-testid="insights-goal-pct"
            className="absolute font-mono text-xs font-semibold tabular-nums text-[var(--ink)]"
          >
            {pct}%
          </span>
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-1.5">
            <Target className="h-3.5 w-3.5 text-[var(--signal)]" />
            <h3 className="text-xs font-semibold text-[var(--ink)]">{m20t('insights.goalTitle')}</h3>
          </div>
          <p className="text-xs font-medium text-[var(--ink)]">
            {m20t('insights.goalProgressLabel', { done: doneThisWeek, target })}
          </p>
          <p
            data-testid="insights-goal-status"
            className="text-[11px] text-[var(--ink-2)]"
          >
            {remaining === 0
              ? m20t('insights.goalReached')
              : m20t('insights.goalRemaining', { remaining })}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 text-[11px] text-[var(--ink-2)]">
          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1 font-mono tabular-nums">
            <Flame className="h-3 w-3 text-[var(--signal)]" />
            {m20t('insights.goalStreak', { days: streakDays })}
          </span>
          {buildsThisWeek > 0 && (
            <span className="rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1 font-mono tabular-nums">
              {m20t('insights.goalBuildsThisWeek', { count: buildsThisWeek })}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-1">
          <span className="text-[10.5px] text-[var(--ink-3)]">{m20t('insights.goalTargetLabel')}</span>
          <button
            type="button"
            data-testid="insights-goal-dec"
            aria-label="-1"
            onClick={() => updateTarget(target - 1)}
            className="flex h-5 w-5 items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <Minus className="h-3 w-3" />
          </button>
          <span
            data-testid="insights-goal-target"
            className="min-w-[24px] text-center font-mono text-xs font-semibold tabular-nums text-[var(--ink)]"
          >
            {target}
          </span>
          <button
            type="button"
            data-testid="insights-goal-inc"
            aria-label="+1"
            onClick={() => updateTarget(target + 1)}
            className="flex h-5 w-5 items-center justify-center rounded-full text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>
      </div>
    </section>
  )
}
