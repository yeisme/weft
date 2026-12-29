import { useState } from 'react'
import { Choice } from '../../components/page/PageBar'
import { useElementWidth } from '../../components/ui/useElementWidth'
import { useI18n } from '../../i18n'
import './decision.css'

/** A fixed order in which neighbours can be told apart. The names and numbers say the same, for where colour cannot. */
export const DECISION_CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-5)',
  'var(--chart-3)',
  'var(--chart-2)',
  'var(--chart-4)',
  'var(--ink-2)',
] as const

export interface RadarAxis {
  key: string
  label: string
}

export interface RadarSeries {
  id: string
  label: string
  scores: readonly number[]
  colorToken?: string
  quadrant?: { value: number; feasibility: number }
}

export interface DecisionRadarChartProps {
  axes: readonly RadarAxis[]
  series: readonly RadarSeries[]
  baselineScores?: readonly number[]
  baselineQuadrant?: { value: number; feasibility: number }
  hoveredSeriesId?: string | null
  onHoverSeries?: (id: string | null) => void
  compact?: boolean
  testIdPrefix?: string
}

const RINGS = [25, 50, 75, 100] as const
const within = (n: number) => Math.max(0, Math.min(100, n))

function polarPoint(cx: number, cy: number, r: number, idx: number, total: number): [number, number] {
  const angle = (Math.PI * 2 * idx) / Math.max(1, total) - Math.PI / 2
  return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]
}

const ptsAttr = (pts: ReadonlyArray<[number, number]>) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')

