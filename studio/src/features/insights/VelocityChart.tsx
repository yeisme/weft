import { useMemo, useState } from 'react'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useCraftT } from '../../i18n/craftCopy'
import { useM20CanvasT } from '../../i18n/m20CanvasCopy'

export type VelocityMode = '7d' | '30d' | 'cumulative'

interface StackedVelocityChartProps {
  points: Array<{ date: string; count: number }>
}

function buildSmoothPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return ''
  if (coords.length === 1) return `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`
  const parts = [`M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`]
  for (let i = 0; i < coords.length - 1; i += 1) {
    const p0 = coords[i]
    const p1 = coords[i + 1]
    const mx = (p0.x + p1.x) / 2
    parts.push(
      `C ${mx.toFixed(2)} ${p0.y.toFixed(2)}, ${mx.toFixed(2)} ${p1.y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    )
  }
  return parts.join(' ')
}

export function chooseDefaultVelocityMode(
  points: ReadonlyArray<{ date: string; count: number }>,
): VelocityMode {
  const recent30 = points.slice(-30)
  if (recent30.length <= 7) return '7d'
  const older = recent30.slice(0, -7)
  const olderAllZero = older.every((p) => p.count === 0)
  if (!olderAllZero) return '30d'
  const activeRecent7 = recent30.slice(-7).filter((p) => p.count > 0).length
  return activeRecent7 <= 1 ? 'cumulative' : '7d'
}

export function StackedVelocityChart({ points }: StackedVelocityChartProps) {
  const { ct } = useCraftT()
  const { m20t } = useM20CanvasT()
  const [modeOverride, setModeOverride] = useState<VelocityMode | null>(null)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const defaultMode = useMemo(() => chooseDefaultVelocityMode(points), [points])
  const mode = modeOverride ?? defaultMode

  const series = useMemo(() => {
    const recent30 = points.slice(-30)
    if (mode === '7d') {
      return recent30.slice(-7).map((p) => ({ date: p.date, value: p.count, delta: p.count }))
    }
    if (mode === 'cumulative') {
      let running = 0
      return recent30.map((p) => {
        running += p.count
        return { date: p.date, value: running, delta: p.count }
      })
    }
    return recent30.map((p) => ({ date: p.date, value: p.count, delta: p.count }))
  }, [points, mode])

  const w = 420
  const h = 136
  const padL = 10
  const padR = 10
  const padT = 14
  const padB = 18

  const { coords, avgCoords, maxVal, avg7d, totalSum } = useMemo(() => {
    const max = Math.max(1, ...series.map((p) => p.value))
    const stepX = series.length > 1 ? (w - padL - padR) / (series.length - 1) : 0
    const plotH = h - padT - padB
    const pts = series.map((pt, idx) => ({
      x: series.length === 1 ? w / 2 : padL + idx * stepX,
      y: padT + plotH - (pt.value / max) * plotH,
      date: pt.date,
      value: pt.value,
      delta: pt.delta,
    }))
    const rolling =
      mode === 'cumulative'
        ? []
        : series.map((_, idx) => {
            const slice = series.slice(Math.max(0, idx - 6), idx + 1)
            const mean = slice.reduce((s, p) => s + p.value, 0) / Math.max(1, slice.length)
            return { x: pts[idx].x, y: padT + plotH - (mean / max) * plotH }
          })
    const tail7 = points.slice(-7)
    const mean7 = tail7.reduce((s, p) => s + p.count, 0) / Math.max(1, tail7.length)
    const sum = points.slice(-30).reduce((s, p) => s + p.count, 0)
    return { coords: pts, avgCoords: rolling, maxVal: max, avg7d: mean7, totalSum: sum }
  }, [mode, points, series])

  const linePath = useMemo(() => buildSmoothPath(coords), [coords])
  const avgPath = useMemo(() => buildSmoothPath(avgCoords), [avgCoords])
  const areaPath = useMemo(() => {
    if (coords.length === 0) return ''
    const baseY = h - padB
    return `${linePath} L ${coords[coords.length - 1].x.toFixed(2)} ${baseY} L ${coords[0].x.toFixed(2)} ${baseY} Z`
  }, [coords, linePath])

  const active = hoverIdx !== null ? coords[hoverIdx] : null
  const activeDeltaLabel = useMemo(() => {
    if (hoverIdx === null || !active) return null
    const prev = hoverIdx > 0 ? coords[hoverIdx - 1] : null
    if (!prev) return null
    if (prev.value === 0) return active.value > 0 ? '+100%' : '0%'
    const pct = Math.round(((active.value - prev.value) / prev.value) * 100)
    return `${pct >= 0 ? '+' : ''}${pct}%`
  }, [active, coords, hoverIdx])

  return (
    <div
      data-testid="insights-velocity-card"
      data-velocity-mode={mode}
      className="insights-chart-animate at-paper weft-card flex flex-col rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-semibold text-[var(--ink)]">{ct('charts.velocityTitle')}</h3>
          <span
            data-testid="insights-velocity-readout"
            className="font-mono text-[10px] tabular-nums text-[var(--ink-2)]"
          >
            {active
              ? mode === 'cumulative'
                ? ct('charts.velocityCumCount', { date: active.date, count: active.value })
                : ct('charts.velocityDayCount', { date: active.date, count: active.value })
              : mode === 'cumulative'
                ? ct('charts.velocityTotal', { total: totalSum })
                : `${ct('charts.velocityAvg')} ${avg7d.toFixed(1)} · ${ct('charts.velocityPeak')} ${maxVal}`}
          </span>
          {active && activeDeltaLabel && (
            <span
              role="status"
              data-testid="insights-velocity-tooltip"
              className="rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--signal)]"
            >
              {m20t('insights.tooltipDelta', { delta: activeDeltaLabel })}
            </span>
          )}
        </div>
        <SegmentedPill
          size="xs"
          value={mode}
          onChange={(next) => {
            setModeOverride(next)
            setHoverIdx(null)
          }}
          ariaLabel={ct('charts.velocityTitle')}
          options={[
            { value: '7d', label: ct('charts.velocity7d'), testId: 'velocity-mode-7d' },
            { value: '30d', label: ct('charts.velocity30dShort'), testId: 'velocity-mode-30d' },
            {
              value: 'cumulative',
              label: ct('charts.velocityCumulative'),
              testId: 'velocity-mode-cumulative',
            },
          ]}
        />
      </div>

      {series.length === 0 ? (
        <div className="flex h-36 items-center justify-center text-xs text-[var(--ink-3)]">—</div>
      ) : (
        <>
          <svg
            viewBox={`0 0 ${w} ${h}`}
            className="h-36 w-full"
            role="img"
            aria-label={ct('charts.velocityTitle')}
            data-testid="insights-velocity-svg"
            onMouseLeave={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id="weftVelocityFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-1)" stopOpacity="0.22" />
                <stop offset="100%" stopColor="var(--chart-1)" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            <line x1={padL} y1={h - padB} x2={w - padR} y2={h - padB} stroke="var(--line)" strokeWidth="1" />
            <line
              x1={padL}
              y1={padT + (h - padT - padB) / 2}
              x2={w - padR}
              y2={padT + (h - padT - padB) / 2}
              stroke="var(--line)"
              strokeDasharray="2 3"
              strokeWidth="1"
            />

            <path d={areaPath} fill="url(#weftVelocityFill)" />
            {avgCoords.length > 1 && (
              <path
                d={avgPath}
                fill="none"
                stroke="var(--chart-2)"
                strokeWidth="1.25"
                strokeDasharray="3 3"
                strokeOpacity="0.7"
              />
            )}
            <path
              d={linePath}
              fill="none"
              stroke="var(--chart-1)"
              strokeWidth="2"
              strokeLinecap="round"
            />

            {coords.length <= 10 &&
              coords.map((pt) => (
                <circle
                  key={`dot-${pt.date}`}
                  cx={pt.x}
                  cy={pt.y}
                  r="2.5"
                  fill="var(--bg-surface)"
                  stroke="var(--chart-1)"
                  strokeWidth="1.5"
                />
              ))}

            {active && (
              <g>
                <line
                  x1={active.x}
                  y1={padT}
                  x2={active.x}
                  y2={h - padB}
                  stroke="var(--line-strong)"
                  strokeDasharray="2 2"
                  strokeWidth="1"
                />
                <circle
                  cx={active.x}
                  cy={active.y}
                  r="4"
                  fill="var(--bg-surface)"
                  stroke="var(--chart-1)"
                  strokeWidth="2"
                />
              </g>
            )}

            {coords.map((pt, idx) => {
              const colW = coords.length > 1 ? (w - padL - padR) / coords.length : w
              return (
                <rect
                  key={pt.date}
                  x={Math.max(0, pt.x - colW / 2)}
                  y={0}
                  width={Math.max(10, colW)}
                  height={h}
                  fill="transparent"
                  tabIndex={0}
                  role="button"
                  aria-label={`${pt.date}: ${pt.value}`}
                  onMouseEnter={() => setHoverIdx(idx)}
                  onFocus={() => setHoverIdx(idx)}
                  onBlur={() => setHoverIdx(null)}
                  className="cursor-crosshair"
                >
                  <title>{`${pt.date}: ${pt.value}`}</title>
                </rect>
              )
            })}
          </svg>
          <div className="mt-1 flex items-center justify-between font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
            <span>{series[0]?.date.slice(5)}</span>
            {series.length > 2 && <span>{series[Math.floor(series.length / 2)]?.date.slice(5)}</span>}
            <span>{series[series.length - 1]?.date.slice(5)}</span>
          </div>
        </>
      )}
    </div>
  )
}
