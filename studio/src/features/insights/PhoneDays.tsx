import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'
import type { Day } from './insightsDays'

/** A single scale preserves the whole month. Stepping along the axis needs no fine aiming. */
export function PhoneDays({ days, label, words, date, at, setAt, onDay, axis, children }: {
  days: readonly Day[]
  label: string
  words: (day: Day) => string
  date: (day: Day) => string
  at: number | null
  setAt: (index: number | null) => void
  onDay: (date: string) => void
  axis: ReactNode
  children: ReactNode
}) {
  const zh = useI18n().locale === 'zh-CN'
  const gesture = useRef<{ x: number; moved: boolean } | null>(null)
  const end = days.length - 1
  const index = at ?? end
  const selected = days[index]
  const open = () => { if (selected.assets) onDay(selected.date) }
  const clamp = (i: number) => Math.max(0, Math.min(end, i))
  const inspect = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    if (!gesture.current || box.width <= 0) return
    if (Math.abs(e.clientX - gesture.current.x) > 4) gesture.current.moved = true
    setAt(clamp(Math.floor((e.clientX - box.left) * days.length / box.width)))
  }
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = { ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, Home: 0, End: end }[e.key]
    if (next !== undefined) setAt(clamp(next))
    else if (e.key === 'Enter' || e.key === ' ') open()
    else if (e.key === 'Escape') setAt(null)
    else return
    e.preventDefault()
  }
  const step = (delta: number, text: string) => (
    <Tooltip label={text}>
      <button type="button" className="weft-icon-btn" aria-label={text} disabled={index + delta !== clamp(index + delta)}
        onClick={() => setAt(clamp(index + delta))}>
        {delta < 0 ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
      </button>
    </Tooltip>
  )
  return (
    <div className="weft-days" data-testid="insights-days">
      <div className="weft-days-plot" data-on={at !== null || undefined} role="slider" tabIndex={0}
        aria-label={label} aria-valuemin={1} aria-valuemax={days.length} aria-valuenow={index + 1} aria-valuetext={words(selected)}
        onKeyDown={key} onFocus={() => { if (at === null) setAt(end) }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          gesture.current = { x: e.clientX, moved: false }
          e.currentTarget.setPointerCapture?.(e.pointerId)
          inspect(e)
        }}
        onPointerMove={(e) => { if (e.buttons) inspect(e) }}
        onPointerUp={inspect} onPointerCancel={() => { gesture.current = null; setAt(null) }}
        onClick={(e) => {
          if (!e.detail || !gesture.current?.moved) open()
          gesture.current = null
        }}>
        {children}
      </div>
      {at === null ? axis : (
        <div className="weft-days-step">
          {step(-1, zh ? '前一天' : 'Previous day')}
          <button type="button" className="weft-tool" data-testid="insights-open-day" disabled={!selected.assets} onClick={open}>
            {date(selected)} · {zh ? `${selected.assets} 个素材` : `${selected.assets} asset${selected.assets === 1 ? '' : 's'}`}
          </button>
          {step(1, zh ? '后一天' : 'Next day')}
        </div>
      )}
    </div>
  )
}
