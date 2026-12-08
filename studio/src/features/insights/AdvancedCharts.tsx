import { useMemo, useState } from 'react'
import { useCraftT } from '../../i18n/craftCopy'

export { TagCooccurrenceMatrix } from './TagCooccurrenceMatrix'

const CHART_PALETTE = [
  'var(--chart-1, #2563eb)',
  'var(--chart-2, #059669)',
  'var(--chart-3, #c27803)',
  'var(--chart-4, #0f766e)',
  'var(--chart-5, #5a5a56)',
] as const

export interface RingSlice {
  key: string
  label: string
  count: number
  query: string
}

type RingMode = 'media' | 'stage' | 'source'

interface InteractiveRingChartProps {
  mediaSlices: RingSlice[]
  stageSlices: RingSlice[]
  sourceSlices: RingSlice[]
  onSelectQuery: (query: string) => void
}

function describeRingArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = Math.min(endAngle - startAngle, Math.PI * 1.999)
  const end = startAngle + sweep
  const largeArc = sweep > Math.PI ? 1 : 0
  const ox1 = cx + outerR * Math.cos(startAngle)
  const oy1 = cy + outerR * Math.sin(startAngle)
  const ox2 = cx + outerR * Math.cos(end)
  const oy2 = cy + outerR * Math.sin(end)
  const ix1 = cx + innerR * Math.cos(end)
  const iy1 = cy + innerR * Math.sin(end)
  const ix2 = cx + innerR * Math.cos(startAngle)
  const iy2 = cy + innerR * Math.sin(startAngle)
  return [
    `M ${ox1.toFixed(2)} ${oy1.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${ox2.toFixed(2)} ${oy2.toFixed(2)}`,
    `L ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${ix2.toFixed(2)} ${iy2.toFixed(2)}`,
    'Z',
  ].join(' ')
}

