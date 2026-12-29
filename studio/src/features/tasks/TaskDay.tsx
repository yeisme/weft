import { useRef, useState } from 'react'
import { CalendarDays, ChevronDown } from 'lucide-react'
import { Popover } from '../../components/ui/Popover'
import { useI18n } from '../../i18n'
import { normalizeDateInput } from './taskHelpers'
import { classifyTimelineBucket, computeBucketIso, dueWords, formatLocalYmd, TIMELINE_QUICK_BUCKETS, TIMELINE_QUICK_CHIP_LABELS } from './taskTimelineHelpers'

const NEAR = TIMELINE_QUICK_BUCKETS.filter((bucket) => bucket !== 'unscheduled')

/** The day a task is due: one of the next few with a press, or any other one. */
export function TaskDay({ value, label, onChange }: { value: string; label: string; onChange: (iso: string) => void }) {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const button = useRef<HTMLButtonElement>(null)
  const typed = useRef(false)
  const [open, setOpen] = useState(false)
  const day = normalizeDateInput(value)
  const [draft, setDraft] = useState(day)
  const late = classifyTimelineBucket(value) === 'overdue'
  const close = () => { setOpen(false); button.current?.focus({ preventScroll: true }) }
  const take = (iso: string) => { if (normalizeDateInput(iso) !== day) onChange(iso); close() }
  /** Whoever types a year goes through the year 2 on the way, and that is not the day they mean. */
  const takeDay = (ymd: string) => { if (ymd !== day && ymd >= '2000') onChange(`${ymd}T23:59:59Z`) }
  return (
    <div className="relative min-w-0">
      <button ref={button} type="button" className="weft-select" data-bare="true" data-testid="task-due-btn" aria-label={`${label} · ${dueWords(value, locale) || (zh ? '没定' : 'No date')}`} aria-haspopup="dialog" aria-expanded={open} data-open={open ? 'true' : undefined} data-none={!day || undefined}
        onClick={() => { setDraft(day || formatLocalYmd(new Date())); setOpen((was) => !was) }}>
        {day && <span className="weft-task-sign"><CalendarDays size={14} strokeWidth={1.8} /></span>}<span className={late ? 'text-[var(--danger)]' : undefined}>{dueWords(value, locale) || (zh ? '没定' : 'No date')}</span><ChevronDown size={14} aria-hidden="true" />
      </button>
      <Popover open={open} anchorRef={button} onClose={() => setOpen(false)} name="task-day" label={label} align="start" width={236} testId="task-day" className="p-1.5">
        {NEAR.map((bucket) => {
          const iso = computeBucketIso(bucket)
          const near = dueWords(iso, locale)
          const name = zh ? TIMELINE_QUICK_CHIP_LABELS[bucket].zh : TIMELINE_QUICK_CHIP_LABELS[bucket].en
          return <button key={bucket} type="button" className="weft-menu-row" aria-pressed={normalizeDateInput(iso) === day} onClick={() => take(iso)}><span className="flex-1">{name}</span>{near !== name && <small className="weft-task-hint">{near}</small>}</button>
        })}
        <label className="weft-menu-row weft-task-any">
          <span className="flex-1">{zh ? '选一天' : 'Another day'}</span>
          <input type="date" className="weft-bare-input" data-testid="task-due-input" value={draft} aria-label={zh ? '选一天' : 'Another day'}
            onKeyDown={(e) => { typed.current = true; if (e.key === 'Enter') { e.preventDefault(); takeDay(draft); close() } }}
            onChange={(e) => { setDraft(e.target.value); if (!typed.current) { takeDay(e.target.value); close() } }}
            onBlur={() => { typed.current = false; takeDay(draft) }} />
        </label>
        {day && <button type="button" className="weft-menu-row" onClick={() => take('')}>{zh ? '不定日期' : 'No date'}</button>}
      </Popover>
    </div>
  )
}
