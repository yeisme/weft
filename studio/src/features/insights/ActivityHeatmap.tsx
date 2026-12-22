import { useMemo, useState } from 'react'
import { useI18n } from '../../i18n'
import { useM18SpacesT } from '../../i18n/m18SpacesCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'
import {
  buildHeatmapDays,
  formatDayAria,
  HEATMAP_MIX,
  heatmapLevel,
  type HeatmapDay,
} from './insightsFormat'

interface ActivityHeatmapProps {
  dailyVelocity: Array<{ date: string; count: number }>
  tasksDoneByDate?: Map<string, number>
  buildsUpdatedByDate?: Map<string, number>
}

function isoOfToday(): string {
  const now = new Date()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${m}-${d}`
}

export function ActivityHeatmap({
  dailyVelocity,
  tasksDoneByDate,
  buildsUpdatedByDate,
}: ActivityHeatmapProps) {
  const { locale } = useI18n()
  const spt = useM18SpacesT()
  const { m20t } = useM20CanvasT()
  const isZh = locale === 'zh-CN'
  const [selectedIso, setSelectedIso] = useState<string | null>(null)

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
      className="insights-ledger at-paper @container weft-card rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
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

      <div className="flex flex-col gap-4 @min-[690px]:flex-row @min-[690px]:items-center">
        <div
          className="grid min-w-0 flex-1 grid-cols-[repeat(10,minmax(0,1fr))] gap-1.5 @min-[440px]:grid-cols-[repeat(15,minmax(0,1fr))]"
          role="group"
          aria-label={spt('heatmapTitle')}
        >
          {days.map((day: HeatmapDay) => {
            const level = heatmapLevel(day.count, stats.maxCount)
            const isToday = day.iso === todayIso
            const isSelected = selectedIso === day.iso
            const dayNum = Number(day.iso.slice(8))
            return (
              <button
                key={day.iso}
                type="button"
                aria-pressed={isSelected}
                data-testid={`insights-heatmap-cell-${day.iso}`}
                data-today={isToday ? 'true' : undefined}
                data-selected={isSelected ? 'true' : undefined}
                data-level={level}
                title={formatDayAria(locale, day.iso, day.count, spt)}
                aria-label={formatDayAria(locale, day.iso, day.count, spt)}
                onClick={() => setSelectedIso((prev) => (prev === day.iso ? null : day.iso))}
                className={`insights-heatmap-cell flex aspect-square items-center justify-center rounded-[6px] border border-[var(--line)] font-mono text-[10px] tabular-nums text-[var(--ink)] transition-transform hover:scale-105 cursor-pointer ${
                  isSelected
                    ? 'ring-2 ring-[var(--signal)] font-semibold text-[var(--ink)]'
                    : isToday
                      ? 'ring-2 ring-[var(--signal)] font-semibold text-[var(--ink)]'
                      : 'font-medium'
                }`}
                style={{
                  backgroundColor: `color-mix(in srgb, var(--chart-1) ${HEATMAP_MIX[level]}%, var(--bg-canvas))`,
                }}
              >
                {dayNum}
              </button>
            )
          })}
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-2 @min-[440px]:grid-cols-4 @min-[690px]:w-[228px] @min-[690px]:grid-cols-2">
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

      {selectedIso ? (
        <div
          data-testid="insights-heatmap-drilldown"
          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2"
        >
          <span className="text-xs font-semibold text-[var(--ink)]">
            {m20t('insights.heatmapSelectedDay', { date: selectedIso })}
          </span>
          <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums">
            <span>
              <span className="text-[var(--ink-3)]">{m20t('insights.heatmapIngested')}: </span>
              <strong className="text-[var(--ink)]">
                {days.find((d) => d.iso === selectedIso)?.count ?? 0}
              </strong>
            </span>
            <span>
              <span className="text-[var(--ink-3)]">{m20t('insights.heatmapTasksDone')}: </span>
              <strong className="text-[var(--ink)]">{tasksDoneByDate?.get(selectedIso) ?? 0}</strong>
            </span>
            <span>
              <span className="text-[var(--ink-3)]">{m20t('insights.heatmapBuildsUpdated')}: </span>
              <strong className="text-[var(--ink)]">
                {buildsUpdatedByDate?.get(selectedIso) ?? 0}
              </strong>
            </span>
            <button
              type="button"
              data-testid="insights-heatmap-clear-day"
              onClick={() => setSelectedIso(null)}
              className="rounded-full border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-0.5 font-sans text-[10.5px] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
            >
              {m20t('insights.heatmapClearDay')}
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-2.5 text-[10.5px] text-[var(--ink-3)]">{m20t('insights.heatmapClickHint')}</p>
      )}
    </section>
  )
}