export function InteractiveRingChart({
  mediaSlices,
  stageSlices,
  sourceSlices,
  onSelectQuery,
}: InteractiveRingChartProps) {
  const { ct } = useCraftT()
  const [mode, setMode] = useState<RingMode>('media')
  const [hoveredKey, setHoveredKey] = useState<string | null>(null)

  const slices = useMemo(() => {
    const raw = mode === 'media' ? mediaSlices : mode === 'stage' ? stageSlices : sourceSlices
    return raw.filter((s) => s.count > 0)
  }, [mediaSlices, mode, sourceSlices, stageSlices])

  const total = useMemo(() => slices.reduce((sum, s) => sum + s.count, 0), [slices])

  const arcs = useMemo(() => {
    if (total === 0) return []
    const gap = slices.length > 1 ? 0.03 : 0
    let cursor = -Math.PI / 2
    return slices.map((slice, idx) => {
      const ratio = slice.count / total
      const angle = ratio * Math.PI * 2
      const start = cursor + gap / 2
      const end = cursor + Math.max(gap + 0.02, angle) - gap / 2
      cursor += angle
      return {
        ...slice,
        pct: Math.round(ratio * 100),
        color: CHART_PALETTE[idx % CHART_PALETTE.length],
        start,
        end,
      }
    })
  }, [slices, total])

  const active = arcs.find((a) => a.key === hoveredKey) ?? null

  return (
    <div
      data-testid="insights-ring-chart"
      className="flex flex-col rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-[var(--ink)]">{ct('charts.breakdownTitle')}</h3>
        <div className="inline-flex rounded-[5px] border border-[var(--line)] bg-[var(--bg-rail)] p-0.5 text-[10px]">
          {(
            [
              ['media', ct('charts.modeMedia')],
              ['stage', ct('charts.modeStage')],
              ['source', ct('charts.modeSource')],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`ring-mode-${id}`}
              aria-pressed={mode === id}
              onClick={() => {
                setMode(id)
                setHoveredKey(null)
              }}
              className={`rounded-[4px] px-2 py-0.5 font-medium cursor-pointer ${
                mode === id
                  ? 'bg-[var(--bg-surface)] text-[var(--ink)]'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {total === 0 ? (
        <div className="flex h-40 items-center justify-center text-xs text-[var(--ink-3)]">—</div>
      ) : (
        <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-[156px_minmax(0,1fr)]">
          <div className="relative mx-auto h-[156px] w-[156px]">
            <svg viewBox="0 0 160 160" className="h-full w-full" role="img" aria-label={ct('charts.breakdownTitle')}>
              {arcs.map((arc) => {
                const isHover = hoveredKey === arc.key
                return (
                  <path
                    key={arc.key}
                    d={describeRingArc(80, 80, isHover ? 72 : 68, 45, arc.start, arc.end)}
                    fill={arc.color}
                    fillOpacity={hoveredKey && !isHover ? 0.42 : 0.92}
                    onMouseEnter={() => setHoveredKey(arc.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onClick={() => onSelectQuery(arc.query)}
                    className="cursor-pointer transition-all duration-150"
                  >
                    <title>{`${arc.label}: ${arc.count} (${arc.pct}%)`}</title>
                  </path>
                )
              })}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
              <span className="font-mono text-base font-semibold tabular-nums text-[var(--ink)]">
                {(active ? active.count : total).toLocaleString()}
              </span>
              <span className="max-w-[78px] truncate text-[10px] text-[var(--ink-2)]">
                {active ? active.label : ct('charts.totalLabel')}
              </span>
              {active && (
                <span className="font-mono text-[9px] tabular-nums text-[var(--ink-3)]">
                  {active.pct}%
                </span>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            {arcs.map((arc) => (
              <button
                key={arc.key}
                type="button"
                onMouseEnter={() => setHoveredKey(arc.key)}
                onMouseLeave={() => setHoveredKey(null)}
                onClick={() => onSelectQuery(arc.query)}
                className={`flex w-full items-center justify-between gap-2 rounded-[5px] px-2 py-1 text-left text-[11px] transition-colors cursor-pointer ${
                  hoveredKey === arc.key ? 'bg-[var(--bg-hover)]' : ''
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: arc.color }}
                  />
                  <span className="truncate text-[var(--ink)]">{arc.label}</span>
                </span>
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--ink-2)]">
                  {arc.count.toLocaleString()} <span className="text-[var(--ink-3)]">({arc.pct}%)</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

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

export function StackedVelocityChart({ points }: StackedVelocityChartProps) {
  const { ct } = useCraftT()
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)

  const recent = useMemo(() => points.slice(-30), [points])
  const w = 420
  const h = 136
  const padL = 8
  const padR = 8
  const padT = 14
  const padB = 18

  const { coords, avgCoords, maxVal, avg7d } = useMemo(() => {
    const max = Math.max(1, ...recent.map((p) => p.count))
    const stepX = recent.length > 1 ? (w - padL - padR) / (recent.length - 1) : 0
    const plotH = h - padT - padB
    const pts = recent.map((pt, idx) => ({
      x: recent.length === 1 ? w / 2 : padL + idx * stepX,
      y: padT + plotH - (pt.count / max) * plotH,
      date: pt.date,
      count: pt.count,
    }))
    const rolling = recent.map((_, idx) => {
      const slice = recent.slice(Math.max(0, idx - 6), idx + 1)
      const mean = slice.reduce((s, p) => s + p.count, 0) / Math.max(1, slice.length)
      return { x: pts[idx].x, y: padT + plotH - (mean / max) * plotH }
    })
    const tail7 = recent.slice(-7)
    const mean7 = tail7.reduce((s, p) => s + p.count, 0) / Math.max(1, tail7.length)
    return { coords: pts, avgCoords: rolling, maxVal: max, avg7d: mean7 }
  }, [recent])

  const linePath = useMemo(() => buildSmoothPath(coords), [coords])
  const avgPath = useMemo(() => buildSmoothPath(avgCoords), [avgCoords])
  const areaPath = useMemo(() => {
    if (coords.length === 0) return ''
    const baseY = h - padB
    return `${linePath} L ${coords[coords.length - 1].x.toFixed(2)} ${baseY} L ${coords[0].x.toFixed(2)} ${baseY} Z`
  }, [coords, linePath])

  const active = hoverIdx !== null ? coords[hoverIdx] : null

  return (
    <div className="flex flex-col rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-[var(--ink)]">{ct('charts.velocity30d')}</h3>
        <div className="h-4 font-mono text-[10px] tabular-nums text-[var(--ink-2)]">
          {active ? (
            <span>
              {active.date} · <strong className="text-[var(--ink)]">{active.count}</strong>
            </span>
          ) : (
            <span className="text-[var(--ink-3)]">
              {ct('charts.velocityAvg')} {avg7d.toFixed(1)} · {ct('charts.velocityPeak')} {maxVal}
            </span>
          )}
        </div>
      </div>

      {recent.length === 0 ? (
        <div className="flex h-36 items-center justify-center text-xs text-[var(--ink-3)]">—</div>
      ) : (
        <>
          <svg
            viewBox={`0 0 ${w} ${h}`}
            className="h-36 w-full"
            role="img"
            aria-label={ct('charts.velocity30d')}
            data-testid="insights-velocity-svg"
            onMouseLeave={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id="weftVelocityFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart-1, #2563eb)" stopOpacity="0.18" />
                <stop offset="100%" stopColor="var(--chart-1, #2563eb)" stopOpacity="0.01" />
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
                stroke="var(--chart-2, #059669)"
                strokeWidth="1.25"
                strokeDasharray="3 3"
                strokeOpacity="0.7"
              />
            )}
            <path
              d={linePath}
              fill="none"
              stroke="var(--chart-1, #2563eb)"
              strokeWidth="1.75"
              strokeLinecap="round"
            />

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
                  r="3.5"
                  fill="var(--bg-surface)"
                  stroke="var(--chart-1, #2563eb)"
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
                  width={Math.max(8, colW)}
                  height={h}
                  fill="transparent"
                  onMouseEnter={() => setHoverIdx(idx)}
                  className="cursor-crosshair"
                >
                  <title>{`${pt.date}: ${pt.count}`}</title>
                </rect>
              )
            })}
          </svg>
          <div className="mt-1 flex items-center justify-between font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
            <span>{recent[0]?.date.slice(5)}</span>
            {recent.length > 2 && <span>{recent[Math.floor(recent.length / 2)]?.date.slice(5)}</span>}
            <span>{recent[recent.length - 1]?.date.slice(5)}</span>
          </div>
        </>
      )}
    </div>
  )
}
