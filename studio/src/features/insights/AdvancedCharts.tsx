import { useMemo, useState } from 'react'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useCraftT } from '../../i18n/craftCopy'

export { TagCooccurrenceMatrix } from './TagCooccurrenceMatrix'
export {
  StackedVelocityChart,
  chooseDefaultVelocityMode,
  type VelocityMode,
} from './VelocityChart'

const CHART_PALETTE = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
] as const

/** Monochrome single-hue ramp for the media breakdown (editorial, not rainbow). */
const MEDIA_RAMP = [100, 78, 58, 40, 26] as const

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
        color:
          mode === 'media'
            ? `color-mix(in srgb, var(--chart-1) ${MEDIA_RAMP[idx % MEDIA_RAMP.length]}%, var(--bg-canvas))`
            : CHART_PALETTE[idx % CHART_PALETTE.length],
        start,
        end,
      }
    })
  }, [mode, slices, total])

  const active = arcs.find((a) => a.key === hoveredKey) ?? null

  return (
    <div
      data-testid="insights-ring-chart"
      className="at-paper insights-chart-animate @container weft-card flex flex-col rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-[var(--ink)]">{ct('charts.breakdownTitle')}</h3>
        <SegmentedPill
          size="xs"
          value={mode}
          onChange={(next) => {
            setMode(next)
            setHoveredKey(null)
          }}
          ariaLabel={ct('charts.breakdownTitle')}
          options={[
            { value: 'media', label: ct('charts.modeMedia'), testId: 'ring-mode-media' },
            { value: 'stage', label: ct('charts.modeStage'), testId: 'ring-mode-stage' },
            { value: 'source', label: ct('charts.modeSource'), testId: 'ring-mode-source' },
          ]}
        />
      </div>

      {total === 0 ? (
        <div className="flex h-40 items-center justify-center text-xs text-[var(--ink-3)]">—</div>
      ) : (
        <div className="grid grid-cols-1 items-center gap-4 @min-[330px]:grid-cols-[156px_minmax(0,1fr)]">
          <div className="relative mx-auto h-[156px] w-[156px]">
            <svg
              viewBox="0 0 160 160"
              className="h-full w-full"
              role="img"
              aria-label={ct('charts.breakdownTitle')}
            >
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
                    className="cursor-pointer"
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

          <div className="space-y-1">
            {arcs.map((arc) => (
              <button
                key={arc.key}
                type="button"
                onMouseEnter={() => setHoveredKey(arc.key)}
                onMouseLeave={() => setHoveredKey(null)}
                onClick={() => onSelectQuery(arc.query)}
                className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[11px] transition-colors cursor-pointer ${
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
                  {arc.count.toLocaleString()}{' '}
                  <span className="text-[var(--ink-3)]">({arc.pct}%)</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
