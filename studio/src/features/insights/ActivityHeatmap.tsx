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

function isoOfToday(): string {
  const now = new Date()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${m}-${d}`
}

export function ActivityHeatmap({ dailyVelocity }: ActivityHeatmapProps) {
  const { locale } = useI18n()
  const spt = useM18SpacesT()
  const isZh = locale === 'zh-CN'

  const days = useMemo(() => buildHeatmapDays(dailyVelocity), [dailyVelocity])
  const todayIso = useMemo(() => isoOfToday(), [])

  const stats = useMemo(() => {
    let total = 0
    let activeDays = 0
    let maxCount = 0
    let peakIso = ''
    let bestStreak = 0
    let curStreak = 0
    for (const day of days) {
      total += day.count
      if (day.count > 0) {
        activeDays += 1
        curStreak += 1
        if (curStreak > bestStreak) bestStreak = curStreak
      } else {
        curStreak = 0
      }
      if (day.count > maxCount) {
        maxCount = day.count
        peakIso = day.iso
      }
    }
    return { total, activeDays, maxCount, peakIso, bestStreak }
  }, [days])

  const kpis = [
    {
      label: isZh ? '30天新增' : '30d Total',
      value: stats.total.toLocaleString(),
    },
    {
      label: isZh ? '活跃天数' : 'Active Days',
      value: `${stats.activeDays}/30`,
    },
    {
      label: isZh ? '最长连续' : 'Best Streak',
      value: isZh ? `${stats.bestStreak}天` : `${stats.bestStreak}d`,
    },
    {
      label: isZh ? '峰值日' : 'Peak Day',
      value: stats.maxCount > 0 ? `${stats.maxCount}` : '0',
      sub: stats.peakIso ? stats.peakIso.slice(5) : undefined,
    },
  ]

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

      <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
        <div
          className="grid min-w-0 flex-1 grid-cols-[repeat(10,minmax(0,1fr))] gap-1.5 sm:grid-cols-[repeat(15,minmax(0,1fr))]"
          role="group"
          aria-label={spt('heatmapTitle')}
        >
          {days.map((day: HeatmapDay) => {
            const level = heatmapLevel(day.count, stats.maxCount)
            const isToday = day.iso === todayIso
            const dayNum = Number(day.iso.slice(8))
            return (
              <div
                key={day.iso}
                role="img"
                data-testid={`insights-heatmap-cell-${day.iso}`}
                data-today={isToday ? 'true' : undefined}
                data-level={level}
                title={formatDayAria(locale, day.iso, day.count, spt)}
                aria-label={formatDayAria(locale, day.iso, day.count, spt)}
                className={`flex aspect-square items-center justify-center rounded-[6px] border border-[var(--line)] font-mono text-[10px] tabular-nums transition-transform hover:scale-105 ${
                  isToday ? 'ring-1 ring-[var(--ink)] font-semibold text-[var(--ink)]' : 'text-[var(--ink-3)]'
                }`}
                style={{
                  backgroundColor: `color-mix(in srgb, var(--chart-1) ${HEATMAP_MIX[level]}%, var(--bg-canvas))`,
                }}
              >
                {dayNum}
              </div>
            )
          })}
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-2 sm:grid-cols-4 lg:w-[228px] lg:grid-cols-2">
          {kpis.map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-2"
            >
              <div className="text-[10px] text-[var(--ink-3)]">{kpi.label}</div>
              <div className="mt-0.5 flex items-baseline gap-1 font-mono text-sm font-semibold tabular-nums text-[var(--ink)]">
                <span>{kpi.value}</span>
                {kpi.sub && <span className="text-[10px] font-normal text-[var(--ink-3)]">{kpi.sub}</span>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
