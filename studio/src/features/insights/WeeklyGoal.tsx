import { useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { SetRow } from '../../components/page/Part'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'

const KEY = 'weft:insights-weekly-goal'
const MOST = 200

const kept = () => {
  try {
    const goal = Math.round(Number(localStorage.getItem(KEY)))
    if (goal >= 1 && goal <= MOST) return goal
  } catch { /* works without */ }
  return 10
}

/** How much somebody means to collect in a week, and how far it is from there. */
export function WeeklyGoal({ week, streak }: { week: number; streak: number }) {
  const zh = useI18n().locale === 'zh-CN'
  const [goal, setGoal] = useState(kept)
  const change = (next: number) => {
    setGoal(next)
    try { localStorage.setItem(KEY, String(next)) } catch { /* works without */ }
  }
  const left = Math.max(0, goal - week)
  const said = [
    zh ? `最近 7 天收了 ${week} 个，${left ? `还差 ${left} 个` : '已经够了'}。` : `${week} added in the last 7 days, ${left ? `${left} to go` : 'the goal is met'}.`,
    streak > 1 && (zh ? `连着 ${streak} 天都有。` : `${streak} days in a row.`),
  ].filter(Boolean).join(zh ? '' : ' ')
  return (
    <SetRow testId="insights-goal" name={zh ? '每周目标' : 'Weekly goal'} help={said}>
      <span className="weft-meter w-24" data-full={!left || undefined} aria-hidden="true"><i style={{ transform: `scaleX(${Math.min(1, week / goal)})` }} /></span>
      <Tooltip label={zh ? '少一个' : 'One less'}>
        <button type="button" className="weft-icon-btn" data-size="sm" data-testid="insights-goal-less" aria-label={zh ? '少一个' : 'One less'} disabled={goal <= 1} onClick={() => change(goal - 1)}><Minus size={14} /></button>
      </Tooltip>
      <output data-testid="insights-goal-target" className="min-w-6 text-center tabular-nums text-[var(--ink)]">{goal}</output>
      <Tooltip label={zh ? '多一个' : 'One more'}>
        <button type="button" className="weft-icon-btn -mr-1.5" data-size="sm" data-testid="insights-goal-more" aria-label={zh ? '多一个' : 'One more'} disabled={goal >= MOST} onClick={() => change(goal + 1)}><Plus size={14} /></button>
      </Tooltip>
    </SetRow>
  )
}
