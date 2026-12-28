import { useState, type KeyboardEvent } from 'react'
import { useI18n } from '../../i18n'
import type { Day } from './insightsDays'

/** The day in words. The date is one of UTC, so it is read as one. */
function dayWords(date: string, zh: boolean) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(zh ? 'zh-CN' : 'en', { month: zh ? 'long' : 'short', day: 'numeric', timeZone: 'UTC' })
}

/** What came in day by day, as columns on one line. The day under the pointer, or the one the arrow keys reach, says all that happened on it. */
export function DaysChart({ days, onDay }: { days: readonly Day[]; onDay: (date: string) => void }) {
  const zh = useI18n().locale === 'zh-CN'
  const [at, setAt] = useState<number | null>(null)
  const most = Math.max(1, ...days.map((day) => day.assets))
  const best = days.findIndex((day) => day.assets === most)
  const now = at === null ? undefined : days[at]
  const facts = (day: Day) => [
    zh ? `收了 ${day.assets} 个素材` : `${day.assets} asset${day.assets === 1 ? '' : 's'} added`,
    day.tasks > 0 && (zh ? `做完 ${day.tasks} 件任务` : `${day.tasks} task${day.tasks === 1 ? '' : 's'} done`),
    day.docs > 0 && (zh ? `改过 ${day.docs} 份文档` : `${day.docs} document${day.docs === 1 ? '' : 's'} changed`),
  ].filter(Boolean)
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const buttons = [...e.currentTarget.querySelectorAll('button')]
    const from = buttons.findIndex((button) => button.contains(e.target as Node))
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: days.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    buttons[Math.min(days.length - 1, Math.max(0, to))]?.focus()
  }
  return (
    <div className="weft-days" data-testid="insights-days">
      <div className="weft-days-plot" role="group" aria-label={zh ? '每天收进来的素材' : 'Assets added each day'} data-on={now ? '' : undefined} onKeyDown={onKey}
        onPointerMove={(e) => { const box = e.currentTarget.getBoundingClientRect(); setAt(Math.min(days.length - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * days.length)))) }} onPointerLeave={() => setAt(null)}>
        {days.map((day, i) => (
          <button key={day.date} type="button" tabIndex={i === (at ?? days.length - 1) ? 0 : -1} data-on={at === i || undefined} data-testid={`insights-day-${day.date}`} aria-label={`${dayWords(day.date, zh)}${zh ? '，' : ': '}${facts(day).join(zh ? '，' : ', ')}`}
            onFocus={() => setAt(i)} onBlur={() => setAt(null)} onClick={() => { if (day.assets) onDay(day.date) }}>
            {day.assets > 0 && <i style={{ height: `${(day.assets / most) * 100}%` }}>{i === best && !now && <b>{day.assets.toLocaleString()}</b>}</i>}
          </button>
        ))}
        {now && (
          <div className="weft-days-tip" style={{ '--x': `${((at! + 0.5) / days.length) * 100}%` } as React.CSSProperties} aria-hidden="true">
            <small>{dayWords(now.date, zh)}</small>
            {facts(now).map((fact) => <span key={String(fact)}>{fact}</span>)}
          </div>
        )}
      </div>
      <div className="weft-days-axis" aria-hidden="true">
        {[days[0], days[Math.floor(days.length / 2)], days[days.length - 1]].map((day) => <span key={day.date}>{dayWords(day.date, zh)}</span>)}
      </div>
    </div>
  )
}
