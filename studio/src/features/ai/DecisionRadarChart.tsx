import { useState } from 'react'
import { useI18n } from '../../i18n'

export const DECISION_CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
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
  mode?: 'radar' | 'quadrant'
  onModeChange?: (mode: 'radar' | 'quadrant') => void
  hoveredSeriesId?: string | null
  onHoverSeries?: (id: string | null) => void
  compact?: boolean
  showModeToggle?: boolean
  testIdPrefix?: string
}

const RINGS = [25, 50, 75, 100] as const

function polarPoint(cx: number, cy: number, r: number, idx: number, total: number): [number, number] {
  const angle = (Math.PI * 2 * idx) / Math.max(1, total) - Math.PI / 2
  return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]
}

function ptsAttr(pts: ReadonlyArray<[number, number]>): string {
  return pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
}

function shortAxis(label: string): string {
  return label.replace(/\s*\([^)]*\)/g, '').trim()
}

export function DecisionRadarChart({
  axes,
  series,
  baselineScores,
  baselineQuadrant,
  mode: controlledMode,
  onModeChange,
  hoveredSeriesId: controlledHover,
  onHoverSeries,
  compact = false,
  showModeToggle = true,
  testIdPrefix = 'decision-chart',
}: DecisionRadarChartProps) {
  const { locale } = useI18n()
  const isZh = locale === 'zh-CN'
  const [internalMode, setInternalMode] = useState<'radar' | 'quadrant'>('radar')
  const [internalHover, setInternalHover] = useState<string | null>(null)

  const mode = controlledMode ?? internalMode
  const setMode = (next: 'radar' | 'quadrant') => (onModeChange ? onModeChange(next) : setInternalMode(next))
  const hoveredId = controlledHover !== undefined ? controlledHover : internalHover
  const setHovered = (id: string | null) => (onHoverSeries ? onHoverSeries(id) : setInternalHover(id))

  const isMulti = series.length > 1
  const size = compact ? 188 : 232
  const cx = size / 2
  const cy = size / 2
  const maxR = compact ? 58 : 74
  const labelR = maxR + (compact ? 18 : 22)
  const svgSizeClass = compact ? 'h-[188px] w-[188px] overflow-visible' : 'h-[232px] w-[232px] overflow-visible'

  const seriesColor = (entry: RadarSeries, idx: number) =>
    entry.colorToken ?? (isMulti ? DECISION_CHART_COLORS[idx % DECISION_CHART_COLORS.length] : 'var(--signal)')

  const hasBaselineDiff =
    !isMulti &&
    baselineScores &&
    series[0] &&
    baselineScores.some((val, idx) => Math.round(val) !== Math.round(series[0].scores[idx] ?? val))

  const qPadL = 28
  const qPadR = 14
  const qPadT = 16
  const qPadB = 26
  const qW = size - qPadL - qPadR
  const qH = size - qPadT - qPadB
  const toQX = (feas: number) => qPadL + (Math.max(0, Math.min(100, feas)) / 100) * qW
  const toQY = (val: number) => qPadT + (1 - Math.max(0, Math.min(100, val)) / 100) * qH

  return (
    <div data-testid={`${testIdPrefix}-root`} className="space-y-2">
      {showModeToggle && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--ink-3)]">
            {mode === 'radar'
              ? isZh
                ? isMulti ? '多候选维度雷达' : '维度轮廓（虚线为启发式基线）'
                : isMulti ? 'Candidate radar overlay' : 'Profile (dashed = baseline)'
              : isZh ? '价值 × 可行性四象限' : 'Value vs feasibility quadrant'}
          </span>
          <div className="inline-flex items-center gap-0.5 rounded-[8px] bg-[var(--bg-well)] p-0.5">
            {([
              ['radar', isZh ? '雷达' : 'Radar'],
              ['quadrant', isZh ? '四象限' : 'Quadrant'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={mode === key}
                data-testid={`${testIdPrefix}-mode-${key}`}
                onClick={() => setMode(key)}
                className={`cursor-pointer rounded-[6px] px-2 py-0.5 text-[11px] font-medium transition-colors ${
                  mode === key
                    ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-[var(--shadow-card)]'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex justify-center">
        {mode === 'radar' ? (
          <svg
            data-testid={`${testIdPrefix}-radar-svg`}
            viewBox={`0 0 ${size} ${size}`}
            className={svgSizeClass}
            role="img"
            aria-label={isZh ? '决策维度雷达图' : 'Decision criteria radar chart'}
          >
            {RINGS.map((pct) => (
              <polygon
                key={pct}
                points={ptsAttr(axes.map((_, i) => polarPoint(cx, cy, (pct / 100) * maxR, i, axes.length)))}
                fill="none"
                stroke={pct === 100 ? 'var(--line-strong)' : 'var(--line)'}
                strokeWidth={pct === 50 ? 1 : 0.85}
                strokeDasharray={pct === 50 ? '2 2' : undefined}
              />
            ))}

            {axes.map((axis, i) => {
              const [ex, ey] = polarPoint(cx, cy, maxR, i, axes.length)
              const [lx, ly] = polarPoint(cx, cy, labelR, i, axes.length)
              const anchor = Math.abs(lx - cx) < 6 ? 'middle' : lx > cx ? 'start' : 'end'
              return (
                <g key={axis.key}>
                  <line x1={cx} y1={cy} x2={ex} y2={ey} stroke="var(--line)" strokeWidth={0.85} />
                  <text x={lx} y={ly + 3} textAnchor={anchor} fill="var(--ink-2)" fontSize={compact ? 10 : 11} fontWeight={500}>
                    {shortAxis(axis.label)}
                  </text>
                </g>
              )
            })}

            {!isMulti && baselineScores && baselineScores.length === axes.length && (
              <polygon
                data-testid={`${testIdPrefix}-baseline-polygon`}
                points={ptsAttr(
                  baselineScores.map((s, i) =>
                    polarPoint(cx, cy, (Math.max(4, Math.min(100, s)) / 100) * maxR, i, axes.length),
                  ),
                )}
                fill="none"
                stroke="var(--ink-3)"
                strokeWidth={1.25}
                strokeDasharray="3.5 3"
                opacity={hasBaselineDiff ? 0.85 : 0.45}
              />
            )}

            {series.map((entry, idx) => {
              const color = seriesColor(entry, idx)
              const dimmed = Boolean(hoveredId && hoveredId !== entry.id)
              const highlighted = hoveredId === entry.id
              const pts = axes.map((_, i) =>
                polarPoint(cx, cy, (Math.max(4, Math.min(100, entry.scores[i] ?? 50)) / 100) * maxR, i, axes.length),
              )
              return (
                <g
                  key={entry.id}
                  data-testid={`${testIdPrefix}-series-${entry.id}`}
                  onMouseEnter={() => setHovered(entry.id)}
                  onMouseLeave={() => setHovered(null)}
                  className="transition-opacity duration-[var(--dur-micro)] motion-reduce:transition-none"
                  style={{ opacity: dimmed ? 0.24 : 1 }}
                >
                  <polygon
                    points={ptsAttr(pts)}
                    fill={color}
                    fillOpacity={highlighted ? 0.24 : isMulti ? 0.12 : 0.16}
                    stroke={color}
                    strokeWidth={highlighted ? 2.2 : 1.75}
                    strokeLinejoin="round"
                    className="transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] motion-reduce:transition-none"
                  />
                  {pts.map(([px, py], ptIdx) => (
                    <circle
                      key={axes[ptIdx].key}
                      cx={px}
                      cy={py}
                      r={highlighted ? 3.8 : 3}
                      fill="var(--bg-surface)"
                      stroke={color}
                      strokeWidth={1.75}
                      className="transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] motion-reduce:transition-none"
                    />
                  ))}
                </g>
              )
            })}
          </svg>
        ) : (
          <svg
            data-testid={`${testIdPrefix}-quadrant-svg`}
            viewBox={`0 0 ${size} ${size}`}
            className={svgSizeClass}
            role="img"
            aria-label={isZh ? '风险与收益四象限图' : 'Risk and value 2x2 quadrant'}
          >
            <rect x={qPadL} y={qPadT} width={qW} height={qH} rx={8} fill="var(--bg-well)" fillOpacity={0.55} stroke="var(--line)" strokeWidth={1} />
            <rect x={qPadL + qW / 2} y={qPadT} width={qW / 2} height={qH / 2} fill="var(--ok)" fillOpacity={0.07} />
            <line x1={qPadL + qW / 2} y1={qPadT} x2={qPadL + qW / 2} y2={qPadT + qH} stroke="var(--line-strong)" strokeDasharray="3 3" strokeWidth={1} />
            <line x1={qPadL} y1={qPadT + qH / 2} x2={qPadL + qW} y2={qPadT + qH / 2} stroke="var(--line-strong)" strokeDasharray="3 3" strokeWidth={1} />

            <text x={qPadL + qW - 5} y={qPadT + 12} textAnchor="end" fontSize={9.5} fill="var(--ok)" fontWeight={600}>
              {isZh ? '优先推进' : 'Ship Now'}
            </text>
            <text x={qPadL + 5} y={qPadT + 12} textAnchor="start" fontSize={9.5} fill="var(--ink-3)">
              {isZh ? '战略押注' : 'Strategic'}
            </text>
            <text x={qPadL + qW - 5} y={qPadT + qH - 5} textAnchor="end" fontSize={9.5} fill="var(--ink-3)">
              {isZh ? '顺手快做' : 'Quick Win'}
            </text>
            <text x={qPadL + 5} y={qPadT + qH - 5} textAnchor="start" fontSize={9.5} fill="var(--ink-3)">
              {isZh ? '暂缓观察' : 'Defer'}
            </text>
            <text x={qPadL + qW / 2} y={size - 6} textAnchor="middle" fontSize={10} fill="var(--ink-2)">
              {isZh ? '可行性 / 低风险 →' : 'Feasibility / Low Risk →'}
            </text>
            <text x={11} y={qPadT + qH / 2} textAnchor="middle" fontSize={10} fill="var(--ink-2)" transform={`rotate(-90 11 ${qPadT + qH / 2})`}>
              {isZh ? '价值 / 影响力 →' : 'Value / Impact →'}
            </text>

            {!isMulti && baselineQuadrant && series[0]?.quadrant && (
              <g>
                <line
                  x1={toQX(baselineQuadrant.feasibility)}
                  y1={toQY(baselineQuadrant.value)}
                  x2={toQX(series[0].quadrant.feasibility)}
                  y2={toQY(series[0].quadrant.value)}
                  stroke="var(--ink-3)"
                  strokeDasharray="2 2"
                  strokeWidth={1}
                />
                <circle
                  cx={toQX(baselineQuadrant.feasibility)}
                  cy={toQY(baselineQuadrant.value)}
                  r={4}
                  fill="var(--bg-surface)"
                  stroke="var(--ink-3)"
                  strokeDasharray="2 1.5"
                  strokeWidth={1.25}
                />
              </g>
            )}

            {series.map((entry, idx) => {
              const pt = entry.quadrant ?? { value: 50, feasibility: 50 }
              const px = toQX(pt.feasibility)
              const py = toQY(pt.value)
              const color = seriesColor(entry, idx)
              const dimmed = Boolean(hoveredId && hoveredId !== entry.id)
              const highlighted = hoveredId === entry.id
              return (
                <g
                  key={entry.id}
                  onMouseEnter={() => setHovered(entry.id)}
                  onMouseLeave={() => setHovered(null)}
                  style={{ opacity: dimmed ? 0.25 : 1 }}
                  className="transition-opacity duration-[var(--dur-micro)] motion-reduce:transition-none"
                >
                  <circle
                    cx={px}
                    cy={py}
                    r={highlighted ? 8 : isMulti ? 7 : 5.5}
                    fill={color}
                    stroke="var(--bg-surface)"
                    strokeWidth={1.5}
                    className="transition-opacity duration-[var(--dur-micro)] ease-[var(--ease-spring)] motion-reduce:transition-none"
                  />
                  {isMulti && (
                    <text x={px} y={py + 3} textAnchor="middle" fontSize={9} fontWeight={600} fill="var(--bg-surface)">
                      {idx + 1}
                    </text>
                  )}
                </g>
              )
            })}
          </svg>
        )}
      </div>

      {isMulti && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-0.5">
          {series.map((entry, idx) => {
            const color = seriesColor(entry, idx)
            const active = hoveredId === entry.id
            return (
              <button
                key={entry.id}
                type="button"
                onMouseEnter={() => setHovered(entry.id)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setHovered(entry.id)}
                onBlur={() => setHovered(null)}
                className={`inline-flex max-w-[148px] cursor-pointer items-center gap-1.5 rounded-[6px] px-1.5 py-0.5 text-[11px] transition-colors ${
                  active ? 'bg-[var(--bg-active)] text-[var(--ink)]' : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                <span className="font-mono text-[10px] text-[var(--ink-3)]">{idx + 1}</span>
                <span className="truncate">{entry.label}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
