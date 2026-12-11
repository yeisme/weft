import { useMemo } from 'react'
import { useI18n } from '../../i18n'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import {
  buildHeatmapDays,
  formatDayAria,
  HEATMAP_MIX,
  heatmapLevel,
  type HeatmapDay,
} from './insightsFormat'

interface ActivityHeatmapProps {
  dailyVelocity: Array<{ date: string; count: number }>
}

const CELL = 12
const GAP = 3

/** Mon-first weekday index (0 = Mon … 6 = Sun). */
function mondayIndex(iso: string): number {
  return (new Date(`${iso}T00:00:00`).getDay() + 6) % 7
}

function isoOfToday(): string {
  const now = new Date()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${m}-${d}`
}

export function ActivityHeatmap({ dailyVelocity }: ActivityHeatmapProps) {
  const { locale } = useI18n()
  const spt = useM18SpacesT()

  const days = useMemo(() => buildHeatmapDays(dailyVelocity), [dailyVelocity])
  const maxCount = useMemo(() => Math.max(0, ...days.map((d) => d.count)), [days])
  const todayIso = useMemo(() => isoOfToday(), [])

  const lead = useMemo(() => (days.length > 0 ? mondayIndex(days[0].iso) : 0), [days])
  const weeks = Math.ceil((lead + days.length) / 7)

  const weekdayNarrow = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale === 'zh-CN' ? 'zh-CN' : 'en-US', {
      weekday: 'narrow',
    })
    // 2024-01-01 is a Monday — a stable anchor for Mon-first initials.
    return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2024, 0, 1 + i)))
  }, [locale])

  const gridStyle = {
    gridTemplateRows: `repeat(7, ${CELL}px)`,
    gridAutoFlow: 'column' as const,
    gridAutoColumns: `${CELL}px`,
    gap: `${GAP}px`,
  }

  return (
    <section
      data-testid="insights-activity-heatmap"
      aria-label={spt('heatmapTitle')}
      className="weft-card rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
    >
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-xs font-semibold text-[var(--ink)]">{spt('heatmapTitle')}</h3>
        <div className="flex items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
          <span>{spt('heatmapLegendLess')}</span>
          {HEATMAP_MIX.map((mix) => (
            <span
              key={mix}
              className="h-2.5 w-2.5 rounded-[2px] border border-[var(--line)]"
              style={{
                backgroundColor: `color-mix(in srgb, var(--chart-1) ${mix}%, var(--bg-canvas))`,
              }}
            />
          ))}
          <span>{spt('heatmapLegendMore')}</span>
          <span className="ml-1.5 inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-[2px] border border-[var(--line)] ring-1 ring-[var(--ink)]" />
            {spt('heatmapToday')}
          </span>
        </div>
      </div>

      <div className="flex items-start gap-2">
        <div
          className="grid shrink-0 text-[9px] leading-none text-[var(--ink-3)]"
          style={{ ...gridStyle, gridAutoColumns: '10px' }}
          aria-hidden
        >
          {weekdayNarrow.map((label, i) => (
            <span key={i} className="flex items-center justify-end">
              {label}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1 overflow-x-auto">
          <div
            className="grid min-w-[320px] sm:min-w-0"
            style={{ ...gridStyle, gridTemplateColumns: `repeat(${weeks}, ${CELL}px)` }}
            role="group"
            aria-label={spt('heatmapTitle')}
          >
            {Array.from({ length: lead }, (_, i) => (
              <span key={`lead-${i}`} aria-hidden className="block" />
            ))}
            {days.map((day: HeatmapDay) => {
              const level = heatmapLevel(day.count, maxCount)
              const isToday = day.iso === todayIso
              return (
                <div
                  key={day.iso}
                  role="img"
                  data-testid={`insights-heatmap-cell-${day.iso}`}
                  data-today={isToday ? 'true' : undefined}
                  data-level={level}
                  title={formatDayAria(locale, day.iso, day.count, spt)}
                  aria-label={formatDayAria(locale, day.iso, day.count, spt)}
                  className={`rounded-[2px] border border-[var(--line)] ${
                    isToday ? 'ring-1 ring-[var(--ink)]' : ''
                  }`}
                  style={{
                    backgroundColor: `color-mix(in srgb, var(--chart-1) ${HEATMAP_MIX[level]}%, var(--bg-canvas))`,
                  }}
                />
              )
            })}
          </div>
        </div>
      </div>
    </section>
  )
}