/** How the candidates lie, as a web of what is judged or on four fields. Thin lines, and every name at its end. */
export function DecisionRadarChart({ axes, series, baselineScores, baselineQuadrant, hoveredSeriesId, onHoverSeries, compact = false, testIdPrefix = 'decision-chart' }: DecisionRadarChartProps) {
  const zh = useI18n().locale === 'zh-CN'
  const [mode, setMode] = useState<'radar' | 'quadrant'>('radar')
  const [own, setOwn] = useState<string | null>(null)
  const [measure, room] = useElementWidth<HTMLDivElement>()
  const hovered = hoveredSeriesId !== undefined ? hoveredSeriesId : own
  const setHovered = onHoverSeries ?? setOwn
  const many = series.length > 1

  // Drawn at the size it is shown, so that 12px lettering is 12px.
  const width = Math.round(Math.max(220, Math.min(compact ? 300 : 460, room)))
  const cx = width / 2
  // The web is as tall as its own points reach, so that a triangle leaves no empty half below it.
  const rise = axes.map((_, i) => polarPoint(0, 0, 1, i, axes.length)[1])
  const top = Math.min(0, ...rise)
  const maxR = Math.max(48, Math.min(compact ? 84 : 116, width / 2 - 76))
  const webHeight = Math.round((Math.max(0, ...rise) - top) * maxR + 52)
  const cy = 26 - top * maxR
  const height = compact ? 224 : 264
  const color = (entry: RadarSeries, i: number) => entry.colorToken ?? (many ? DECISION_CHART_COLORS[i % DECISION_CHART_COLORS.length] : 'var(--signal)')
  const moved = !many && Boolean(series[0] && baselineScores?.some((n, i) => Math.round(n) !== Math.round(series[0].scores[i] ?? n)))
  const web = (scores: readonly number[]) => axes.map((_, i) => polarPoint(cx, cy, (Math.max(4, within(scores[i] ?? 50)) / 100) * maxR, i, axes.length))

  const box = { x: 16, y: 26, w: width - 32, h: height - 54 }
  const atX = (n: number) => box.x + (within(n) / 100) * box.w
  const atY = (n: number) => box.y + (1 - within(n) / 100) * box.h

  return (
    <div ref={measure} data-testid={`${testIdPrefix}-root`} className="weft-chart">
      <div className="weft-chart-head">
        <p>{moved ? (zh ? '虚线是一开始的估计。' : 'Dashed: the first guess.') : ''}</p>
        <Choice label={zh ? '图的样子' : 'Kind of chart'} value={mode} onChange={setMode} options={[
          { value: 'radar', label: zh ? '雷达图' : 'Web', testId: `${testIdPrefix}-mode-radar` },
          { value: 'quadrant', label: zh ? '四个格' : 'Four fields', testId: `${testIdPrefix}-mode-quadrant` },
        ]} />
      </div>

      {mode === 'radar' ? (
        <svg data-testid={`${testIdPrefix}-radar-svg`} width={width} height={webHeight} viewBox={`0 0 ${width} ${webHeight}`} role="img" aria-label={zh ? '各项分数的雷达图' : 'Web of the scores'}>
          {RINGS.map((ring) => (
            <polygon key={ring} points={ptsAttr(axes.map((_, i) => polarPoint(cx, cy, (ring / 100) * maxR, i, axes.length)))} fill="none" stroke={ring === 100 ? 'var(--line-strong)' : 'var(--line)'} strokeWidth={1} />
          ))}
          {axes.map((axis, i) => {
            const [ex, ey] = polarPoint(cx, cy, maxR, i, axes.length)
            const [lx, ly] = polarPoint(cx, cy, maxR + 10, i, axes.length)
            const anchor = Math.abs(lx - cx) < 6 ? 'middle' : lx > cx ? 'start' : 'end'
            return (
              <g key={axis.key}>
                <line x1={cx} y1={cy} x2={ex} y2={ey} stroke="var(--line)" strokeWidth={1} />
                <text x={lx} y={ly + (ly < cy - maxR * 0.6 ? -1 : ly > cy + maxR * 0.3 ? 10 : 4)} textAnchor={anchor} fill="var(--ink-2)" fontSize={12}>{axis.label}</text>
              </g>
            )
          })}
          {!many && baselineScores && baselineScores.length === axes.length && (
            <polygon data-testid={`${testIdPrefix}-baseline-polygon`} points={ptsAttr(web(baselineScores))} fill="none" stroke="var(--ink-3)" strokeWidth={1} strokeDasharray="4 3" opacity={moved ? 1 : 0.5} />
          )}
          {series.map((entry, i) => (
            <g key={entry.id} data-testid={`${testIdPrefix}-series-${entry.id}`} onMouseEnter={() => setHovered(entry.id)} onMouseLeave={() => setHovered(null)} opacity={hovered && hovered !== entry.id ? 0.2 : 1}>
              <polygon points={ptsAttr(web(entry.scores))} fill={color(entry, i)} fillOpacity={hovered === entry.id ? 0.18 : 0.08} stroke={color(entry, i)} strokeWidth={1.5} strokeLinejoin="round" />
              {web(entry.scores).map(([x, y], at) => <circle key={axes[at].key} cx={x} cy={y} r={3} fill={color(entry, i)} stroke="var(--bg-elevated)" strokeWidth={1.5} />)}
            </g>
          ))}
        </svg>
      ) : (
        <svg data-testid={`${testIdPrefix}-quadrant-svg`} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={zh ? '价值和好不好做的四个格' : 'Worth against ease, in four fields'}>
          <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="none" stroke="var(--line-strong)" strokeWidth={1} />
          <line x1={box.x + box.w / 2} y1={box.y} x2={box.x + box.w / 2} y2={box.y + box.h} stroke="var(--line)" strokeWidth={1} />
          <line x1={box.x} y1={box.y + box.h / 2} x2={box.x + box.w} y2={box.y + box.h / 2} stroke="var(--line)" strokeWidth={1} />
          <g fontSize={12} fill="var(--ink-3)">
            <text x={box.x + box.w - 8} y={box.y + 18} textAnchor="end">{zh ? '先做' : 'Do first'}</text>
            <text x={box.x + 8} y={box.y + 18}>{zh ? '值得下功夫' : 'Worth the work'}</text>
            <text x={box.x + box.w - 8} y={box.y + box.h - 8} textAnchor="end">{zh ? '顺手做掉' : 'Quick ones'}</text>
            <text x={box.x + 8} y={box.y + box.h - 8}>{zh ? '先放着' : 'Leave it'}</text>
          </g>
          <g fontSize={12} fill="var(--ink-2)">
            <text x={box.x} y={box.y - 9}>{zh ? '↑ 价值' : '↑ Worth'}</text>
            <text x={box.x + box.w} y={box.y + box.h + 19} textAnchor="end">{zh ? '好做 →' : 'Easier →'}</text>
          </g>
          {!many && baselineQuadrant && series[0]?.quadrant && (
            <g stroke="var(--ink-3)" strokeDasharray="3 3" strokeWidth={1} fill="none">
              <line x1={atX(baselineQuadrant.feasibility)} y1={atY(baselineQuadrant.value)} x2={atX(series[0].quadrant.feasibility)} y2={atY(series[0].quadrant.value)} />
              <circle cx={atX(baselineQuadrant.feasibility)} cy={atY(baselineQuadrant.value)} r={5} />
            </g>
          )}
          {series.map((entry, i) => {
            const point = entry.quadrant ?? { value: 50, feasibility: 50 }
            const x = atX(point.feasibility)
            const y = atY(point.value)
            return (
              <g key={entry.id} onMouseEnter={() => setHovered(entry.id)} onMouseLeave={() => setHovered(null)} opacity={hovered && hovered !== entry.id ? 0.2 : 1}>
                <circle cx={x} cy={y} r={many ? 9 : 6} fill={color(entry, i)} stroke="var(--bg-elevated)" strokeWidth={2} />
                {many && <text x={x} y={y + 4} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--bg-elevated)">{i + 1}</text>}
              </g>
            )
          })}
        </svg>
      )}

      {many && (
        <ul className="weft-chart-keys">
          {series.map((entry, i) => (
            <li key={entry.id}>
              <button type="button" data-on={hovered === entry.id || undefined} onMouseEnter={() => setHovered(entry.id)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(entry.id)} onBlur={() => setHovered(null)}>
                <i aria-hidden="true" style={{ background: color(entry, i) }} /><small>{i + 1}</small><span>{entry.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
